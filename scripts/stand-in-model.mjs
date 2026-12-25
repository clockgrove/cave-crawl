// Preloaded into `clockgrove world dev` (NODE_OPTIONS=--import) by play-drover.mjs. It answers the model
// gateway's calls itself, so nothing leaves the machine, and records each prompt the engine sent.

import { appendFileSync } from "node:fs";

const GATEWAY_ORIGIN = "https://ai-gateway.vercel.sh";
const realFetch = globalThis.fetch;
let answers = 0;

const text = (content) => (typeof content === "string" ? content : content.map((part) => part.text ?? "").join(""));

globalThis.fetch = async (input, init) => {
  const url = String(input instanceof Request ? input.url : input);
  if (new URL(url).origin !== GATEWAY_ORIGIN) return realFetch(input, init);
  const { prompt } = JSON.parse(new TextDecoder().decode(init.body));
  const of = (role) => prompt.filter((message) => message.role === role).map(({ content }) => text(content)).join("\n");
  answers += 1;
  const answer = `Stand-in answer ${answers}.`;
  appendFileSync(process.env.STAND_IN_PROMPTS, `${JSON.stringify({ system: of("system"), user: of("user"), answer })}\n`);
  const parts = [
    { type: "stream-start", warnings: [] },
    { type: "text-start", id: "0" },
    { type: "text-delta", id: "0", delta: answer },
    { type: "text-end", id: "0" },
    {
      type: "finish",
      finishReason: { unified: "stop", raw: "stop" },
      usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } },
    },
  ];
  return new Response(parts.map((part) => `data: ${JSON.stringify(part)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });
};
