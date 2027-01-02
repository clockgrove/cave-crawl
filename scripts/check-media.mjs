#!/usr/bin/env node
// Exercise the published world, including its factory, through guest MCP tools.
// --keep DIR saves radio and drawing comparisons. --suite selects a focused run.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { MPEGDecoder } from "mpg123-decoder";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { AssertionFailed, check, log, packDir, redact, secrets, stopWorld } from "./local-world.mjs";
import { mediaWorld } from "./media-world.mjs";
import { drop, go, played, Player, take } from "./play-tools.mjs";

const { keep, suite } = parseArgs({ options: { suite: { type: "string" }, keep: { type: "string" } } }).values;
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

/** The first colour in a drawing that is none of the inks or the paper. */
async function strayColour(path) {
  const pixels = await sharp(path).ensureAlpha().raw().toBuffer();
  for (let i = 0; i < pixels.length; i += 4) {
    const colour = `#${pixels.toString("hex", i, i + 3)}`;
    if (pixels[i + 3] !== 0 && ![...INKS, PAPER].includes(colour)) return colour;
  }
}

/** The files that belong to this world, by themselves: no engine needed. */
async function ownFiles() {
  check(look.pieces[`thing:${STONE}`] && look.pieces[`thing:${PEBBLES}`], "the look file's handles no longer match visitors.json");
  check(look.radio.acts.pickup[STONE] && look.radio.acts.put[STONE], "the stone's sounds no longer match its handle");
  for (const [key, path] of Object.entries(look.pieces)) {
    const other = await strayColour(join(packDir, "picture", path));
    check(!other, `${key} is drawn in ${other}, which is none of the three inks or the paper`);
  }
  const { sounds } = read("sounds/sounds.json");
  const files = [...new Set(Object.values(set))].sort();
  check(files.join() === sounds.map(({ file }) => file).sort().join(), `set.json names ${files}, not the recorded sounds`);
  check(files.length === 12, "expected twelve recordings");
  const { places, ways, acts, sounds: standing } = look.radio;
  const cues = {
    "hut.wav": places["Drover's Hut"].ambience,
    "rim.wav": places["The Rim"].ambience,
    "gullet.wav": places["The Gullet"].ambience,
    "shingle.wav": places["The Shingle"].ambience,
    "hum.wav": standing[hum.description],
    "climb.wav": ways.up,
    "shingle-steps.wav": "footsteps." + places["The Shingle"].floor,
    "lantern-lift.wav": acts.pickup[LANTERN],
    "lantern-light.wav": acts.light[LANTERN],
    "lantern-out.wav": acts.extinguish[LANTERN],
    "stone-lift.wav": acts.pickup[STONE],
    "stone-sill.wav": acts.put[STONE],
  };
  check(ways.down === undefined, "down overrides the Shingle floor");
  for (const [file, cue] of Object.entries(cues)) check(set[cue] === file, "wrong recording for " + cue);
  check(set["footsteps." + places["The Gullet"].floor] === "climb.wav", "climbing down into the lit Gullet has no recording");
  const voices = new Set([look.radio.narrator, ...Object.values(look.radio.voices)].map(({ model, voice }) => `${model} ${voice}`));
  check([...voices].join() === "google/gemini-3.8-flash-tts Charon", `the voices are ${[...voices]}`);
}

const capital = (words) => words[0].toUpperCase() + words.slice(1);
const keyWords = (key) => key.replaceAll(/[._:-]+/g, " ");
const sentencesOf = (text) => [...new Intl.Segmenter("en", { granularity: "sentence" }).segment(text)].map(({ segment }) => segment.trim());

/** What the turn's words say was said: the place and who and what is there on arriving, the outcome, and each thing perceived. */
function saidOn({ outcome, look: place, items = [] }) {
  const arrived = !outcome || outcome.performed?.kind === "move";
  const here = [...place.people, ...place.things].map(({ name, container }) => (container ? `${name} in or on ${container.name}` : name));
  return [
    arrived && place.place.description,
    arrived && here.length && `Here: ${here.join(", ")}.`,
    // A player reads what they did with a thing. Where a walk ended is told.
    outcome?.performed && outcome.performed.kind !== "move" ? undefined : (outcome?.text ?? outcome?.reason),
    // The written line ends with its cause and an id, which are for reading, not for hearing.
    ...items.map(({ text, speech, change }) => speech?.text ?? (change ? text?.split(" Why? ")[0] : text)),
  ].filter(Boolean);
}

