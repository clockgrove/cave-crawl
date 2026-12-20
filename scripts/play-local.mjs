#!/usr/bin/env node
// Serves worlds/cave with the published `clockgrove world dev` and plays it over the
// private-games protocol through @clockgrove/client: the hum's directions and changes,
// the 12-command win with its Why chain, then every refusal the world produces.
// Usage: node scripts/play-local.mjs   (exit 0 only when every assertion passes)

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { PrivateGameClient } from "@clockgrove/client";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packDir = join(repo, "worlds/cave");
const READY_DEADLINE_MS = 120_000;
const RUN_DEADLINE_MS = 300_000;
const POSTGRES_BIN = "/usr/lib/postgresql/18/bin";

const policy = JSON.parse(readFileSync(join(packDir, "resources/policies/visitors.json"), "utf8"));
const hum = policy.standingSounds.find((sound) => sound.id === "hum");
const stoneName = policy.entities.find((entity) => entity.id === hum.entityId).name;

const secrets = new Set();
const redact = (text) => [...secrets].reduce((out, secret) => out.split(secret).join("<redacted>"), String(text));
const log = (line = "") => console.log(redact(line));

class AssertionFailed extends Error {}
function check(condition, message) {
  if (!condition) throw new AssertionFailed(message);
}

function onPath(command, path) {
  return path.split(delimiter).some((dir) => dir && existsSync(join(dir, command)));
}

function childEnv(stateHome) {
  const env = { ...process.env, CLOUDFLARE_CF_FETCH_ENABLED: "false", XDG_STATE_HOME: stateHome };
  if (!onPath("postgres", env.PATH ?? "") && existsSync(POSTGRES_BIN)) {
    env.PATH = `${POSTGRES_BIN}${delimiter}${env.PATH ?? ""}`;
  }
  return env;
}

// Starts the local world and resolves with its ready line; diagnostics stay in a tail buffer.
function startWorld(env) {
  const child = spawn(
    join(repo, "node_modules/.bin/clockgrove"),
    ["world", "dev", "--pack", packDir, "--port", "0"],
    { cwd: repo, env, stdio: ["ignore", "pipe", "pipe"] },
  );
  const stderrTail = [];
  createInterface({ input: child.stderr }).on("line", (line) => {
    stderrTail.push(line);
    if (stderrTail.length > 40) stderrTail.shift();
  });
  const exited = new Promise((done) => child.once("exit", (code, signal) => done({ code, signal })));
  const ready = new Promise((done, fail) => {
    const timer = setTimeout(
      () => fail(new Error(`no clockgrove.world.ready line within ${READY_DEADLINE_MS / 1000} s`)),
      READY_DEADLINE_MS,
    );
    createInterface({ input: child.stdout }).on("line", (line) => {
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        return;
      }
      if (parsed?.event !== "clockgrove.world.ready") return;
      clearTimeout(timer);
      done(parsed);
    });
    exited.then(({ code, signal }) => {
      clearTimeout(timer);
      fail(new Error(`world dev exited before ready (code ${code}, signal ${signal})`));
    });
  });
  return { child, ready, exited, stderrTail };
}

async function stopWorld({ child, exited }) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill("SIGTERM");
  const timer = setTimeout(() => child.kill("SIGKILL"), 20_000);
  await exited;
  clearTimeout(timer);
}

const describe = (action) =>
  Object.entries(action)
    .filter(([key]) => key !== "kind")
    .reduce((text, [, value]) => `${text} ${value}`, action.kind);

// One private game, played with the player credential; refusal positions are counted per game.
class Game {
  constructor(client, token, ownerToken, label, start) {
    Object.assign(this, { client, token, ownerToken, label, answer: start, refusals: 0 });
    this.id = start.gameId;
    log(`\n== ${label} (game started in ${start.look.name})`);
  }

