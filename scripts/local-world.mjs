// Starts and stops worlds/cave under the published `clockgrove world dev`, for the scripts that play it.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const packDir = join(repo, "worlds/cave");
const READY_DEADLINE_MS = 120_000;
const POSTGRES_BIN = "/usr/lib/postgresql/18/bin";

export const secrets = new Set();
export const redact = (text) => [...secrets].reduce((out, secret) => out.split(secret).join("<redacted>"), String(text));
export const log = (line = "") => console.log(redact(line));

export class AssertionFailed extends Error {}
export function check(condition, message) {
  if (!condition) throw new AssertionFailed(message);
}

function onPath(command, path) {
  return path.split(delimiter).some((dir) => dir && existsSync(join(dir, command)));
}

export function childEnv(stateHome) {
  const env = { ...process.env, CLOUDFLARE_CF_FETCH_ENABLED: "false", XDG_STATE_HOME: stateHome };
  if (!onPath("postgres", env.PATH ?? "") && existsSync(POSTGRES_BIN)) {
    env.PATH = `${POSTGRES_BIN}${delimiter}${env.PATH ?? ""}`;
  }
  return env;
}

// Starts the local world and resolves with its ready line; diagnostics stay in a tail buffer.
export function startWorld(env, options = []) {
  const child = spawn(
    join(repo, "node_modules/.bin/clockgrove"),
    ["world", "dev", "--pack", packDir, "--port", "0", ...options],
    { cwd: repo, env, stdio: ["ignore", "pipe", "pipe"] },
  );
  const stderrTail = [];
  createInterface({ input: child.stderr }).on("line", (line) => {
    stderrTail.push(line);
    if (stderrTail.length > 40) stderrTail.shift();
  });
  const exited = new Promise((done) => child.once("exit", (code, signal) => done({ code, signal })));
  const ready = new Promise((done, fail) => {
    const timer = setTimeout(
      () => fail(new Error(`no clockgrove.world.ready line within ${READY_DEADLINE_MS / 1000} s`)),
      READY_DEADLINE_MS,
    );
    createInterface({ input: child.stdout }).on("line", (line) => {
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        return;
      }
      if (parsed?.event !== "clockgrove.world.ready") return;
      clearTimeout(timer);
      done(parsed);
    });
    exited.then(({ code, signal }) => {
      clearTimeout(timer);
      fail(new Error(`world dev exited before ready (code ${code}, signal ${signal})`));
    });
  });
  return { child, ready, exited, stderrTail };
}

export async function stopWorld({ child, exited }) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill("SIGTERM");
  const timer = setTimeout(() => child.kill("SIGKILL"), 20_000);
  await exited;
  clearTimeout(timer);
}
