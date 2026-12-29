// Preload only in the play CLI. Observe real children and shorten the deadline once play starts.
import childProcess from "node:child_process";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Player, take } from "./play-tools.mjs";

const mode = process.env.PLAY_TEST_MODE;
const record = (event) => fs.appendFileSync(process.env.PLAY_TEST_TRACE, JSON.stringify(event) + "\n");
const { spawn, execFileSync } = childProcess;
const { rmSync, readFileSync } = fs;
const { setTimeout } = globalThis;
let expire;

globalThis.setTimeout = (fn, ms, ...args) => {
  if (ms === 300_000 && mode.endsWith("timeout")) {
    record(ms);
    expire = fn;
    return setTimeout(fn, 60_000); // Also bound startup if readiness fails.
  }
  return setTimeout(fn, ms, ...args);
};

childProcess.spawn = (...args) => {
  const child = spawn(...args);
  const kill = child.kill.bind(child);
  child.kill = (signal) => {
    record([signal, Date.now()]);
    return kill(signal);
  };
  child.once("exit", (_, signal) => record(["exit", signal]));
  child.once("close", () => record("close"));
  createInterface({ input: child.stdout }).on("line", (line) => {
    if (!line.includes("clockgrove.world.ready")) return;
    const processes = execFileSync("ps", ["-eo", "pid=,ppid=,comm="], { encoding: "utf8" })
      .trim().split("\n").map((row) => row.trim().split(/\s+/));
    const descendants = (pid) => processes.filter(([, parent]) => parent === pid)
      .flatMap(([id, , name]) => [[Number(id), name], ...descendants(id)]);
    // pg_ctl detaches PostgreSQL from the launcher's process tree.
    const databases = fs.globSync("**/postmaster.pid", { cwd: args[2].env.XDG_STATE_HOME }).flatMap((file) => {
      const pid = readFileSync(join(args[2].env.XDG_STATE_HOME, file), "utf8").split("\n")[0];
      return [...processes.filter(([id]) => id === pid).map(([id, , name]) => [Number(id), name]), ...descendants(pid)];
    });
    record(["ready", [child.pid, "launcher"], ...descendants(String(child.pid)), ...databases]);
    if (mode === "escalation-timeout") process.kill(child.pid, "SIGSTOP");
    if (expire) setTimeout(expire, 50);
  });
  return child;
};

fs.rmSync = (path, options) => {
  if (String(path).includes("play-")) record("remove");
  return rmSync(path, options);
};

// Send a real refused action through the drover's first player.
if (mode === "refusal") {
  const accept = Player.prototype.accept;
  Player.prototype.accept = function () {
    return accept.call(this, take("cave.unknown"));
  };
}

// Change only the client's expectations. The world still serves the unchanged pack.
fs.readFileSync = (path, ...args) => {
  const data = readFileSync(path, ...args);
  if (mode === "scene-error" && String(path).endsWith("/twelve-commands.json")) return '{}';
  if (mode === "assertion" && String(path).endsWith("/twelve-commands.json")) return '{"steps":[]}';
  if (mode === "assertion" && process.argv[1].endsWith("play-drover.mjs") && String(path).endsWith("/visitors.json")) {
    const policy = JSON.parse(data);
    policy.entities.find(({ id }) => id === "cave.drover").name = "Missing drover";
    return JSON.stringify(policy);
  }
  return data;
};
syncBuiltinESMExports();
