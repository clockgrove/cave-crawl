// Build the inline assets required by Clockgrove and check the deployed copy against the pack.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import wavefile from "wavefile";
import { packDir } from "./local-world.mjs";

const read = (file) => JSON.parse(readFileSync(join(packDir, file), "utf8"));
const path = "deploy/environments/production.json";
const production = read(path);
const factory = production.mediaFactory;
const look = read("picture/look.json");
const set = read("sounds/set.json");
const files = {};
for (const file of [look.font, ...Object.values(look.pieces)]) files[file] = readFileSync(join(packDir, "picture", file), "base64");

// Every job carries all the files. Send full-length recordings at the mixer's
// 24 kHz rate, retaining both channels of the beds and the original WAVs in Git LFS.
for (const file of Object.values(set)) {
  const wav = new wavefile.WaveFile(readFileSync(join(packDir, "sounds", file)));
  wav.toSampleRate(24_000);
  files[file] = Buffer.from(wav.toBuffer()).toString("base64");
}

// A free clip represents light, even when the player cannot identify the room.
// The factory requires exactly ten seconds per bed. Radio uses the full recordings.
for (const [light, source] of Object.entries({ daylight: "rim", illuminated: "gullet", dark: "hum" })) {
  const wav = new wavefile.WaveFile(Buffer.from(files[source + ".wav"], "base64"));
  const rate = wav.fmt.sampleRate;
  const [channel] = wav.getSamples(false);
  const bed = new wavefile.WaveFile();
  bed.fromScratch(1, rate, wav.bitDepth, channel.slice(0, 10 * rate));
  files[look.sounds["light." + light]] = Buffer.from(bed.toBuffer()).toString("base64");
}

if (import.meta.main && process.argv.includes("--write")) {
  Object.assign(factory, { look, set, files });
  writeFileSync(join(packDir, path), JSON.stringify(production, null, 2) + "\n");
}

assert.equal(production.playerMedia, undefined);
assert.ok(Number.isInteger(factory.maxInstances) && factory.maxInstances > 0);
const { allowanceMicrousd, limitMicrousd, making } = factory.paid;
assert.equal(allowanceMicrousd, 20_000_000);
assert.equal(making.painter.model, "openai/gpt-image-2.6-sunburst");
assert.equal(making.painter.maxMicrousd, 300_000);
assert.equal(making.reader.maxMicrousd, 30_000);
assert.ok(limitMicrousd >= making.painter.maxMicrousd + 2 * making.reader.maxMicrousd);
assert.deepEqual(factory.look, look);
assert.deepEqual(factory.set, set);
assert.deepEqual(Object.keys(factory.files).sort(), Object.keys(files).sort());
for (const [file, data] of Object.entries(files)) assert.ok(factory.files[file] === data, "Stale media file " + file);
export const media = { look, set, files, paid: factory.paid };