/** The sound the look file gives this act on this thing. */
const ownSound = (outcome) => outcome?.performed && look.radio.acts[outcome.performed.kind]?.[outcome.performed.target];

/** The name of the sound of the turn's own act, when the look file gives it one. */
function actSound({ outcome }) {
  const { performed } = outcome ?? {};
  if (performed?.kind === "move") return performed.target === "down" ? "Footsteps." : "Movement.";
  const act = ownSound(outcome);
  return act && `${keyWords(act)}.`;
}

/** Every sound the turn's words allow, by its name in a transcript. */
function soundsOn(turn) {
  const { look: place, items = [] } = turn;
  const { ambience } = (place.light !== "dark" && look.radio.places[place.place.name]) || {};
  const change = items.find((item) => item.change)?.change;
  // The factory names the exit it was heard through in brackets when the look no longer gives its phrase.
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
  let rest = ` ${transcript.replaceAll(/(?<!said to )\b(?:Narrator|Corrie Tarrow|Guest [0-9a-f]+): /g, "")} `;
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
  const state = ({ container }) => (container ? ` (held by ${container.name})` : "");
  const people = [
    ...here.people.map(({ name }) => `${name} (visitor)`),
    ...(here.residents ?? []).map(({ name }) => `${name} (inhabitant)`),
  ];
  const residents = new Set((here.residents ?? []).map(({ id }) => id));
  const things = here.things.filter(({ id }) => !residents.has(id)).map((thing) => thing.name + state(thing));
  // In the dark the look names no place, only the ways the player has been (darkWays).
  const ways = here.exits.map(({ id, name }) => (name ? `${id} to ${name}` : id));
  const carried = (here.inventory ?? []).map((id) => names.get(id));
  const list = (entries, none) => (entries.length ? entries.join(", ") : none);
  const known = new Map([...names, ...here.things.map(({ id, name }) => [id, name])]);
  const facts = (here.visibleFacts ?? []).filter(({ fact }) => look.facts.includes(fact)).map(({ subject, words }) => ` ${capital(known.get(subject))}: ${words}`);
  return (
    `You are in ${here.place.name}${dark ? ", in the dark" : `. ${capital(here.lightWords)}`}. Ways out: ${list(ways, "none you can see")}. ` +
    `Here: ${list(things, "nothing you can see")}. You carry: ${list(carried, "nothing")}. With you: ${list(people, "no one")}.${facts.join("")}`
  );
}

function readers() {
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
      const key = thing.lit ? `thing:${thing.id}@burning=burning` : `thing:${thing.id}`;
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
      // Below the place comes a strip with the light and what is lit, in the words the description gives.
      check(made.length >= wanted.length, `a picture of ${made.length} bytes, expected at least ${wanted.length}`);
      let differ = 0;
      for (let i = 0; i < wanted.length; i += 3)
        if (Math.max(...[0, 1, 2].map((c) => Math.abs(made[i + c] - wanted[i + c]))) > 60) differ += 1;
      return differ / (wanted.length / 3);
    },
    async listen(audio) {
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
    /** The hum once the voice ends against that voice, which is mixed at one distance on every turn. A hum can start after its line. */
    beside: begins === undefined ? undefined : humIn(ends + 0.1, seconds - 0.1) - voiceIn(begins + 0.1, ends - 0.1),
  };
}

const saved = (name, bytes) => {
  if (keep) writeFileSync(join(resolve(keep), name), bytes);
};

/** One player with pictures and sound on. Each turn's media is compared with its words. */
class Watcher {
  turns = [];
  /** Every place this player has been in, by its id. */
  been = new Set();
  names = Object.assign(new Map(), { lit: false });

