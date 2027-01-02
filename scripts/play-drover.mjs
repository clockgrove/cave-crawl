#!/usr/bin/env node
// Talks to the drover through the play tools, in two local worlds: one with models off, for the written
// answers, and one whose model is a local stand-in (stand-in-model.mjs), to read exactly what the engine
// tells the drover: how they speak, what they saw and heard from the hut and what the player said before.
// The stand-in answers nothing real: this checks what the drover knows, not how a model words it.
// Usage: node scripts/play-drover.mjs   (exit 0 only when every assertion passes)

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { log, packDir, redact, runWorld, RunTimeout } from "./local-world.mjs";
import { go, Player, take } from "./play-tools.mjs";

const read = (path) => JSON.parse(readFileSync(join(packDir, path), "utf8"));

const DROVER = "cave.drover";
const LANTERN = "cave.lantern";
const visitors = read("resources/policies/visitors.json");
const { name, unavailable } = visitors.entities.find(({ id }) => id === DROVER);
const [hum] = visitors.standingSounds;
const { subjects, characters } = read("resources/policies/behavior.json").policy.stances;
const { communicationStyle } = read("resources/archetypes/drover.json").components["clockgrove.personality"].state;
const written = characters
  .find(({ actorId }) => actorId === DROVER)
  .subjects.map(({ subject, tell }) => ({ question: subjects.find(({ id }) => id === subject).asked[0], says: tell.says }));

// The solution: where the stone lies, how to find it, and that it is quiet in light.
const SOLUTION = /\b(dark\w*|light\w*|lit|lantern|lamp|candle|gullet|shingle|pebbles?|listen\w*|touch\w*|feel\w*)\b/i;

const inHut = ({ look }) => look.residents?.some((resident) => resident.id === DROVER && resident.name === name);

async function ask(player, words) {
  const { outcome } = await player.accept({ kind: "talk", personId: DROVER, text: words });
  assert.equal(outcome.reply?.speaker.id, DROVER, `nobody answered "${words}"`);
  log(`  ${words}\n    ${name}: ${outcome.reply.text}`);
  return outcome.reply.text;
}

async function withModelsOff(ready) {
  const player = await Player.start(ready, "Models off");
  assert.match((await player.game()).game.about, new RegExp(`${name}.*talk to them`), "the game does not say to talk to the drover");
  assert(inHut(player), "the drover is not in the hut at the start");
  assert.match(player.look.place.description, /drover .*ready to talk/);
  for (const { question, says } of written) assert.equal(await ask(player, `${question}?`), says);
  assert.equal(await ask(player, "Good evening. How is the fire?"), unavailable);
  for (const line of [unavailable, communicationStyle, hum.stopped, hum.returned, ...written.map(({ says }) => says)]) {
    assert.doesNotMatch(line, SOLUTION);
  }
}

