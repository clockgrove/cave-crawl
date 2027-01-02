// Stand-ins for the factory gateway. Only the provider responses are synthetic.
// A line is spoken as a high tone so the
// real mixer's low hum can be measured beside it, and the line check gets back the words that clip was made
// from. Each call is recorded in STAND_IN_CALLS. Any other request to the gateway is refused.

import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import wavefile from "wavefile";
import sharp from "sharp";
const { WaveFile } = wavefile;

const GATEWAY_ORIGIN = "https://ai-gateway.vercel.sh";
const RATE = 24_000;
/** The tone each line is spoken as, in Hz: far above the hum's 130 Hz and its overtones. */
const VOICE_HZ = 5_000;

/** Each spoken line's words by its length in milliseconds, which no two lines share. */
const spoken = new Map();

/** A spoken line as a 16-bit mono WAV. */
function wav(milliseconds) {
  // Loud and soft by turns, because the library hears no speech in a steady level.
  const samples = Int16Array.from({ length: (milliseconds * RATE) / 1000 }, (_, i) => {
    const level = 0.2 + 0.1 * Math.sin((2 * Math.PI * 4 * i) / RATE);
    return Math.round(32_767 * level * Math.sin((2 * Math.PI * VOICE_HZ * i) / RATE));
  });
  const file = new WaveFile();
  file.fromScratch(1, RATE, "16", samples);
  return Buffer.from(file.toBuffer());
}

/** The length of a WAV in milliseconds. */
function lengthOf(bytes) {
  const { data, fmt } = new WaveFile(bytes);
  return Math.round((data.chunkSize / fmt.blockAlign / fmt.sampleRate) * 1000);
}

function speak(headers, { text, voice, instructions }) {
  let milliseconds = 600 + 25 * text.length;
  while (spoken.has(milliseconds)) milliseconds += 1;
  spoken.set(milliseconds, text);
  appendFileSync(
    process.env.STAND_IN_CALLS,
    `${JSON.stringify({ model: headers.get("ai-model-id"), voice, delivery: instructions, words: text })}\n`,
  );
  return { audio: wav(milliseconds).toString("base64"), warnings: [], providerMetadata: { gateway: { cost: "0.0001", generationId: "stand-in" } } };
}

const completion = { finishReason: { unified: "stop" }, usage: { inputTokens: { total: 10 }, outputTokens: { total: 10 } } };
let painted = false;

function hearBack({ prompt }) {
  const { content } = prompt[0];
  const [clip] = content.filter(({ type }) => type === "file");
  const heard = spoken.get(lengthOf(Buffer.from(clip.data.data, "base64")));
  const right = heard === undefined ? null : content.some(({ text }) => text?.includes(`<script>${JSON.stringify(heard)}</script>`));
  return {
    ...completion,
    content: [{ type: "text", text: JSON.stringify({ heard: heard ?? "", right, why: right ? "" : "another line" }) }],
    providerMetadata: { gateway: { cost: "0.0001", generationId: "stand-in" } },
  };
}

const piece = (name) => fileURLToPath(new URL(`../worlds/cave/picture/pieces/${name}.png`, import.meta.url));

/** The number under each thing's art in the sample key, which the factory orders by pixels. */
async function samplesOf(...names) {
  const art = await Promise.all(
    names.map(async (name) => ({
      name,
      pixels: await sharp(piece(name)).resize(96, 96, { fit: "contain", background: "transparent" }).ensureAlpha().raw().toBuffer(),
    })),
  );
  art.sort((a, b) => Buffer.compare(a.pixels, b.pixels));
  return Object.fromEntries(art.map(({ name }, i) => [name, i + 1]));
}

const localFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.protocol === "data:") return localFetch(input, init);
  if (url.origin !== GATEWAY_ORIGIN) throw new Error("Unexpected factory network call");
  const body = JSON.parse(await new Response(init.body).text());
  if (url.pathname.endsWith("/speech-model")) return Response.json(speak(new Headers(init.headers), body));
  if (url.pathname.endsWith("/image-model")) {
    painted = true;
    appendFileSync(process.env.STAND_IN_CALLS, JSON.stringify({ painting: body.prompt }) + "\n");
    const bytes = await sharp(piece("scene-hut"))
      .extract({ left: 0, top: 1024, width: 1024, height: 1024 })
      .withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/">trainedAlgorithmicMedia</x:xmpmeta>')
      .png()
      .toBuffer();
    return Response.json({
      images: [bytes.toString("base64")],
      warnings: [],
      providerMetadata: { gateway: { cost: "0.01", generationId: "stand-in" } },
    });
  }
  if (url.pathname.endsWith("/language-model") && JSON.stringify(body.prompt).includes("Read the picture.")) {
    // The reader sees the engine qualification board first and then the opening hut.
    const sample = await samplesOf("lantern", "sill");
    const pieces = painted ? [
      { kind: "place", words: "Drover's Hut" },
      { kind: "way", words: "north" },
      { kind: "thing", words: "lantern", lit: false, sample: sample.lantern },
      { kind: "thing", words: "sill", sample: sample.sill },
      { kind: "person", words: "Corrie Tarrow" },
    ] : [
      { kind: "place", words: "Long cave" },
      { kind: "way", words: "Bat hall" },
      { kind: "thing", words: "Coin", number: 2, sample: 0 },
      { kind: "thing", words: "Rope", sample: 0 },
      { kind: "thing", words: "Chest", sample: 0 },
      { kind: "thing", words: "Key", holder: "Chest", sample: 0 },
      // Two shapes painted under each other's names.
      { kind: "thing", words: "Circle", sample: 2 },
      { kind: "thing", words: "Square", sample: 1 },
    ];
    appendFileSync(process.env.STAND_IN_CALLS, '{"read":true}\n');
    return Response.json({
      ...completion,
      content: [{ type: "text", text: JSON.stringify({ light: painted ? "daylight" : "illuminated", pieces }) }],
      providerMetadata: { gateway: { cost: "0.0001", generationId: "stand-in" } },
    });
  }
  if (url.pathname.endsWith("/language-model")) return Response.json(hearBack(body));
  appendFileSync(process.env.STAND_IN_CALLS, `${JSON.stringify({ refused: url.pathname })}\n`);
  return new Response("{}", { status: 400 });
};