  constructor(player, reader) {
    Object.assign(this, { player, reader });
    this.been.add(player.look.place.id);
    player.asks = { turnMedia: "radio", presents: "both" };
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
    const radio = answer.clip ? await player.clip(answer) : answer.media;
    const drawing = await player.call("play_look", { turnMedia: "pictures" });
    const blocks = [...drawing.media, ...radio];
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
    const alt = text("Picture description: ")?.replace(/ Since your last look: nothing changed\.$/, "");
    check(alt === wanted, `${where}: the picture is described as "${alt}", but the words are "${wanted}"`);
    const beyond = await reader.beyondWords(image, answer);
    check(beyond < 0.001, `${where}: ${(beyond * 100).toFixed(2)}% of the picture is not in the words`);
    const turn = { where, answer, line, image, alt };

    const clips = files("audio");
    // A refused act changed nothing, so it costs nothing: its reason comes in words alone.
    if (answer.outcome?.status === "refused") {
      check(!clips.length && !answer.clip, `${where}: a clip came for a refused act: ${came}`);
      return { ...turn, transcript: "(refused)" };
    }
    // With no line, no hum and no sound of its own act, a turn has nothing to hear.
    const quiet = !saidOn(answer).length && !answer.look.heard?.length && !actSound(answer);
    if (quiet) {
      check(!clips.length && !answer.clip, `${where}: a clip came for a turn with nothing to hear: ${came}`);
      check(text("Radio play unavailable. "), `${where}: neither a clip nor a word about it came: ${came}`);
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

  /** Only previously visited destinations may be named in the dark. */
  darkWays({ place, exits }, where) {
    const space = policy.spaces.find(({ id }) => id === place.id);
    for (const { id, name, to } of exits) {
      const destination = policy.spaces.find((room) => room.id === space.exits.find((exit) => exit.name === id)?.to);
      check(!name || name === destination?.name, `${where}: wrong remembered exit ${name}`);
      check(!to || to === destination?.id, `${where}: wrong remembered destination ${to}`);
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

/** What the factory asked its models for: the turns' lines in the look file's voice, and no sound or picture. */
function voicesMatch(calls) {
  const refused = calls.filter((call) => call.refused);
  check(!refused.length, `the factory asked a model for more than speech: ${JSON.stringify(refused[0])}`);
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
  JSON.stringify([{ ...answer.outcome, changeNumber: undefined }, answer.look, answer.perceived, answer.speech]).replaceAll(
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
    if (notice) check(media.length && media.every((line) => notice.test(line)), `${label}: ${JSON.stringify(media)}`);
    else check(!media.length, `${label}: media came unasked`);
  }
  await won(player);
  log(`${label}: won in ${steps.length} commands for 3 of 3, the slowest answer ${(slowest / 1000).toFixed(1)} s`);
  return words;
}

const both = { turnMedia: "both", presents: "both" };
const notice = (blocks) => blocks.filter(({ type }) => type === "text").map(({ text }) => text).join(" ");
const has = (blocks, kind) => blocks.some(({ type, data }) => type === kind && data?.length);
const off = /^Pictures and sound unavailable\. Media is off\.$/;

async function wins(ready, enabled) {
  const ask = enabled ? both : {};
  const act = async (player, action) => {
    player.asks = ask;
    const { media } = await player.accept(action);
    if (enabled) {
      check(has(media, "image") && has(media, "audio"), `${player.label}: ${notice(media)}`);
      check(notice(media).includes("Picture description:") && notice(media).includes("Clip transcript:"), "missing captions");
    } else check(!media.length, "media came unasked");
  };
  const solo = await Player.start(ready, "Solo");
  for (const { action } of steps) await act(solo, played(action));
  await won(solo);
  const player = await Player.start(ready, "Together");
  const friend = await Player.join(ready, "Friend", player.start.invitation);
  await act(player, take(LANTERN));
  for (const exit of ["north", "down"]) for (const one of [player, friend]) await act(one, go(exit));
  await act(player, light);
  await act(friend, go("down"));
  await act(player, extinguish);
  for (const { action } of steps.slice(6)) await act(friend, played(action));
  for (const one of [player, friend]) check((await one.game()).me.result === "win", "missing shared win");
  log(`PASS: solo and shared wins with media ${enabled ? "on" : "off"}`);
}

async function requests(ready, mode) {
  const player = await Player.start(ready, mode);
  const lookFor = async (turnMedia) => {
    const answer = await player.call("play_look", { turnMedia, presents: "both" });
    return answer.clip ? player.clip(answer) : answer.media;
  };
  const turn = await lookFor("both");
  if (mode === "off") {
    for (const blocks of [turn, await lookFor("painting"), await lookFor("radio")])
      check(off.test(notice(blocks)) && blocks.length === 1, "missing media-off explanation");
    return;
  }
  if (mode === "down") {
    check(notice(turn).includes("Picture unavailable.") && notice(turn).includes("Sound clip unavailable."), notice(turn));
  } else {
    check(has(turn, "image") && has(turn, "audio"), notice(turn));
    check(notice(turn).includes("Clip transcript: You are in Drover's Hut, in daylight."), "wrong guest clip");
  }
  let art = await lookFor("painting");
  for (let i = 0; i < 40 && notice(art).startsWith("The world is still painting"); i++) {
    await new Promise((done) => setTimeout(done, 1500));
    art = await lookFor("painting");
  }
  // In the lit Gullet the hum is silent, leaving the narrator and the water.
  for (const { action } of steps.slice(0, 4)) await player.accept(played(action));
  const play = await lookFor("radio");
  if (mode === "on") {
    check(has(art, "image") && notice(art).includes("Made by AI. You are in Drover's Hut"), notice(art));
    check(has(play, "audio") && notice(play).includes("The Gullet: ticking water. Narrator: A tight throat"), notice(play));
  } else {
    check(notice(art).includes("Painting unavailable."), notice(art));
    check(!has(play, "audio") && notice(play).includes("Radio play unavailable."), notice(play));
    if (mode === "spent") check(notice(play).includes("There are none left for now."), notice(play));
  }
  log(`PASS: guest picture, clip, painting and radio requests (${mode})`);
}

async function inWorld(mode, play) {
  const dir = mkdtempSync(join(tmpdir(), "check-media-"));
  let world;
  try {
    world = mediaWorld(dir, mode);
    const ready = await world.ready;
    for (const role of [ready.owner, ready.player]) if (role?.credential) secrets.add(role.credential);
    return await play(ready, world);
  } finally {
    if (world) await stopWorld(world);
    rmSync(dir, { recursive: true, force: true });
  }
}

async function fallbacks() {
  const words = await inWorld("off", async (ready) => {
    await requests(ready, "off");
    const plain = await withoutMedia(ready, "Words", {});
    const disabled = await withoutMedia(ready, "Media off", both, off);
    check(plain.join() === disabled.join(), "media off changed the words");
    return plain;
  });
  for (const mode of ["spent", "down"]) await inWorld(mode, async (ready, world) => {
    await requests(ready, mode);
    const other = await withoutMedia(ready, mode, { turnMedia: "radio", presents: "sound" }, /^Radio play unavailable\./);
    check(words.join() === other.join(), mode + " changed the words");
    if (mode === "spent") check(!world.calls().length, "the factory asked a model with its budget spent");
  });
}

async function radio() {
  const reader = readers();
  const scenes = [];
  const calls = [];
  for (const scene of [winning, wandering, wanderingBelow, inTheDarkTogether]) {
    await inWorld("on", async (ready, world) => {
      const watch = await scene(ready, reader);
      watch.player.print();
      scenes.push(watch);
      calls.push(...world.calls());
    });
  }
  darkIsDark(scenes);
  voicesMatch(calls);
}

const suites = {
  wins: async () => {
    for (const mode of ["off", "on"]) await inWorld(mode, (ready) => wins(ready, mode === "on"));
  },
  requests: async () => {
    await inWorld("on", async (ready, world) => {
      await requests(ready, "on");
      const calls = world.calls();
      check(calls.some(({ painting }) => painting?.includes(look.style)), "missing block-print prompt");
      const speech = calls.filter(({ words }) => words);
      check(speech.length && speech.every(({ voice, delivery }) =>
        voice === "Charon" && delivery === look.radio.narrator.delivery), "wrong Gullet voice");
    });
    await fallbacks();
  },
  radio,
};

try {
  if (keep) mkdirSync(resolve(keep), { recursive: true });
  await ownFiles();
  if (suite) await suites[suite]();
  else for (const run of Object.values(suites)) await run();
} catch (error) {
  console.error(redact(`FAILED: ${error instanceof AssertionFailed ? error.message : error.stack}`));
  process.exitCode = 1;
}
