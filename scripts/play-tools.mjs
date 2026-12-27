// Plays a local world through the guest play tools of its own /mcp, as a chat app or a texting program does.

import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { check, log, secrets } from "./local-world.mjs";

const RETRIES = 6;

const describe = ({ kind, ...rest }) => [kind, ...Object.values(rest)].join(" ");

// `program` is the token of a program that plays for guests: it names its own player instead of keeping their token.
async function connect(mcpUrl, program) {
  const client = new Client({ name: "cave-crawl-play-scripts", version: "1.0.0" });
  const headers = program ? { "clockgrove-program": program } : {};
  await client.connect(new StreamableHTTPClientTransport(new URL(mcpUrl), { requestInit: { headers } }));
  return client;
}

async function callTool(client, name, args) {
  const result = await client.callTool({ name, arguments: args });
  const answer = JSON.parse(result.content[0].text);
  if (answer.token) secrets.add(answer.token);
  check(!result.isError, `${name}: ${answer.error} ${answer.reason ?? ""}`);
  return answer;
}

// One player in one private world. Scenes run side by side, so each player's lines are kept and printed together.
export class Player {
  lines = [];

  constructor(ready, label, program) {
    this.label = label;
    this.connect = () => (this.client ??= connect(ready.mcpUrl, program));
  }

  static async start(ready, label, { program, guest } = {}) {
    const player = new Player(ready, label, program);
    return player.enter("play_start", { entry: "invited", ...(guest && { guest }) });
  }

  static async join(ready, label, invitation) {
    return new Player(ready, label).enter("play_join", { invitation });
  }

  async enter(tool, args) {
    const answer = await callTool(await this.connect(), tool, args);
    check(answer.token && answer.look, `${this.label}: ${tool} gave no token or look`);
    Object.assign(this, { token: answer.token, start: answer, look: answer.look });
    return this;
  }

  async call(tool, args = {}) {
    return callTool(await this.connect(), tool, { token: this.token, ...args });
  }

  async act(action) {
    let answer = await this.call("play_act", { action });
    // A slow machine may answer later: the retry asks again and never does the act twice.
    for (let tries = 0; answer.outcome.status === "pending" && answer.outcome.retry && tries < RETRIES; tries += 1) {
      answer = await this.call("play_act", { retry: answer.outcome.retry });
    }
    if (answer.look) this.look = answer.look;
    const { status, code, reason } = answer.outcome;
    this.lines.push(
      `  ${describe(action).padEnd(44)} ${[status, code, reason].filter(Boolean).join(" ")} | ${this.look.place.name}` +
        (answer.perceived?.length ? ` | ${answer.perceived.join(" ")}` : ""),
    );
    return answer;
  }

  async accept(action) {
    const answer = await this.act(action);
    const { status, code, reason } = answer.outcome;
    check(status === "committed", `${this.label}: ${describe(action)} was ${status} (${code}: ${reason})`);
    return answer;
  }

  async refuse(action, code, where) {
    const { outcome } = await this.act(action);
    check(outcome.status === "refused", `${this.label}: ${describe(action)} ${where} was ${outcome.status}, expected ${code}`);
    check(outcome.code === code, `${this.label}: ${describe(action)} ${where} gave ${outcome.code}, expected ${code}`);
    check(outcome.reason?.trim(), `${this.label}: ${code} refusal has no reason`);
    return outcome;
  }

  // The one game of this world, and this player's place in it.
  async game() {
    const { playing, ended } = await this.call("play_games");
    const [game, ...others] = [...playing, ...ended];
    check(game && !others.length, `${this.label}: expected one game, got ${playing.length + ended.length}`);
    return { ...game, me: game.players.find(({ you }) => you) };
  }

  print() {
    log(`\n== ${this.label}`);
    for (const line of this.lines) log(line);
  }
}

export const go = (exit) => ({ kind: "go", exit });
export const take = (thingId) => ({ kind: "carry", act: "pickup", thingId });
export const drop = (thingId) => ({ kind: "carry", act: "drop", thingId });

// A saved win keeps the recorded verbs. Only the play tools' names for them differ, as in the engine's own replay.
export function played({ kind, ...rest }) {
  if (kind === "move") return go(rest.exit);
  if (kind === "pickup") return take(rest.objectId);
  return { kind, ...rest };
}
