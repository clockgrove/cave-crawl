#!/usr/bin/env node
// Plays the cave with pictures and sound on, through the play tools of the published local world and the media
// desk of the engine it pins (local-desk.mjs), and compares every picture, description, clip and transcript with
// the words of its own turn. The saved win and two halves of a wandering route play side by side, and a friend
// goes into the dark with another player. The hum is measured in the clips themselves. The win is then played with media off,
// its budget spent and the desk down, and must read exactly as it does when nobody asks for pictures or sound.
// The desk is real but for its models: stand-in-voice.mjs speaks, so nothing is spent and no key is needed.
// Usage: node scripts/check-media.mjs [--keep <directory>]   (--keep saves every picture and clip there)
// CLOCKGROVE_ENGINE=<checkout> uses an installed engine instead of getting one from GitHub.

import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { AssertionFailed, check, childEnv, log, packDir, redact, secrets, startWorld, stopWorld } from "./local-world.mjs";
import { downDesk, engineCheckout, startDesk } from "./local-desk.mjs";
import { drop, go, played, Player, take } from "./play-tools.mjs";

const { keep } = parseArgs({ options: { keep: { type: "string" } } }).values;
const read = (path) => JSON.parse(readFileSync(join(packDir, path), "utf8"));
const policy = read("resources/policies/visitors.json");
const look = read("picture/look.json");
const set = read("sounds/set.json");
const { steps } = read("playtest-goldens/twelve-commands.json");
const [hum] = policy.standingSounds;
const LANTERN = "cave.lantern";
const SILL = "cave.windowsill";
const STONE = `visitor-object-${policy.entities.findIndex(({ id }) => id === "cave.stone")}`;
const PEBBLES = `visitor-group-${policy.entities.findIndex(({ id }) => id === "cave.pebbles")}`;
const light = { kind: "light", target: LANTERN };
const extinguish = { kind: "extinguish", target: LANTERN };
const listen = { kind: "listen" };

const INKS = ["#17130f", "#4f687c", "#e2792a"];
const PAPER = "#f0e5cd";