  static async start(client, token, ownerToken, label) {
    const started = await client.start(token);
    if (started.token) secrets.add(started.token);
    return new Game(client, started.token ?? token, ownerToken, label, started.answer);
  }

  handle(name, where = this.answer.look.entities) {
    const entity = where.find((candidate) => candidate.name === name);
    check(entity, `${this.label}: no visible "${name}" in ${this.answer.look.name}`);
    return entity.id;
  }

  async act(action, note = "") {
    const before = this.answer.turn;
    const answer = await this.client.act(this.id, this.token, action);
    const changes = (answer.changes ?? []).map((change) => `${change.kind}: "${change.text}"`);
    const status = answer.refusal ? `REFUSED ${answer.refusal.code}: ${answer.refusal.reason}` : "accepted";
    log(
      `  ${describe(action).padEnd(34)} ${status} | ${answer.look.name}, turn ${answer.turn}, ` +
        `score ${answer.score}/${answer.maximumScore ?? "-"}` +
        (changes.length ? ` | ${changes.join("; ")}` : "") +
        (note ? ` | ${note}` : ""),
    );
    if (answer.refusal) {
      this.refusals += 1;
      check(answer.turn === before, `${this.label}: refused ${describe(action)} changed the turn`);
    } else {
      check(answer.turn === before + 1, `${this.label}: ${describe(action)} did not advance exactly one turn`);
      this.answer = answer;
    }
    return answer;
  }

  async accept(action) {
    const answer = await this.act(action);
    check(!answer.refusal, `${this.label}: ${describe(action)} was refused (${answer.refusal?.code})`);
    return answer;
  }

  async listenFrom(direction) {
    const answer = await this.accept({ kind: "listen" });
    const expected = `${hum.description} ${direction}`;
    check(
      answer.sounds?.includes(expected),
      `${this.label}: listening in ${answer.look.name} gave ${JSON.stringify(answer.sounds)}, expected "${expected}"`,
    );
  }

  // Asserts the refusal code, then asks Why: the player's read repeats it, the owner's names the rule.
  async refuse(action, code, where) {
    const answer = await this.act(action);
    check(answer.refusal, `${this.label}: ${describe(action)} ${where} was accepted, expected ${code}`);
    check(answer.refusal.code === code, `${this.label}: ${describe(action)} ${where} gave ${answer.refusal.code}, expected ${code}`);
    check(answer.refusal.reason.trim() !== "", `${this.label}: ${code} refusal has no reason`);
    const playerWhy = await this.client.whyRefusal(this.id, this.token, this.refusals);
    check(playerWhy.refusal?.code === code, `${this.label}: why?refusal=${this.refusals} gave ${playerWhy.refusal?.code}`);
    const rule = playerWhy.refusal.rule ?? (await this.client.whyRefusal(this.id, this.ownerToken, this.refusals)).refusal?.rule;
    check(typeof rule === "string" && rule.trim() !== "", `${this.label}: why?refusal=${this.refusals} (${code}) names no rule`);
    log(`    why: ${code} by rule "${rule}"`);
    observed.push({ code, rule, where });
  }
}

function soundChange(answer, kind) {
  const text = kind === "sound-stopped" ? hum.stopped : hum.returned;
  return (answer.changes ?? []).some((change) => change.kind === kind && change.text === text);
}

const observed = [];

async function directions(client, player, owner) {
  const game = await Game.start(client, player, owner, "Hum directions and changes (separate game)");
  const lantern = game.handle("lantern");
  await game.listenFrom("from the north");
  await game.accept({ kind: "take", objectId: lantern });
  await game.accept({ kind: "move", exit: "north" });
  await game.listenFrom("from below");
  await game.accept({ kind: "move", exit: "down" });
  check(game.answer.look.name !== "The Gullet", "the unlit Gullet should be dark");
  await game.listenFrom("from below");
  const lit = await game.accept({ kind: "light", target: lantern });
  check(soundChange(lit, "sound-stopped"), "lighting the lantern in the Gullet did not report the hum stopping");
  const dark = await game.accept({ kind: "put-out", target: lantern });
  check(soundChange(dark, "sound-returned"), "putting the lantern out in the Gullet did not report the hum returning");
}

