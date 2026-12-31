import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

function run(script, mode) {
  const dir = mkdtempSync(join(tmpdir(), "play-test-"));
  const trace = join(dir, "trace");
  try {
    const result = spawnSync(process.execPath, ["--import", "./scripts/play-probe.mjs", `scripts/play-${script}.mjs`], {
      env: { ...process.env, TMPDIR: dir, PLAY_TEST_TRACE: trace, PLAY_TEST_MODE: mode },
      encoding: "utf8",
    });
    if (result.error) throw result.error;
    const events = readFileSync(trace, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    const worlds = events.filter((event) => event[0] === "ready");
    assert.equal(worlds.length, script === "drover" && mode === "pass" ? 2 : 1, result.stderr);
    const running = execFileSync("ps", ["-eo", "pid=,stat="], { encoding: "utf8" })
      .trim().split("\n").map((row) => row.trim().split(/\s+/));
    for (const [, ...children] of worlds) {
      assert.ok(children.some(([, name]) => name === "postgres"), "observed the real database");
      for (const [pid, name] of children) {
        assert.ok(!running.some(([id, state]) => Number(id) === pid && !state.startsWith("Z")), `${name} still running`);
      }
    }
    assert.deepEqual(readdirSync(dir).filter((name) => name.startsWith(`play-${script}-`)), []);
    return { ...result, events };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

for (const script of ["local", "drover"]) {
  for (const mode of ["timeout", "escalation-timeout"]) {
    test(`${script}-${mode}`, () => {
      const { stdout, stderr, status, events } = run(script, mode);
      assert.equal(status, 1);
      assert.equal(stderr, "FAILED: the run exceeded 300 s\n");
      assert.doesNotMatch(stdout, /PASS:/);
      const forced = mode === "escalation-timeout";
      assert.deepEqual(events.map((event) => Array.isArray(event) ? event[0] : event), [
        300_000, "ready", "SIGTERM", ...(forced ? ["SIGKILL"] : []), "exit", "close", "remove",
      ]);
      if (forced) {
        assert.ok(events[3][1] - events[2][1] >= 20_000);
        assert.deepEqual(events[4], ["exit", "SIGKILL"]);
      }
    });
  }

  test(`${script} ordinary pass`, () => {
    const { stdout, stderr, status } = run(script, "pass");
    assert.equal(status, 0, stderr);
    assert.equal(stderr, "");
    const ending = script === "local"
      ? "the saved win for 3 of 3 in an AI app and by text message, two players, the candle, a body that never dies and the refusals"
      : "the drover's written answers, what they are told before and after, and what they remember on returning";
    assert.ok(stdout.endsWith(`\nPASS: ${ending}\n`));
  });

  test(`${script} ordinary assertion`, () => {
    const { stdout, stderr, status } = run(script, "assertion");
    assert.equal(status, 1);
    assert.doesNotMatch(stdout, /PASS:/);
    if (script === "local") {
      assert.equal(stderr, "FAILED: the saved win has 0 commands, expected 12\n".repeat(2));
    } else {
      assert.match(stderr, /^FAILED: AssertionError \[ERR_ASSERTION\]: the game does not say to talk to the drover\n/);
    }
  });
}

test("drover ordinary refusal prints the world tail before the failure", () => {
  const { stdout, stderr, status } = run("drover", "refusal");
  assert.equal(status, 1);
  assert.doesNotMatch(stdout, /PASS:/);
  assert.match(stderr, /^([^\n]+\n){40}FAILED: Error: Models off: carry pickup cave\.unknown was refused /);
});

test("local ordinary scene error prints the world tail after the failure", () => {
  const { stdout, stderr, status } = run("local", "scene-error");
  assert.equal(status, 1);
  assert.doesNotMatch(stdout, /PASS:/);
  assert.match(stderr, /FAILED: TypeError: Cannot read properties of undefined \(reading 'length'\)/);
  assert.match(stderr, /\n    at [^\n]+\n([^\n]+\n){40}$/);
});
