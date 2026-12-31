// Starts and stops worlds/cave under the published `clockgrove world dev`, for the scripts that play it.

import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const packDir = join(repo, "worlds/cave");
const RUN_DEADLINE_MS = 300_000;
const READY_DEADLINE_MS = 120_000;
const POSTGRES_BIN = "/usr/lib/postgresql/18/bin";

export const secrets = new Set();
export const redact = (text) => [...secrets].reduce((out, secret) => out.split(secret).join("<redacted>"), String(text));
export const log = (line = "") => console.log(redact(line));

export class AssertionFailed extends Error {}
export function check(condition, message) {
  if (!condition) throw new AssertionFailed(message);
}

// A system PostgreSQL 18 goes first on PATH: another copy there may be incomplete.
// A playtest world lets many scripted players ask at once.
export function childEnv(stateHome) {
  const env = { ...process.env, CLOUDFLARE_CF_FETCH_ENABLED: "false", CLOCKGROVE_PLAYTEST: "1", XDG_STATE_HOME: stateHome };
  if (existsSync(POSTGRES_BIN)) env.PATH = `${POSTGRES_BIN}${delimiter}${env.PATH ?? ""}`;
  return env;
}

// Starts the local world and resolves with its ready line; diagnostics stay in a tail buffer.
export function startWorld(env, options = [], cwd = repo) {
  const child = spawn(
    join(repo, "node_modules/.bin/clockgrove"),
    ["world", "dev", "--pack", packDir, "--port", "0", ...options],
    { cwd, env, stdio: ["ignore", "pipe", "pipe"] },
  );
  const stderrTail = [];
  createInterface({ input: child.stderr }).on("line", (line) => {
    stderrTail.push(line);
    if (stderrTail.length > 40) stderrTail.shift();
  });
  // The detached world worker inherits stderr and shuts down on IPC disconnect.
  // Even if we kill the launcher, wait for the worker to finish with PostgreSQL.
  const closed = new Promise((done) => child.once("close", done));
  const exited = new Promise((done) => child.once("exit", (code, signal) => done({ code, signal })));
  const ready = new Promise((done, fail) => {
    child.once("error", (error) => {
      clearTimeout(timer);
      fail(error);
    });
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
  return { child, ready, exited, closed, stderrTail };
}

export async function stopWorld({ child, exited, closed }) {
  if (child.pid && child.exitCode === null && child.signalCode === null) {
    child.kill("SIGTERM");
    const timer = setTimeout(() => child.kill("SIGKILL"), 20_000);
    await exited;
    clearTimeout(timer);
  }
  await closed;
}

export class RunTimeout extends Error {}

export async function runWorld(prefix, play, { env = () => ({}), options = [], onComplete, onError }) {
  const stateHome = mkdtempSync(join(tmpdir(), prefix));
  let world;
  let watchdog;
  try {
    world = startWorld({ ...childEnv(stateHome), ...env(stateHome) }, options);
    const deadline = new Promise((_, reject) => {
      watchdog = setTimeout(() => reject(new RunTimeout(`the run exceeded ${RUN_DEADLINE_MS / 1000} s`)), RUN_DEADLINE_MS);
    });
    const ready = await Promise.race([world.ready, deadline]);
    for (const role of [ready.owner, ready.player]) if (role?.credential) secrets.add(role.credential);
    const result = await Promise.race([play(ready, stateHome), deadline]);
    // Report completed scenes only if play won the race.
    onComplete?.(result);
  } catch (error) {
    const tail = error instanceof RunTimeout ? undefined : world?.stderrTail;
    onError(error, tail && redact(tail.join("\n")));
  } finally {
    clearTimeout(watchdog);
    if (world) await stopWorld(world);
    rmSync(stateHome, { recursive: true, force: true });
  }
}
