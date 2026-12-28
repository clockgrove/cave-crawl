// Runs the engine's own media desk beside a local world, for the scripts that check the cave's pictures and
// sound. The desk is not in the clockgrove package, so this gets the engine at worlds/cave/CLOCKGROVE_COMMIT
// from GitHub into a scratch folder and installs it from its lockfile. CLOCKGROVE_ENGINE names an installed
// checkout of that commit to use instead.

import { execFile, spawn } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { log, packDir, secrets } from "./local-world.mjs";

const run = promisify(execFile);
const START_DEADLINE_MS = 60_000;
const production = JSON.parse(readFileSync(join(packDir, "deploy/environments/production.json"), "utf8"));

/** The engine's checkout with the desk's packages installed. */
export async function engineCheckout(scratch) {
  if (process.env.CLOCKGROVE_ENGINE) return resolve(process.env.CLOCKGROVE_ENGINE);
  const commit = readFileSync(join(packDir, "CLOCKGROVE_COMMIT"), "utf8").trim();
  const engine = join(scratch, "engine");
  log(`Getting the engine at ${commit}, for its media desk`);
  const response = await fetch(`https://codeload.github.com/clockgrove/clockgrove/tar.gz/${commit}`);
  if (!response.ok) throw new Error(`the engine's source answered ${response.status}`);
  const archive = join(scratch, "engine.tar.gz");
  writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
  mkdirSync(engine);
  await run("tar", ["-xzf", archive, "-C", engine, "--strip-components=1"]);
  await run(
    "corepack",
    ["pnpm", "install", "--frozen-lockfile", "--ignore-scripts", "--filter", "@clockgrove/media-desk..."],
    { cwd: engine, maxBuffer: 2 ** 26 },
  );
  return engine;
}

function keyPair() {
  const { privateKey } = generateKeyPairSync("ed25519");
  const { kty, crv, x, d } = privateKey.export({ format: "jwk" });
  return { open: { kty, crv, x }, own: { kty, crv, x, d } };
}

async function freePort() {
  const server = createServer();
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address();
  await new Promise((done) => server.close(done));
  return port;
}

/**
 * Starts the desk as the deploy does, with the production settings' parts and models, the pack's look file and
 * sounds, and the stand-in for its model gateway. `budgetMicrousd` replaces the budget. Resolves with the
 * environment that gives a local world this desk.
 */
export async function startDesk(engine, scratch, { budgetMicrousd } = {}) {
  const { mediaDesk } = production;
  const [world, desk, port] = [keyPair(), keyPair(), await freePort()];
  const name = createHash("sha256").update(String(port)).digest("hex").slice(0, 8);
  const calls = join(scratch, `calls-${name}.jsonl`);
  writeFileSync(calls, "");
  for (const { d } of [world.own, desk.own]) secrets.add(d);
  const child = spawn(
    process.execPath,
    ["--import", "./packages/simulator/cli/typescript-hooks.mjs", "apps/media-desk/src/main.ts"],
    {
      cwd: engine,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        NODE_OPTIONS: `--import=${fileURLToPath(new URL("stand-in-voice.mjs", import.meta.url))}`,
        STAND_IN_CALLS: calls,
        MEDIA_DESK_PARTS: mediaDesk.parts.join(","),
        MEDIA_DESK_PORT: String(port),
        MEDIA_DESK_WORLD: "cave",
        MEDIA_DESK_WORLD_PUBLIC_JWK: JSON.stringify(world.open),
        MEDIA_DESK_PRIVATE_JWK: JSON.stringify(desk.own),
        MEDIA_DESK_OWNER_TOKEN: randomBytes(24).toString("hex"),
        MEDIA_DESK_LOOK_DIR: join(packDir, "picture"),
        MEDIA_DESK_SOUND_SET: join(packDir, "sounds"),
        MEDIA_DESK_KEEP_URI: `memory:cave-${name}`,
        MEDIA_DESK_STORE_ACCESS_KEY_ID: "local",
        MEDIA_DESK_STORE_SECRET_ACCESS_KEY: "local",
        MEDIA_DESK_BUDGET_MICROUSD: String(budgetMicrousd ?? mediaDesk.budgetMicrousd),
        MEDIA_DESK_MAKING: JSON.stringify(mediaDesk.making),
        AI_GATEWAY_API_KEY: "stand-in",
      },
    },
  );
  const errors = [];
  createInterface({ input: child.stderr }).on("line", (line) => errors.push(line));
  const stop = () =>
    new Promise((done) => {
      if (child.exitCode !== null || child.signalCode !== null) return done();
      child.once("exit", done);
      child.kill("SIGKILL");
    });
  const started = new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error("the media desk did not start")), START_DEADLINE_MS);
    createInterface({ input: child.stdout }).on("line", (line) => {
      if (!line.includes("media-desk-started")) return;
      clearTimeout(timer);
      done();
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      fail(new Error(`the media desk stopped (${code}): ${errors.slice(-10).join("\n")}`));
    });
  });
  try {
    await started;
  } catch (error) {
    // The caller gets no desk to stop, and one left running would keep the script from ending.
    await stop();
    throw error;
  }
  return {
    env: deskEnv(port, desk, world),
    /** What the desk asked of its models, in order. */
    calls: () => readFileSync(calls, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)),
    stop,
  };
}

const deskEnv = (port, desk, world) => ({
  MEDIA_DESK: JSON.stringify({ url: `http://127.0.0.1:${port}`, publicKey: desk.open }),
  MEDIA_DESK_SIGNING_JWK: JSON.stringify(world.own),
});

/** The environment of a world whose desk is down: nothing answers at its address. */
export async function downDesk() {
  return deskEnv(await freePort(), keyPair(), keyPair());
}
