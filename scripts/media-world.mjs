// The CLI starts a fresh process with an isolated environment for each job.
// Give it a temporary project whose factory entry loads the provider fixture first.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { childEnv, startWorld } from "./local-world.mjs";
import { media } from "./media-settings.mjs";

export function mediaWorld(dir, mode) {
  const env = { ...childEnv(dir), WORLD_MEDIA: "", PLAYER_MEDIA: "", VERCEL_AI_GATEWAY_API_KEY: "" };
  if (mode === "off") return startWorld(env);
  const factory = join(dir, "node_modules/@clockgrove/media-factory");
  mkdirSync(factory, { recursive: true });
  const published = new URL("../node_modules/@clockgrove/media-factory/", import.meta.url);
  copyFileSync(fileURLToPath(new URL("package.json", published)), join(factory, "package.json"));
  const calls = join(dir, "calls.jsonl");
  writeFileSync(calls, "");
  writeFileSync(join(factory, "clockgrove-media.mjs"), `
    process.env.STAND_IN_CALLS = ${JSON.stringify(calls)};
    if (${mode === "down"} && !process.argv.includes("validate-assets")) throw new Error("Factory unavailable");
    if (process.env.AI_GATEWAY_API_KEY) await import("${new URL("./stand-in-voice.mjs", import.meta.url)}");
    await import("${new URL("clockgrove-media.mjs", published)}");
  `);
  const style = join(dir, "style.json");
  writeFileSync(style, JSON.stringify(mode === "spent" ? { ...media, paid: { ...media.paid, allowanceMicrousd: 1 } } : media));
  env.VERCEL_AI_GATEWAY_API_KEY = "stand-in";
  env.NODE_OPTIONS = `--import ${new URL("./stand-in-model.mjs", import.meta.url)}`;
  env.STAND_IN_PROMPTS = join(dir, "prompts");
  const world = startWorld(env, ["--media-file", style, "--spend-cap", mode === "spent" ? "0.01" : "20"], dir);
  return { ...world, calls: () => readFileSync(calls, "utf8").split("\n").filter(Boolean).map(JSON.parse) };
}
