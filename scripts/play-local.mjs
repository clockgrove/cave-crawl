#!/usr/bin/env node
// Serves worlds/cave with the published `clockgrove world dev` and plays it through the play tools of its /mcp:
// the saved 12-command win with its hum changes and score, the same world by text message and with a friend,
// the candle that burns down, the warning before a fatal step, and the refusals a player meets.
// Usage: node scripts/play-local.mjs   (exit 0 only when every assertion passes)

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeCanonicalNode, visitorRequest } from "@clockgrove/client";
import { AssertionFailed, check, childEnv, log, packDir, redact, secrets, startWorld, stopWorld } from "./local-world.mjs";
import { drop, go, played, Player, take } from "./play-tools.mjs";

const RUN_DEADLINE_MS = 300_000;
const read = (path) => JSON.parse(readFileSync(join(packDir, path), "utf8"));

const policy = read("resources/policies/visitors.json");
const { steps } = read("playtest-goldens/twelve-commands.json");
const [hum] = policy.standingSounds;
const [game] = policy.games ?? [];
const [ending] = game?.endings ?? [];
const LANTERN = "cave.lantern";
const SILL = "cave.windowsill";
const listen = { kind: "listen" };
const light = { kind: "light", target: LANTERN };
const extinguish = { kind: "extinguish", target: LANTERN };
const putHome = (stone) => ({ kind: "put", objectId: stone, containerId: SILL });

const candle = (player) => player.look.counted?.find(({ id }) => id === LANTERN)?.count;

function heardFrom(player, exit) {
  const expected = `${hum.description} ${hum.fromByExit[exit]}`;
  check(
    player.look.heard?.some(({ text }) => text === expected),
    `${player.label}: heard ${JSON.stringify(player.look.heard)}, expected "${expected}"`,
  );
}

function humChanges(answer, expected, label) {
  const kinds = answer.items.flatMap(({ change }) => (change ? [change.kind] : []));
  check(kinds.join() === (expected ?? ""), `${label}: hum changes ${JSON.stringify(kinds)}, expected ${expected ?? "none"}`);
  if (!expected) return;
  const text = expected === "sound-stopped" ? hum.stopped : hum.returned;
  check(answer.perceived.some((line) => line.startsWith(text)), `${label}: ${JSON.stringify(answer.perceived)} lacks "${text}"`);
}

// The hum's direction and changes, by the way to the Gullet.
async function directions(ready) {
  const player = await Player.start(ready, "Hum directions and changes");
  check(player.look.place.name === "Drover's Hut", `started in ${player.look.place.name}`);
  check((await player.game()).game.about === game.about, "the game does not tell its opening");
  heardFrom(player, "north");
  await player.accept(take(LANTERN));
  await player.accept(go("north"));
  heardFrom(player, "down");
  await player.accept(go("down"));
  check(player.look.place.name === "Darkness", "the unlit Gullet should be dark");
  heardFrom(player, "down");
  humChanges(await player.accept(light), "sound-stopped", "light in the Gullet");
  humChanges(await player.accept(extinguish), "sound-returned", "dark in the Gullet");
  return player;
}

