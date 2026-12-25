#!/usr/bin/env node
// Talks to the drover over the private-games protocol, in two local worlds: one with models off, for the
// written answer, and one whose model is a local stand-in (stand-in-model.mjs), to read exactly what the
// engine tells the drover: what they knew before, and what they saw and heard from the hut.
// A cave for two names its players to the drover as visitors, by number.
// The stand-in answers nothing real: this checks what the drover knows, not how a model words it.
// Usage: node scripts/play-drover.mjs   (exit 0 only when every assertion passes)

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrivateGameClient } from "@clockgrove/client";
import { childEnv, log, packDir, redact, secrets, startWorld, stopWorld } from "./local-world.mjs";

const RUN_DEADLINE_MS = 300_000;
const policy = JSON.parse(readFileSync(join(packDir, "resources/policies/visitors.json"), "utf8"));
const [drover] = policy.game?.characters ?? [];
assert(drover, "the pack has no character");
const { name } = policy.entities.find(({ id }) => id === drover.id);
const hum = policy.standingSounds.find(({ id }) => id === "hum");
const heardFromHut = `${hum.description} ${hum.fromByExit.north}`;

// The solution: where the stone lies, how to find it, and that it is quiet in light.
const SOLUTION = /\b(dark\w*|light\w*|lit|lantern|lamp|candle|gullet|shingle|pebbles?|listen\w*|touch\w*|feel\w*)\b/i;

async function start(client, token) {
  const started = await client.start(token);
  if (started.token) secrets.add(started.token);
  const play = { id: started.answer.gameId, token: started.token ?? token, opening: started.opening, answer: started.answer };
  play.act = async (action) => {
    const answer = await client.act(play.id, play.token, action);
    assert.equal(answer.refusal, undefined, `${JSON.stringify(action)} was refused: ${answer.refusal?.reason}`);
    return (play.answer = answer);
  };
  play.ask = (topic) => play.act({ kind: "talk", characterId: drover.id, ...(topic && { topic }) });
  return play;
}

const inHut = ({ people }) => people.some((person) => person.id === drover.id && person.name === name);

async function withModelsOff(client, token) {
  const play = await start(client, token);
  assert.match(play.opening, new RegExp(`${name}.*talk to them`), "the opening does not say the drover can be talked to");
  assert(inHut(play.answer), "the drover is not in the hut at the start");
  assert.match(play.answer.look.description, /drover .*ready to talk/);
  const answer = await play.ask("Why does the hum matter?");
  const { speaker, text } = answer.speech[0];
  log(`  ${speaker.name}: ${text}`);
  assert.deepEqual([speaker.id, text], [drover.id, drover.unavailable]);
  assert.doesNotMatch(drover.unavailable, SOLUTION);
}