/** The files that belong to this world, by themselves: no engine needed. */
function ownFiles() {
  check(look.pieces[`thing:${STONE}`] && look.pieces[`thing:${PEBBLES}`], "the look file's handles no longer match visitors.json");
  check(look.radio.acts.pickup[STONE] && look.radio.acts.put[STONE], "the stone's sounds no longer match its handle");
  for (const [key, path] of Object.entries(look.pieces)) {
    const colours = readFileSync(join(packDir, "picture", path), "utf8").match(/#[0-9a-f]{3,8}\b/gi) ?? [];
    const other = colours.find((colour) => ![...INKS, PAPER].includes(colour));
    check(!other, `${key} is drawn in ${other}, which is none of the three inks or the paper`);
  }
  const { sounds } = read("sounds/sounds.json");
  const files = Object.values(set).sort();
  check(files.join() === sounds.map(({ file }) => file).sort().join(), `set.json names ${files}, not the recorded sounds`);
  const voices = new Set([look.radio.narrator, ...Object.values(look.radio.voices)].map(({ model, voice }) => `${model} ${voice}`));
  check([...voices].join() === "google/gemini-3.8-flash-tts Charon", `the voices are ${[...voices]}`);
}

const keyWords = (key) => key.replaceAll(/[._:-]+/g, " ");
const sentencesOf = (text) => [...new Intl.Segmenter("en", { granularity: "sentence" }).segment(text)].map(({ segment }) => segment.trim());

/** What the turn's words say was said: the place and who and what is there on arriving, the outcome, and each thing perceived. */
function saidOn({ outcome, look: place, items = [] }) {
  const arrived = !outcome || outcome.performed?.kind === "move";
  const here = [...place.people, ...place.things].map(({ name, container }) => (container ? `${name} in or on ${container.name}` : name));
  return [
    arrived && place.place.description,
    arrived && here.length && `Here: ${here.join(", ")}.`,
    outcome?.text ?? outcome?.reason,
    // The written line ends with its cause and an id, which are for reading, not for hearing.
    ...items.map(({ text, speech, change }) => speech?.text ?? (change ? text?.split(" Why? ")[0] : text)),
  ].filter(Boolean);
}

/** The name of the sound of the turn's own act, when the look file gives it one. */
function actSound({ outcome }) {
  const { performed } = outcome ?? {};
  if (performed?.kind === "move") return "Movement.";
  const act = performed && look.radio.acts[performed.kind]?.[performed.target];
  return act && `${keyWords(act)}.`;
}

/** Every sound the turn's words allow, by its name in a transcript. */
function soundsOn(turn) {
  const { look: place, items = [] } = turn;
  const { ambience } = (place.light !== "dark" && look.radio.places[place.place.name]) || {};
  const change = items.find((item) => item.change)?.change;
  // The desk names the exit it was heard through in brackets when the look no longer gives its phrase.
  const stopped = change?.kind === "sound-stopped" && [change.sound + (change.exit ? ` (${change.exit})` : "")];
  return {
    must: [
      "Made by AI.",
      ...(ambience ? [`${place.place.name}: ${keyWords(ambience)}.`] : []),
      ...(place.heard ?? []).map(({ text }) => text),
      ...[actSound(turn)].filter(Boolean),
    ],
    // A hum that stopped this turn is named once, from where it was heard.
    stopped: stopped || [],
  };
}

/** The transcript says every word of the turn and names every sound of it, and nothing else. */
function transcriptMatches(transcript, turn, where) {
  let rest = ` ${transcript.replaceAll(/\b(?:Narrator|Corrie Tarrow|Guest [0-9a-f]+): /g, "")} `;
  const strike = (words) => {
    if (!rest.includes(words)) return false;
    rest = rest.replace(words, " ");
    return true;
  };
  const { must, stopped } = soundsOn(turn);
  for (const words of saidOn(turn).flatMap(sentencesOf)) check(strike(words), `${where}: the clip leaves out "${words}": ${transcript}`);
  for (const name of must.toSorted((a, b) => b.length - a.length)) check(strike(name), `${where}: the clip lacks "${name}": ${transcript}`);
  if (stopped.length) check(stopped.some(strike), `${where}: the clip never had the hum that stopped`);
  check(rest.trim() === "", `${where}: the clip says more than the words: "${rest.trim()}"`);
}

/** The description the turn's own look gives, and nothing beside it. `names` are the things named to this player so far. */
function descriptionOf({ look: here }, names) {
  const dark = here.light === "dark";
  const state = ({ lit, container }) => {
    const notes = [container && `held by ${container.name}`, lit !== undefined && (lit ? "lit" : "not lit")].filter(Boolean);
    return notes.length ? ` (${notes.join(", ")})` : "";
  };
  const people = [
    ...here.people.map(({ name }) => `${name} (visitor)`),
    ...(here.residents ?? []).map(({ name }) => `${name} (inhabitant)`),
  ];
  const residents = new Set((here.residents ?? []).map(({ id }) => id));
  const things = here.things.filter(({ id }) => !residents.has(id)).map((thing) => thing.name + state(thing));
  // In the dark the look names no place, only the ways the player has been (darkWays).
  const ways = here.exits.map(({ id, name }) => (dark ? id : `${id} to ${name}`));
  const lightWords = { daylight: "in daylight", lantern: "by lantern light", dark: "in the dark" }[here.light];
  const carried = (here.inventory ?? []).map((id) => names.get(id) + (id === LANTERN ? ` (${names.lit ? "lit" : "not lit"})` : ""));
  const list = (entries, none) => (entries.length ? entries.join(", ") : none);
  return (
    `You are in ${here.place.name}, ${lightWords}. Ways out: ${list(ways, "none you can see")}. ` +
    `Here: ${list(things, "nothing you can see")}. You carry: ${list(carried, "nothing")}. With you: ${list(people, "no one")}.`
  );
}

/** Pictures and sound are read with the libraries the desk itself uses. */
function readers(engine) {
  const fromDesk = createRequire(join(engine, "apps/media-desk/package.json"));
  const sharp = fromDesk("sharp");
  const fromMixer = createRequire(
    realpathSync(join(engine, "apps/media-desk/node_modules/@clockgrove/assetgrove-make/package.json")),
  );
  const pixels = (image) => sharp(image).flatten({ background: "#ffffff" }).removeAlpha().raw().toBuffer();
  const [width, height] = look.size;
  const piece = (key) => sharp(readFileSync(join(packDir, "picture", look.pieces[key]))).png().toBuffer();
  /** The picture the turn's words allow: the place's scene, and each loose thing in view with what lies on it. */
  async function allowed({ look: here }) {
    const { sign } = look.places[here.place.name];
    const scene = await sharp(await piece(sign)).extract({ left: 0, top: height, width, height }).toBuffer();
    const residents = new Set((here.residents ?? []).map(({ id }) => id));
    const things = here.things.filter(({ id }) => !residents.has(id));
    const layers = [];
    const place = async (thing, slot, up) => {
      const [x, y] = look.slots.things[slot];
      const [w, h] = look.token;
      const key = thing.lit ? "thing.lit" : `thing:${thing.id}`;
      layers.push({ input: await piece(key), left: (width >> 1) + x - (w >> 1), top: (height >> 1) + y - (h >> 1) * (1 + up) });
    };
    const loose = things.filter(({ container }) => !container);
    for (const [slot, thing] of loose.entries()) await place(thing, slot, 0);
    for (const holder of loose)
      for (const [index, thing] of things.filter(({ container }) => container?.id === holder.id).entries())
        await place(thing, loose.indexOf(holder), index + 1);
    return pixels(await sharp(scene).composite(layers).png().toBuffer());
  }
  return {
    /** How much of the picture, from 0 to 1, is not what the words allow. */
    async beyondWords(image, turn) {
      const [made, wanted] = await Promise.all([pixels(image), allowed(turn)]);
      check(made.length === wanted.length, `a picture of ${made.length} bytes, expected ${wanted.length}`);
      let differ = 0;
      for (let i = 0; i < made.length; i += 3)
        if (Math.max(...[0, 1, 2].map((c) => Math.abs(made[i + c] - wanted[i + c]))) > 60) differ += 1;
      return differ / (made.length / 3);
    },
    async listen(audio) {
      const { MPEGDecoder } = await import(fromMixer.resolve("mpg123-decoder"));
      const decoder = new MPEGDecoder();
      await decoder.ready;
      const { channelData, sampleRate } = decoder.decode(audio);
      decoder.free();
      const mono = channelData[0].map((sample, i) => (sample + (channelData[1] ?? channelData[0])[i]) / 2);
      return { mono, sampleRate };
    },
  };
}

const dB = (power) => 10 * Math.log10(power + 1e-12);
/** The mean power of one pitch from `from` to `to` seconds. */
function power({ mono, sampleRate }, hertz, from, to) {
  let [sin, cos, n] = [0, 0, 0];
  for (let i = Math.round(from * sampleRate); i < Math.min(mono.length, Math.round(to * sampleRate)); i += 1, n += 1) {
    const turn = (2 * Math.PI * hertz * i) / sampleRate;
    sin += mono[i] * Math.sin(turn);
    cos += mono[i] * Math.cos(turn);
  }
  return n ? (sin * sin + cos * cos) / (n * n) : 0;
}

/** The hum's own pitch in hum.wav, and the pitch the stand-in speaks at. */
const HUM_HZ = 130.6;
const VOICE_HZ = 5_000;
const STEP_S = 0.1;

/** The hum and the voice through a clip, in dB, and when the voice begins and ends. */
function hear(clip) {
  const seconds = clip.mono.length / clip.sampleRate;
  const humIn = (from, to) => dB(power(clip, HUM_HZ, from, to));
  const voiceIn = (from, to) => dB(power(clip, VOICE_HZ, from, to));
  const steps = Array.from({ length: Math.floor(seconds / STEP_S) }, (_, i) => i * STEP_S);
  const voiced = steps.filter((at) => voiceIn(at, at + STEP_S) > -45);
  const [begins, ends] = [voiced[0], (voiced.at(-1) ?? 0) + STEP_S];
  return {
    begins,
    /** The hum in half a second just before the voice begins, and through the second after it ends. */
    before: begins === undefined ? undefined : humIn(Math.max(0, begins - 0.6), begins - 0.1),
    after: humIn(ends + 0.1, seconds - 0.1),
    /** The hum against the voice while it speaks, which is mixed at one distance on every turn. */
    beside: begins === undefined ? undefined : humIn(begins + 0.1, ends - 0.1) - voiceIn(begins + 0.1, ends - 0.1),
  };
}

const saved = (name, bytes) => {
  if (keep) writeFileSync(join(resolve(keep), name), bytes);
};

/** The world gives its desk a quarter of a second to take a turn. On a busy machine that can pass, with nothing wrong. */
const TOO_LONG = "Sound clip unavailable. The desk took too long.";
class SlowDesk extends Error {}
const PLAYS = 3;

/** One player with pictures and sound on. Each turn's media is compared with its words. */
class Watcher {
  turns = [];
  /** Every place this player has been in, by its id. */
  been = new Set();
  names = Object.assign(new Map(), { lit: false });

  constructor(player, reader) {
    Object.assign(this, { player, reader });
    this.been.add(player.look.place.id);
    player.asks = { turnMedia: "both", presents: "both" };
  }

  /** Plays one turn and compares its media with its words. `finish` gives every comparison's result. */
  async turn(play) {
    const { names, player } = this;
    const answer = await play();
    const where = `${player.label}, turn ${this.turns.length + 1} (${answer.outcome?.performed?.kind ?? answer.outcome?.status ?? "look"})`;
    for (const { id, name, lit } of [...answer.look.things, ...(answer.outcome?.found ?? [])]) {
      names.set(id, name);
      if (id === LANTERN && lit !== undefined) names.lit = lit;
    }
    this.been.add(answer.look.place.id);
    if (answer.look.light === "dark") this.darkWays(answer.look, where);
    const { performed } = answer.outcome ?? {};
    if (performed?.target === LANTERN && ["light", "extinguish"].includes(performed.kind)) names.lit = performed.kind === "light";
    const stem = `${player.label.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}-${String(this.turns.length + 1).padStart(2, "0")}`;
    const turn = { where, answer, stem, line: player.lines.length, wanted: descriptionOf(answer, names) };
    // As a person does, hear the turn out before the next one.
    const blocks = [...answer.media, ...(answer.clip ? await player.clip(answer) : [])];
    if (blocks.some(({ text }) => text === TOO_LONG)) throw new SlowDesk(where);
    const compared = this.compare(turn, blocks);
    compared.catch(() => {});
    this.turns.push(compared);
    return answer;
  }

  async compare({ where, answer, stem, line, wanted }, blocks) {
    const { reader } = this;
    const text = (start) => blocks.find((block) => block.type === "text" && block.text.startsWith(start))?.text.slice(start.length);
    const came = blocks.map((block) => block.text ?? block.type).join(" | ");
    const files = (type) => blocks.filter((block) => block.type === type).map(({ data }) => Buffer.from(data, "base64"));

    const [image, ...more] = files("image");
    check(image && !more.length, `${where}: not one picture came: ${came}`);
    saved(`${stem}.png`, image);
    const alt = text("Picture description: ");
    check(alt === wanted, `${where}: the picture is described as "${alt}", but the words are "${wanted}"`);
    const beyond = await reader.beyondWords(image, answer);
    check(beyond < 0.001, `${where}: ${(beyond * 100).toFixed(2)}% of the picture is not in the words`);
    const turn = { where, answer, line, image, alt };

    const clips = files("audio");
    // With no line, no hum and no sound of its own act, a turn has nothing to hear.
    const quiet = !saidOn(answer).length && !answer.look.heard?.length && !actSound(answer);
    if (quiet) {
      check(!clips.length && !answer.clip, `${where}: a clip came for a turn with nothing to hear: ${came}`);
      check(text("Sound clip unavailable. "), `${where}: neither a clip nor a word about it came: ${came}`);
      return { ...turn, transcript: "(nothing to hear)" };
    }
    check(clips.length === 1, `${where}: not one clip came: ${came}`);
    saved(`${stem}.mp3`, clips[0]);
    const transcript = text("Clip transcript: ");
    transcriptMatches(transcript, answer, where);
    const sound = hear(await reader.listen(clips[0]));
    this.humMatches({ where, answer, sound });
    return { ...turn, transcript, sound };
  }

  /** The dark gives away no way out: the only ones told are those the player has been, and where they go is not said. */
  darkWays({ place, exits }, where) {
    const space = policy.spaces.find(({ id }) => id === place.id);
    for (const { id, name, to } of exits) {
      check(!name && !to, `${where}: the dark says that ${id} goes to ${name ?? to}`);
      check(this.been.has(space.exits.find((exit) => exit.name === id)?.to), `${where}: the dark tells of ${id}, where the player has not been`);
    }
  }

  /** Every turn, once each has been compared; and each turn's media under its line in the player's record. */
  async finish() {
    this.turns = await Promise.all(this.turns);
    for (const { line, alt, transcript } of this.turns.toReversed())
      this.player.lines.splice(line, 0, `    picture: ${alt}`, `    clip: ${transcript}`);
    return this;
  }

  /** The hum is in the clip exactly while the words have it. */
  humMatches({ where, answer, sound }) {
    const kind = answer.items?.find(({ change }) => change)?.change.kind;
    const now = Boolean(answer.look.heard?.length);
    // Clips with the hum measure -46 dB or more at its pitch, and those without it -66 or less.
    const HEARD = -56;
    if (now) check(sound.after > HEARD, `${where}: no hum at the end of the clip (${sound.after.toFixed(0)} dB)`);
    else check(sound.after < HEARD, `${where}: a hum at the end of the clip (${sound.after.toFixed(0)} dB) that the words don't have`);
    if (kind === "sound-stopped") {
      check(sound.before > HEARD, `${where}: no hum before the line that stops it (${sound.before.toFixed(0)} dB)`);
      check(sound.before - sound.after > 20, `${where}: the hum only fell from ${sound.before.toFixed(0)} to ${sound.after.toFixed(0)} dB`);
    }
    if (kind === "sound-returned") check(sound.before < HEARD, `${where}: the hum sounds before the line that starts it`);
  }

  look() {
    return this.turn(async () => {
      const answer = await this.player.call("play_look");
      this.player.lines.push(`  look | ${answer.look.place.name}`);
      return answer;
    });
  }
  accept(action) {
    return this.turn(() => this.player.accept(action));
  }
  refuse(action, code) {
    return this.turn(async () => {
      const answer = await this.player.act(action);
      check(answer.outcome.code === code, `${this.player.label}: ${JSON.stringify(action)} gave ${answer.outcome.code}, expected ${code}`);
      return answer;
    });
  }
}

async function won(player) {
  const { me } = await player.game();
  check(me.result === "win" && me.score === 3, `${player.label}: ${me.result} with ${me.score} of 3`);
}

/** The saved win, watched and heard. */
async function winning(ready, reader) {
  const player = await Player.start(ready, "The winning route");
  const watch = new Watcher(player, reader);
  await watch.look();
  for (const { action } of steps) await watch.accept(played(action));
  await won(player);
  await watch.finish();
  const last = watch.turns.at(-1);
  check(last.alt.includes("humming stone (held by sill)"), `the last picture is described as ${last.alt}`);
  check(!last.image.equals(watch.turns[0].image), "the last picture is the first one again");

  // The hum by its distance, from the turns whose voice it can be measured against.
  const [hut, , rim, gullet, lit, , shingle] = watch.turns;
  const levels = [hut, rim, gullet, shingle].map(({ answer, sound }) => ({
    from: answer.look.heard[0].text.slice(hum.description.length).trim() || "here",
    place: answer.look.place.name,
    level: sound.beside,
  }));
  check(levels.map(({ from }) => from).join() === "from the north,from below,from below,here", `the hum came ${JSON.stringify(levels)}`);
  for (const [index, { level, place }] of levels.slice(0, 3).entries())
    check(levels[index + 1].level - level > 1, `the hum is no louder after ${place}: ${JSON.stringify(levels)}`);
  player.lines.push(
    `  the hum beside the voice: ${levels.map(({ from, level }) => `${from} ${level.toFixed(1)} dB`).join(", ")}`,
    `  lighting the lantern cut it from ${lit.sound.before.toFixed(0)} to ${lit.sound.after.toFixed(0)} dB`,
  );
  return watch;
}

/** The first half of a route that wins nothing: talk, and the dark without a light. */
async function wandering(ready, reader) {
  const watch = new Watcher(await Player.start(ready, "A wandering route"), reader);
  await watch.look();
  await watch.accept(light);
  await watch.accept({ kind: "talk", personId: "cave.drover", text: "why does the hum matter?" });
  await watch.accept(extinguish);
  await watch.accept(go("north"));
  await watch.accept(go("down"));
  await watch.refuse(go("down"), "too-dark");
  await watch.accept(go("up"));
  await watch.accept(go("south"));
  return watch.finish();
}

/** The other half, from the lit lantern on: things put down and taken up, and the dark beside the stone. */
async function wanderingBelow(ready, reader) {
  const player = await Player.start(ready, "Wandering below");
  const watch = new Watcher(player, reader);
  await watch.accept(light);
  await watch.accept(take(LANTERN));
  for (const exit of ["north", "down", "down"]) await watch.accept(go(exit));
  await watch.refuse(listen, "state-condition");
  await watch.accept(drop(LANTERN));
  await watch.accept(extinguish);
  await watch.accept(listen);
  await watch.accept(take(STONE));
  await watch.accept(take(LANTERN));
  await watch.accept(light);
  await watch.accept(drop(STONE));
  await watch.accept(take(STONE));
  return watch.finish();
}

/** Two players in the dark: the friend is named in the words and the description, and the dark stays dark. */
async function inTheDarkTogether(ready, reader) {
  const player = await Player.start(ready, "Two players in the dark");
  const friend = await Player.join(ready, "The friend", player.start.invitation);
  for (const exit of ["north", "down"]) await friend.accept(go(exit));
  const watch = new Watcher(player, reader);
  await watch.accept(go("north"));
  await watch.accept(go("down"));
  await watch.finish();
  const { answer, alt } = watch.turns.at(-1);
  check(answer.look.people.length === 1 && alt.includes(answer.look.people[0].name), `the friend is not described: ${alt}`);
  return watch;
}

function darkIsDark(watches) {
  const turns = watches.flatMap(({ turns }) => turns);
  const [dark, others] = [true, false].map((is) => turns.filter(({ answer }) => (answer.look.light === "dark") === is));
  const places = new Set(dark.map(({ answer }) => answer.look.place.id));
  check(places.size === 2, `the dark was seen in ${[...places]}`);
  for (const { image, where } of dark) check(image.equals(dark[0].image), `${where}: this dark picture is not the same as the others`);
  for (const { image, where } of others) check(!image.equals(dark[0].image), `${where}: a lit place has the dark picture`);
  log(`\nThe dark: ${dark.length} pictures in ${places.size} places, all the same bytes`);
}

/** What the desk asked its models for: the turns' lines in the look file's voice, and no sound or picture. */
function voicesMatch(calls) {
  const refused = calls.filter((call) => call.refused);
  check(!refused.length, `the desk asked a model for more than speech: ${JSON.stringify(refused[0])}`);
  const { delivery, dark, stopped } = look.radio.narrator;
  const spoken = (words, expected) => {
    const said = calls.filter((call) => call.words === words);
    check(said.length, `nobody said "${words}"`);
    for (const { voice, delivery: how } of said) check(voice === "Charon" && how === expected, `"${words}" was said by ${voice}: ${how}`);
  };
  spoken("You arrive in The Rim.", delivery);
  spoken("It is too dark to see.", `${delivery}, ${dark}`);
  spoken(hum.returned, `${delivery}, ${dark}`);
  spoken(hum.stopped, `${delivery}, ${stopped}`);
  log(`The voice: ${calls.length} lines, all Charon, each in its own delivery`);
}

const plain = (answer) =>
  JSON.stringify([answer.outcome, answer.look, answer.perceived, answer.speech]).replaceAll(
    /persona-guest-[0-9a-f]+|Guest [0-9a-f]+|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g,
    "<id>",
  );

/** The saved win with `asks`; its words, and what came in place of the media. */
async function withoutMedia(ready, label, asks, notice) {
  const player = await Player.start(ready, label);
  player.asks = asks;
  const words = [];
  let slowest = 0;
  for (const { action } of steps) {
    const from = performance.now();
    const answer = await player.accept(played(action));
    slowest = Math.max(slowest, performance.now() - from);
    words.push(plain(answer));
    const media = answer.media.map(({ text, type }) => text ?? type);
    // Each says why it didn't come. A slow desk may be told as that before it is asked anything.
    const told = media.filter((line) => notice.test(line) || line === TOO_LONG);
    if (notice) check(media.length === 2 && told.length === 2, `${label}: ${JSON.stringify(media)}`);
    else check(!media.length, `${label}: media came unasked: ${JSON.stringify(media)}`);
  }
  await won(player);
  log(`${label}: won in ${steps.length} commands for 3 of 3, the slowest answer ${(slowest / 1000).toFixed(1)} s`);
  return words;
}

async function main() {
  const scratch = mkdtempSync(join(tmpdir(), "check-media-"));
  if (keep) mkdirSync(resolve(keep), { recursive: true });
  const running = [];
  const inWorld = async (name, env, play) => {
    mkdirSync(join(scratch, name));
    const world = startWorld({ ...childEnv(join(scratch, name)), ...env });
    running.push(() => stopWorld(world));
    try {
      const ready = await world.ready;
      for (const role of [ready.owner, ready.player]) if (role?.credential) secrets.add(role.credential);
      return await play(ready);
    } catch (error) {
      if (!(error instanceof AssertionFailed || error instanceof SlowDesk)) console.error(redact(world.stderrTail.slice(-10).join("\n")));
      throw error;
    }
  };
  const desk = async (engine, options) => {
    const started = await startDesk(engine, scratch, options);
    running.push(started.stop);
    return started;
  };
  try {
    ownFiles();
    const engine = await engineCheckout(scratch);
    const reader = readers(engine);
    const both = { turnMedia: "both", presents: "both" };
    // Each watched scene has a world and a desk to itself. One whose desk was too slow is played again, and says so.
    const watched = async (scene, play = 1) => {
      const { env, calls } = await desk(engine);
      try {
        const watch = await inWorld(`${scene.name}-${play}`, env, (ready) => scene(ready, reader));
        return { watch, calls: calls() };
      } catch (error) {
        if (!(error instanceof SlowDesk) || play === PLAYS) throw error;
        log(`${error.message}: the desk took over a quarter of a second to take the turn; playing the scene again`);
        return watched(scene, play + 1);
      }
    };
    const results = await Promise.allSettled([
      ...[winning, wandering, wanderingBelow, inTheDarkTogether].map((scene) => watched(scene)),
      inWorld("off", {}, (ready) =>
        Promise.all([
          withoutMedia(ready, "Nobody asks for media", {}),
          withoutMedia(ready, "Media off", both, /unavailable\. The media desk is off\./),
        ]),
      ),
      desk(engine, { budgetMicrousd: 0 }).then(async ({ env, calls }) => {
        const words = await inWorld("spent", env, (ready) => withoutMedia(ready, "The budget spent", both, /unavailable\. .*budget/));
        check(!calls().length, "the desk asked a model with its budget spent");
        return words;
      }),
      downDesk().then((env) => inWorld("down", env, (ready) => withoutMedia(ready, "The desk down", both, /unavailable\./))),
    ]);
    const failed = results.filter(({ status }) => status === "rejected");
    for (const { reason } of failed.slice(1)) console.error(redact(`FAILED: ${reason?.message ?? reason}`));
    if (failed.length) throw failed[0].reason;
    const [[words, off], budget, down] = results.slice(-3).map(({ value }) => value);
    const scenes = results.slice(0, -3).map(({ value }) => value);
    const watches = scenes.map(({ watch }) => watch);
    for (const { player } of watches) player.print();
    darkIsDark(watches);
    voicesMatch(scenes.flatMap(({ calls }) => calls));
    for (const [name, other] of Object.entries({ "media off": off, "the budget spent": budget, "the desk down": down }))
      for (const [index, line] of words.entries()) check(line === other[index], `command ${index + 1} reads differently with ${name}:\n${line}\n${other[index]}`);
    log("\nPASS: every picture and clip matches its turn's words, the hum comes, goes and fades with distance, and the cave is won without any of it");
    return 0;
  } catch (error) {
    console.error(redact(`FAILED: ${error instanceof AssertionFailed ? error.message : (error?.stack ?? error)}`));
    return 1;
  } finally {
    await Promise.allSettled(running.map((stop) => stop()));
    rmSync(scratch, { recursive: true, force: true });
  }
}

process.exitCode = await main();