async function win(client, player, owner) {
  const game = await Game.start(client, player, owner, "The 12-command win");
  const lantern = game.handle("lantern");
  const windowsill = game.handle("windowsill");
  let stone;
  const steps = [
    () => ({ kind: "take", objectId: lantern }),
    () => ({ kind: "move", exit: "north" }),
    () => ({ kind: "move", exit: "down" }),
    () => ({ kind: "light", target: lantern }),
    () => ({ kind: "move", exit: "down" }),
    () => ({ kind: "put-out", target: lantern }),
    () => ({ kind: "listen" }),
    () => ({ kind: "take", objectId: stone }),
    () => ({ kind: "move", exit: "up" }),
    () => ({ kind: "move", exit: "up" }),
    () => ({ kind: "move", exit: "south" }),
    () => ({ kind: "put", objectId: stone, containerId: windowsill }),
  ];
  // Expected hum changes by command number; every other command reports none.
  const expectedChanges = { 4: "sound-stopped", 6: "sound-returned", 10: "sound-stopped" };
  const expectedScore = { 4: 1, 8: 2, 12: 3 };
  let score = 0;
  for (const [index, step] of steps.entries()) {
    const number = index + 1;
    const answer = await game.accept(step());
    if (number === 7) stone = game.handle(stoneName, answer.found ?? []);
    const kind = expectedChanges[number];
    check(
      kind ? soundChange(answer, kind) && answer.changes.length === 1 : !answer.changes?.length,
      `command ${number}: hum changes ${JSON.stringify(answer.changes ?? [])}, expected ${kind ?? "none"}`,
    );
    score = expectedScore[number] ?? score;
    check(answer.score === score, `command ${number}: score ${answer.score}, expected ${score}`);
    check(answer.outcome === (number === 12 ? "won" : "playing"), `command ${number}: outcome ${answer.outcome}`);
  }
  check(game.answer.maximumScore === 3, `maximumScore ${game.answer.maximumScore}, expected 3`);
  const scored = await client.score(game.id, game.token);
  check(scored.score === 3 && scored.maximumScore === 3, `GET score gave ${scored.score}/${scored.maximumScore}`);

  log("  Why the score:");
  const why = await client.whyScore(game.id, game.token);
  const causes = { "sound-stopped": "light", pickup: "pickup", put: "put" };
  check(why.points.length === 3, `why-score lists ${why.points.length} points, expected 3`);
  for (const point of why.points) {
    const { event, cause } = await client.whyEvent(game.id, game.token, point.cause);
    const action = event.kind === "action" ? event : cause;
    check(action?.kind === "action", `point at ${point.cause} (${point.event.kind}) leads to no action`);
    check(
      action.action.kind === causes[point.event.kind],
      `point at ${point.cause} (${point.event.kind}) caused by ${action.action.kind}, expected ${causes[point.event.kind]}`,
    );
    log(`    point for ${point.event.kind} at ${point.cause} <- ${describe(action.action)} in ${action.place}`);
  }
  // The owner's call log names the winning command and the point it completed; this pack wins
  // on points, so the call carries no "win" rule (that is set only for a direct-event win).
  const { calls } = await client.calls(game.id, owner, { after: 0, limit: 100 });
  const winning = calls.find((call) => call.outcome === "won");
  check(winning, "the owner's call log has no winning call");
  check(winning.journalPosition !== null && winning.points.includes("home"), `winning call awarded ${winning.points}`);
  const { event: winEvent } = await client.whyEvent(game.id, game.token, winning.journalPosition);
  check(winEvent.kind === "action" && winEvent.action.kind === "put", `the win at ${winning.journalPosition} is ${winEvent.kind}`);
  log(`    win <- ${describe(winEvent.action)} at ${winning.journalPosition} completing point ${winning.points.join(", ")}`);

  log("  After the win:");
  await game.refuse({ kind: "listen" }, "won", "after the win");
}