async function withStandIn(origin, token, prompts) {
  const client = new PrivateGameClient(origin);
  const told = () => {
    const { system, user, answer } = prompts().at(-1);
    const [knew, rest] = user.split("What I saw and heard:\n");
    const lines = rest.split("\n");
    const end = lines.findIndex((line) => !line.startsWith("- "));
    return { system, knew, memories: lines.slice(0, end).map((line) => line.slice(2)), asked: lines.slice(end).join("\n"), answer };
  };
  const play = await start(client, token);

  await play.ask("Why does the hum matter?");
  const before = told();
  log(`  told before:\n${before.system}\n${before.knew}`);
  assert(before.system.startsWith(`You are ${name}. ${drover.persona}`));
  assert(before.system.includes(drover.speech));
  for (const line of drover.knew) assert(before.knew.includes(`- ${line}`), `the drover was not told: ${line}`);
  assert.deepEqual(before.memories, ["Nothing yet."]);
  assert.doesNotMatch(`${drover.persona} ${drover.speech} ${drover.knew.join(" ")}`, SOLUTION);
  assert.doesNotMatch(`${hum.stopped} ${hum.returned} ${heardFromHut}`, SOLUTION);

  const lantern = "cave.lantern";
  await play.act({ kind: "pickup", objectId: lantern });
  await play.act({ kind: "move", exit: "north" });
  assert(!inHut(play.answer), "the drover followed the player to the Rim");
  await play.act({ kind: "move", exit: "down" });
  await play.act({ kind: "light", target: lantern });
  await play.act({ kind: "move", exit: "down" });
  assert(!inHut(play.answer), "the drover followed the player below");
  await play.act({ kind: "extinguish", target: lantern });
  const { found } = await play.act({ kind: "listen" });
  const stone = found[0].id;
  await play.act({ kind: "pickup", objectId: stone });
  await play.act({ kind: "move", exit: "up" });
  await play.act({ kind: "move", exit: "up" });
  await play.act({ kind: "move", exit: "south" });
  assert(inHut(play.answer), "the drover is not in the hut when the player comes back");

  await play.ask("What happened while I was gone?");
  const after = told();
  log(`  told after:\n${after.memories.map((line) => `    ${line}`).join("\n")}`);
  const stopped = `I heard a sound stop: ${heardFromHut} ${hum.stopped}`;
  const returned = `I heard a sound start again: ${heardFromHut} ${hum.returned}`;
  const [asked, answered, ...perceived] = after.memories;
  assert.match(asked, /^visitor 1 asked me: .*Why does the hum matter\?/);
  assert.equal(answered, `I answered: «${before.answer}»`);
  assert.deepEqual(perceived, [
    "I saw visitor 1 take the lantern.",
    "I saw visitor 1 leave, going north.",
    stopped,
    returned,
    stopped,
    "I saw visitor 1 come in.",
  ]);

  // A returning player holds only the game's id and token: a new client, and nothing kept from this one.
  const back = new PrivateGameClient(origin);
  await back.current(play.id, play.token);
  await back.act(play.id, play.token, { kind: "talk", characterId: drover.id, topic: "Do you remember me?" });
  const later = told();
  assert.deepEqual(later.memories.slice(0, after.memories.length), after.memories);
  assert.match(later.memories.at(-2), /What happened while I was gone\?/);
  assert.equal(later.memories.at(-1), `I answered: «${after.answer}»`);
  log(`  told on returning: ${later.memories.length} memories, the last ${JSON.stringify(later.memories.at(-1))}`);

  const won = await play.act({ kind: "put", objectId: stone, containerId: "cave.windowsill" });
  assert.deepEqual([won.outcome, won.score, won.maximumScore], ["won", 3, 3]);
}

async function inWorld(title, env, options, play) {
  log(`\n== ${title}`);
  const stateHome = mkdtempSync(join(tmpdir(), "play-drover-"));
  const world = startWorld({ ...childEnv(stateHome), ...env(stateHome) }, options);
  const watchdog = setTimeout(() => world.child.kill("SIGKILL"), RUN_DEADLINE_MS);
  try {
    const { origin, owner, player } = await world.ready;
    for (const role of [owner, player]) if (role?.credential) secrets.add(role.credential);
    await play(origin, player.credential, stateHome);
  } catch (error) {
    if (!(error instanceof assert.AssertionError)) console.error(redact(world.stderrTail.join("\n")));
    throw error;
  } finally {
    clearTimeout(watchdog);
    await stopWorld(world);
    rmSync(stateHome, { recursive: true, force: true });
  }
}

const promptsIn = (stateHome) => join(stateHome, "prompts.jsonl");

try {
  await inWorld("Models off", () => ({ VERCEL_AI_GATEWAY_API_KEY: "" }), [], (origin, token) =>
    withModelsOff(new PrivateGameClient(origin), token));
  await inWorld(
    "A stand-in model",
    (stateHome) => ({
      VERCEL_AI_GATEWAY_API_KEY: "stand-in",
      NODE_OPTIONS: `--import ${new URL("./stand-in-model.mjs", import.meta.url)}`,
      STAND_IN_PROMPTS: promptsIn(stateHome),
    }),
    ["--spend-cap", "5"],
    (origin, token, stateHome) =>
      withStandIn(origin, token, () =>
        readFileSync(promptsIn(stateHome), "utf8").trim().split("\n").map((line) => JSON.parse(line))),
  );
  log("\nPASS: the drover's written answer, what they are told before and after, and what they remember on returning");
} catch (error) {
  console.error(redact(`FAILED: ${error?.stack ?? error}`));
  process.exitCode = 1;
}