async function withStandIn(ready, prompts) {
  const told = () => {
    const { user } = prompts().at(-1);
    const scene = user.split("You perceive:\n")[1].split("\n\n")[0].split("\n");
    return { scene, saw: scene.filter((line) => line.startsWith("You saw")), user };
  };
  const question = "What did you hear while I was gone?";
  async function askAboutHum(visitor, words, expected) {
    const count = prompts().length;
    assert.equal(await ask(visitor, words), unavailable);
    const replies = prompts();
    assert(replies.length > count, `no new reply prompt for "${words}"`);
    const { user } = replies.at(-1);
    assert(user.includes(JSON.stringify(words)));
    assert(user.includes("If none come to mind, say you're unsure."));
    const context = JSON.parse(user.split("\n").find((line) => line.includes('"untrusted":[')));
    const heard = context.untrusted
      .filter((item) => item.source === "episode" && item.text.startsWith("I heard a sound"))
      .map(({ known, text }) => {
        assert.equal(known.how.way, "heard");
        return text;
      });
    assert.deepEqual(heard, expected, words);
    for (const line of heard) assert.doesNotMatch(line, SOLUTION);
  }
  const player = await Player.start(ready, "A stand-in model");

  const greeting = "Good evening. How is the fire?";
  assert.equal(await ask(player, greeting), unavailable);
  const before = told();
  log(`  told before:\n${before.scene.map((line) => `    ${line}`).join("\n")}`);
  assert(before.user.includes(JSON.stringify(communicationStyle).slice(1, -1)), "the drover is not told how they speak");
  assert.deepEqual(before.saw, ["You saw the visitor speaking to you arrive."]);

  await askAboutHum(player, question, []);
  await player.accept(go("north"));
  await player.accept(go("down"));
  await player.accept(go("up"));
  await player.accept(go("south"));
  await askAboutHum(player, question, []);

  await player.accept(take(LANTERN));
  await player.accept(go("north"));
  assert(!inHut(player), "the drover followed the player to the Rim");
  await player.accept(go("down"));
  await player.accept({ kind: "light", target: LANTERN });
  await player.accept(go("down"));
  assert(!inHut(player), "the drover followed the player below");
  await player.accept(go("up"));
  await player.accept(go("up"));
  await player.accept(go("south"));
  assert(inHut(player), "the drover is not in the hut when the player comes back");

  // A returning player holds only the token: nothing else is kept from the first one.
  const back = new Player(ready, "A stand-in model, on returning");
  back.token = player.token;
  // Recall can miss a real change. In that case Corrie must leave it open.
  await askAboutHum(back, "Did you notice anything while I was gone?", []);
  await ask(back, "Do you remember me?");
  const after = told();
  log(`  told on returning:\n${after.scene.map((line) => `    ${line}`).join("\n")}`);
  assert(after.user.includes(greeting), "the drover does not remember what the player said");
  assert(after.saw.some((line) => /pick up an object/.test(line)), "the drover did not see the lantern taken");
  assert.doesNotMatch(after.scene.join("\n"), /gullet|shingle|pebbles/i, "the drover knows what happened below");

  // Recall lists the newest episode first. Only the hut hears the hum from the north.
  const changes = [
    "I heard a sound start again: You hear a low, steady hum from the north The low hum starts up again.",
    "I heard a sound stop: You hear a low, steady hum from the north The hum breaks off, as if the rock were holding its breath.",
  ];
  // With the stand-in, offline recall matches “hear” to “hearing” by word.
  // A deployed world finds memories for other wordings by meaning.
  for (const words of [
    "Did you hear the hum change?",
    question,
    "Did you hear anything while I was away?",
    "What did you hear while I was below?",
    "What did you hear?",
  ]) {
    await askAboutHum(back, words, changes);
  }
  assert.equal(
    await ask(back, "What happened last night?"),
    "Last night the hum came up through the floor of the hut, louder than I ever heard it. I did not sleep.",
  );

  // The meaning matcher sees the subject's claims and examples even when the literal wording differs.
  // The stand-in declines that call, so also guard the inputs that could divert a question about sounds.
  const night = subjects.find(({ id }) => id === "last-night");
  const examples = night.facts.flatMap(({ claims }) => claims.flatMap(({ says, heard }) => [says, ...heard]));
  for (const phrase of [...night.asked, ...examples]) assert.doesNotMatch(phrase, /hum|hear|heard|sound/i);
}

function inWorld(title, env, options, play) {
  return runWorld("play-drover-", (ready, stateHome) => {
    log(`\n== ${title}`);
    return play(ready, stateHome);
  }, {
    env,
    options,
    onError(error, tail) {
      if (tail !== undefined && !(error instanceof assert.AssertionError)) console.error(tail);
      throw error;
    },
  });
}

const promptsIn = (stateHome) => join(stateHome, "prompts.jsonl");

try {
  await inWorld("Models off", () => ({ VERCEL_AI_GATEWAY_API_KEY: "" }), [], withModelsOff);
  await inWorld(
    "A stand-in model",
    (stateHome) => ({
      VERCEL_AI_GATEWAY_API_KEY: "stand-in",
      NODE_OPTIONS: `--import ${new URL("./stand-in-model.mjs", import.meta.url)}`,
      STAND_IN_PROMPTS: promptsIn(stateHome),
    }),
    ["--spend-cap", "5"],
    (ready, stateHome) =>
      withStandIn(ready, () =>
        readFileSync(promptsIn(stateHome), "utf8").trim().split("\n").map((line) => JSON.parse(line))),
  );
  log("\nPASS: the drover's written answers, what they are told before and after, and what they remember on returning");
} catch (error) {
  console.error(redact(`FAILED: ${error instanceof RunTimeout ? error.message : error?.stack ?? error}`));
  process.exitCode = 1;
}