// The saved win's inputs, sent as recorded.
async function win(ready, label, options) {
  let player = await Player.start(ready, label, options);
  const expectedChanges = { 4: "sound-stopped", 6: "sound-returned", 10: "sound-stopped" };
  check(steps.length === 12, `the saved win has ${steps.length} commands, expected 12`);
  for (const [index, { action, state, outcome }] of steps.entries()) {
    const number = index + 1;
    const answer = await player.accept(played(action));
    humChanges(answer, expectedChanges[number], `${label}, command ${number}`);
    const { me } = await player.game();
    check(me.score === state.score, `${label}, command ${number}: score ${me.score}, expected ${state.score}`);
    check((me.result === "win") === (outcome === "won"), `${label}, command ${number}: result ${me.result}`);
    if (action.kind === "listen") {
      const found = JSON.stringify(answer.outcome.found);
      check(found?.includes("humming stone"), `${label}: listening in the dark found ${found}`);
    }
    // A texting program that restarts keeps no token: its own name for the player brings the same one back.
    if (options?.guest && number === 6) {
      const { personaId } = player.start;
      const back = new Player(ready, `${label}, after a restart`, options.program);
      back.lines = player.lines;
      await back.enter("play_join", { guest: options.guest, worldId: player.start.world.worldId });
      check(back.start.personaId === personaId, `${label}: came back as someone else`);
      player = back;
    }
  }
  const { ending: ended, says, me } = await player.game();
  check(ended === ending.id && says === ending.says, `ended with ${ended}: ${says}`);
  check(me.score === game.score.points.length && me.score === 3, `final score ${me.score}, expected 3 of 3`);
  const { events } = await player.call("play_why");
  check(events.some(({ text }) => text === ending.says), "play_why does not tell the ending");
  await player.refuse(listen, "world-over", "after the win");
  return player;
}

// The hush point follows the lantern: one left burning in the Hut lights nothing below, and the hum goes on.
async function lanternLeftBehind(ready) {
  const player = await Player.start(ready, "The lantern left burning in the Hut");
  const scored = async (expected, where) => {
    const { me } = await player.game();
    check(me.score === expected, `${player.label}: score ${me.score} ${where}, expected ${expected}`);
  };
  await player.accept(light);
  await player.accept(go("north"));
  await player.accept(go("down"));
  check(player.look.place.name === "Darkness", "the Gullet should be dark with the lantern in the Hut");
  heardFrom(player, "down");
  await scored(0, "in the dark Gullet");
  // Carried down alight, the same lantern stops the hum and earns the point.
  for (const act of [go("up"), go("south"), take(LANTERN), go("north")]) await player.accept(act);
  await scored(0, "on the Rim with the lit lantern");
  humChanges(await player.accept(go("down")), "sound-stopped", "the lit lantern carried into the Gullet");
  await scored(1, "in the lit Gullet");
  return player;
}

// A friend comes in by the invitation; whoever sets the stone on the sill wins for both.
async function together(ready) {
  const player = await Player.start(ready, "Two players");
  const friend = await Player.join(ready, "Two players, the friend", player.start.invitation);
  friend.lines = player.lines;
  await player.accept(take(LANTERN));
  for (const one of [player, friend]) await one.accept(go("north"));
  for (const one of [player, friend]) await one.accept(go("down"));
  await player.accept(light);
  await friend.accept(go("down"));
  await player.accept(extinguish);
  const { outcome } = await friend.accept(listen);
  const stone = outcome.found[0].id;
  await friend.accept(take(stone));
  for (const exit of ["up", "up", "south"]) await friend.accept(go(exit));
  await friend.accept(putHome(stone));
  for (const one of [player, friend]) {
    const { me } = await one.game();
    check(me.result === "win", `${one.label}: ${me.result}, expected a win`);
  }
  return player;
}