async function refusals(client, player, owner) {
  const game = await Game.start(client, player, owner, "Every refusal");
  const lantern = game.handle("lantern");
  const windowsill = game.handle("windowsill");
  await game.refuse({ kind: "move", exit: "west" }, "no-exit", "west from the Hut");
  await game.refuse({ kind: "drop", objectId: lantern }, "not-held", "drop the lantern before taking it");
  await game.refuse({ kind: "take", objectId: windowsill }, "anchored", "take the windowsill");
  await game.refuse({ kind: "take", objectId: stoneName }, "unknown-target", "take the stone before it is found");
  await game.refuse({ kind: "light", target: windowsill }, "not-light", "light the windowsill");
  await game.refuse({ kind: "use", toolId: lantern, targetId: windowsill, use: "open" }, "tool-unsupported", "open the windowsill with the lantern");
  await game.refuse({ kind: "use", toolId: lantern, targetId: lantern, use: "open" }, "same-object", "use the lantern on itself");
  await game.accept({ kind: "take", objectId: lantern });
  await game.refuse({ kind: "take", objectId: lantern }, "wrong-placement", "take the lantern again");
  await game.refuse({ kind: "put", objectId: lantern, containerId: lantern }, "inaccessible", "put the lantern in itself");
  await game.accept({ kind: "move", exit: "north" });
  await game.accept({ kind: "move", exit: "down" });
  await game.refuse({ kind: "move", exit: "down" }, "too-dark", "down from the unlit Gullet");
  await game.accept({ kind: "light", target: lantern });
  await game.accept({ kind: "move", exit: "down" });
  await game.refuse({ kind: "listen" }, "state-condition", "listen on the lit Shingle");
  await game.refuse({ kind: "take", objectId: game.handle("pebbles") }, "group", "take a pebble in the light");
  await game.accept({ kind: "put-out", target: lantern });
  await game.refuse({ kind: "take", objectId: "pebbles" }, "anchored", "take the pebbles in the dark");
}

async function main() {
  const stateHome = mkdtempSync(join(tmpdir(), "play-local-"));
  const world = startWorld(childEnv(stateHome));
  const watchdog = setTimeout(() => {
    console.error(`FAILED: the run exceeded ${RUN_DEADLINE_MS / 1000} s`);
    world.child.kill("SIGKILL");
    process.exit(1);
  }, RUN_DEADLINE_MS);
  try {
    const ready = await world.ready;
    for (const role of [ready.owner, ready.player]) if (role?.credential) secrets.add(role.credential);
    log(`World "${ready.pack?.id}" ready at ${ready.origin}`);
    const client = new PrivateGameClient(ready.origin);
    await directions(client, ready.player.credential, ready.owner.credential);
    await win(client, ready.player.credential, ready.owner.credential);
    await refusals(client, ready.player.credential, ready.owner.credential);
    log(`\nRefusals: ${observed.map(({ code, rule }) => `${code} ("${rule}")`).join(", ")}`);
    log("Not produced by any action tried: unavailable");
    log("PASS: hum directions, 12-command win with score 3/3 and its Why chain, every refusal with its rule");
    return 0;
  } catch (error) {
    const message = error instanceof AssertionFailed ? error.message : error?.stack ?? error;
    console.error(redact(`FAILED: ${message}`));
    if (!(error instanceof AssertionFailed)) console.error(redact(world.stderrTail.join("\n")));
    return 1;
  } finally {
    clearTimeout(watchdog);
    await stopWorld(world);
    rmSync(stateHome, { recursive: true, force: true });
  }
}

process.exitCode = await main();
