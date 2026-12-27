// Preloaded into `clockgrove world dev` (NODE_OPTIONS=--import) by play-drover.mjs. It answers the model
// gateway's calls itself, so nothing leaves the machine, and records each prompt the engine sent. It
// refuses every call, so the world says the drover's own written lines.

import { appendFileSync } from "node:fs";

const GATEWAY_ORIGIN = "https://ai-gateway.vercel.sh";
const realFetch = globalThis.fetch;

const text = (content) => (typeof content === "string" ? content : content.map((part) => part.text ?? "").join(""));

globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (new URL(url).origin !== GATEWAY_ORIGIN) return realFetch(input, init);
  const { prompt, responseFormat } = JSON.parse(await new Response(init.body).text());
  // Of the engine's calls, only the one that writes the drover's answer has a reply to fill in.
  if (prompt && responseFormat?.schema?.properties?.reply) {
    const of = (role) => prompt.filter((message) => message.role === role).map(({ content }) => text(content)).join("\n");
    appendFileSync(process.env.STAND_IN_PROMPTS, `${JSON.stringify({ system: of("system"), user: of("user") })}\n`);
  }
  return new Response("{}", { status: 400 });
};