// The client has no call for a body's own care, so this sends the command its visitorRequest builds.
async function care(ready, player, payload) {
  const post = async (path, body) => {
    const response = await fetch(`${ready.origin}/v1/runtime/${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${player.token}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return response.json();
  };
  const scope = player.start.world;
  const context = await post("visitors/context", { version: 1, ...scope });
  const { commandId, body } = visitorRequest(scope, context, { kind: "care", ...payload });
  const answer = decodeCanonicalNode(await post("commands", body));
  const { refusal } = answer.value ?? {};
  player.lines.push(`  care ${JSON.stringify(payload.action)} ${refusal ? `refused ${refusal.code} ${refusal.reason}` : answer.outcome}`);
  return { commandId, refusal };
}

// Waiting out the candle also leaves the body at zero health, so one long wait shows both.
async function burnOut(ready) {
  const player = await Player.start(ready, "The candle and the fatal step");
  const fatal = { action: { kind: "fatal", agree: ["harm", "fatal"] } };
  const early = await care(ready, player, fatal);
  check(early.refusal?.code === "not-fatal", `a well body could die: ${early.refusal?.code}`);
  await player.accept(take(LANTERN));
  const full = candle(player);
  await player.accept(light);
  await player.accept({ kind: "sleep", minutes: 2 });
  check(candle(player) === full - 2, `two minutes alight left ${candle(player)} of ${full}`);
  await player.accept(extinguish);
  await player.accept({ kind: "sleep", minutes: 2 });
  check(candle(player) === full - 2, `the candle burned down unlit, to ${candle(player)}`);
  await player.accept(light);
  await player.accept({ kind: "sleep", minutes: 110 });
  check(candle(player) === 0, `the candle has ${candle(player)} left`);
  await player.refuse(light, "state-condition", "with the candle gone");

  const unagreed = await care(ready, player, { action: { kind: "fatal", agree: ["harm"] } });
  check(unagreed.refusal?.code === "no-consent", `death without agreeing to it gave ${unagreed.refusal?.code}`);
  const warned = await care(ready, player, fatal);
  check(warned.refusal?.code === "confirmation-required", `the fatal step gave ${warned.refusal?.code}, expected a warning`);
  await player.accept(listen);
  const stale = await care(ready, player, { ...fatal, confirmCommandId: warned.commandId });
  check(stale.refusal, "a warning from before the last act still let the body die");
  const again = await care(ready, player, fatal);
  const died = await care(ready, player, { ...fatal, confirmCommandId: again.commandId });
  check(!died.refusal, `the confirmed fatal step was refused: ${died.refusal?.code}`);
  await player.refuse(go("north"), "policy-denied", "after dying");
  return player;
}

async function refusals(ready) {
  const player = await Player.start(ready, "Refusals");
  const use = (targetId) => ({ kind: "use", toolId: LANTERN, targetId, use: "open" });
  await player.refuse(go("west"), "no-exit", "from the Hut");
  await player.refuse(drop(LANTERN), "not-held", "before taking it");
  await player.refuse(take(SILL), "anchored", "in the Hut");
  await player.refuse(take("humming stone"), "unknown-target", "before finding it");
  await player.refuse({ kind: "light", target: SILL }, "not-light", "in the Hut");
  await player.accept(take(LANTERN));
  await player.refuse(use(SILL), "tool-unsupported", "with the lantern");
  await player.refuse(use(LANTERN), "same-object", "with itself");
  await player.refuse(take(LANTERN), "wrong-placement", "again");
  await player.refuse({ kind: "put", objectId: LANTERN, containerId: LANTERN }, "inaccessible", "in itself");
  await player.accept(go("north"));
  await player.accept(go("down"));
  await player.refuse(go("down"), "too-dark", "from the unlit Gullet");
  await player.accept(light);
  await player.accept(go("down"));
  const lit = await player.refuse(listen, "state-condition", "on the lit Shingle");
  check(lit.reason === policy.stateConditions[0].reason, `listening in the light says "${lit.reason}"`);
  const pebbles = player.look.things.find(({ name }) => name === "pebbles");
  await player.refuse(take(pebbles.id), "group", "in the light");
  return player;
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
    // Each scene has a private world of its own. The local world trusts its owner's credential as a program's.
    const scenes = await Promise.allSettled([
      win(ready, "The 12-command win in an AI app"),
      win(ready, "The 12-command win by text message", { program: ready.owner.credential, guest: "texter-1" }),
      directions(ready),
      lanternLeftBehind(ready),
      together(ready),
      burnOut(ready),
      refusals(ready),
    ]);
    for (const { value } of scenes) value?.print();
    const failed = scenes.filter(({ status }) => status === "rejected");
    for (const { reason } of failed.slice(1)) console.error(redact(`FAILED: ${reason?.message ?? reason}`));
    if (failed.length) throw failed[0].reason;
    log("\nPASS: the saved win for 3 of 3 in an AI app and by text message, two players, the candle, the fatal step and the refusals");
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
