// Preloaded into the media desk (NODE_OPTIONS=--import) by local-desk.mjs. It answers the model gateway's
// calls itself, so nothing leaves the machine and nothing is spent. A line is "spoken" as a high tone, so the
// real mixer's low hum can be measured beside it, and the line check gets back the words that clip was made
// from. Each call is recorded in STAND_IN_CALLS. Any other request to the gateway is refused.

import { appendFileSync } from "node:fs";

const GATEWAY_ORIGIN = "https://ai-gateway.vercel.sh";
const RATE = 24_000;
/** The tone each line is spoken as, in Hz: far above the hum's 130 Hz and its overtones. */
const VOICE_HZ = 5_000;
const realFetch = globalThis.fetch;
/** Each spoken line's words by its length in milliseconds, which no two lines share. */
const spoken = new Map();

function wav(milliseconds) {
  const samples = (milliseconds * RATE) / 1000;
  const file = Buffer.alloc(44 + samples * 2);
  file.write("RIFF", 0);
  file.writeUInt32LE(36 + samples * 2, 4);
  file.write("WAVEfmt ", 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(1, 22);
  file.writeUInt32LE(RATE, 24);
  file.writeUInt32LE(RATE * 2, 28);
  file.writeUInt16LE(2, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36);
  file.writeUInt32LE(samples * 2, 40);
  // Loud and soft by turns, because the library hears no speech in a steady level.
  for (let i = 0; i < samples; i += 1) {
    const level = 0.2 + 0.1 * Math.sin((2 * Math.PI * 4 * i) / RATE);
    file.writeInt16LE(Math.round(32_767 * level * Math.sin((2 * Math.PI * VOICE_HZ * i) / RATE)), 44 + i * 2);
  }
  return file;
}

/** The length in milliseconds of a 16-bit mono WAV. */
const lengthOf = (bytes) => Math.round((bytes.readUInt32LE(bytes.indexOf("data") + 4) / 2 / bytes.readUInt32LE(24)) * 1000);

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

function hearBack({ prompt }) {
  const [clip] = prompt[0].content.filter(({ type }) => type === "file");
  const transcript = spoken.get(lengthOf(Buffer.from(clip.data.data, "base64")));
  return {
    content: [{ type: "text", text: JSON.stringify({ clear: transcript !== undefined, transcript: transcript ?? "" }) }],
    providerMetadata: { gateway: { cost: "0.0001", generationId: "stand-in" } },
  };
}

globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin !== GATEWAY_ORIGIN) return realFetch(input, init);
  const body = JSON.parse(await new Response(init.body).text());
  if (url.pathname.endsWith("/speech-model")) return Response.json(speak(new Headers(init.headers), body));
  if (url.pathname.endsWith("/language-model")) return Response.json(hearBack(body));
  appendFileSync(process.env.STAND_IN_CALLS, `${JSON.stringify({ refused: url.pathname, body })}\n`);
  return new Response("{}", { status: 400 });
};
