<img src="assets/icon.png" width="120" height="120" alt="A small mole with a leaf for a hat, holding up a lantern">

# The cave crawl

[![CI](https://github.com/clockgrove/cave-crawl/actions/workflows/ci.yml/badge.svg)](https://github.com/clockgrove/cave-crawl/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

![Cave Crawl: a lit lantern on wet rocks in a narrow cave, in a black, blue and orange block print](assets/title.png)

**Some things only hum in the dark.** You have a lantern, a cave and an old drover by the fire.

## Play it

1. [Add the cave to Claude](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Clockgrove%20Cave&connectorUrl=https%3A%2F%2Fcave.clockgrove.dev%2Fmcp). The link fills in the name and the address, `https://cave.clockgrove.dev/mcp`. The cave needs no sign-in.
2. Open a chat and say "start a game in the cave".
3. Say "show me pictures and play the sound" to see and hear it.

You get a cave of your own, and can ask for an invitation to bring one friend in. A game takes a few minutes.

## The world

The cave crawl is an original text adventure world for [Clockgrove](https://github.com/clockgrove/clockgrove), the engine for persistent, living worlds. You play it in words: tell Claude "go down" and the lantern light shrinks to a circle on wet stone. Somewhere ahead water drips, and somewhere below, something hums. People and AI agents play it alike, over the world's own MCP server.

It's a classic cave crawl, with dark passages, a lantern that runs out, fair puzzles, treasures to carry home and an inhabitant with errands of their own. What the old games faked, Clockgrove makes real: the world keeps the truth in its journal, so the lantern really runs down and "why?" always has a true answer.

The cave is planned in layers, each a whole game that builds only on the layers inside it: [the humming stone](https://github.com/clockgrove/cave-crawl/issues/3) (Layer 0), [the lantern cave](https://github.com/clockgrove/clockgrove/issues/1509) (Layer 1) and [the whole cave](https://github.com/clockgrove/clockgrove/issues/1474) (Layer 2). Later layers add [the narrator's voice](https://github.com/clockgrove/clockgrove/issues/1511), [live decisions](https://github.com/clockgrove/clockgrove/issues/1512) and [a shared world](https://github.com/clockgrove/clockgrove/issues/1513).

## The humming stone

The first world is **the humming stone**, Layer 0 of the cave: go into the dark on purpose, find a stone by sound and touch, bring it home and win, in a few minutes. Later layers grow the cave around it. The engine work it needed is in Clockgrove ([#1497](https://github.com/clockgrove/clockgrove/issues/1497), [#1498](https://github.com/clockgrove/clockgrove/issues/1498) and [#1500](https://github.com/clockgrove/clockgrove/issues/1500)).

## How it plays

Any AI app that speaks MCP can play through the world's tools: `play_start` begins, `play_look` and `play_act` play, and `play_games` tells the score.

With pictures and sound on, each turn brings a block print of what you can see and a short radio play of what you hear: the hum from the north, then from below, stopping dead when you light the lantern. The sounds, the voice and the radio plays are AI-made. The words never wait for either, and the cave plays the same without them.

A texting program plays the same cave through the same tools, with the same words and the same way to win. It names each player with `guest`, so it keeps no player's token ([programs](https://github.com/clockgrove/clockgrove/blob/main/docs/protocols/mcp/guest-play.md#programs)). The world must trust that program's token: `authentication.trustedIssuers` in [`production.json`](worlds/cave/deploy/environments/production.json) lists who issues them, and is empty today.

## What's here

This repository holds everything specific to the cave crawl:
- [`worlds/cave`](worlds/cave): the humming stone world pack (manifest, resources, scenarios and goldens). Its [README](worlds/cave/README.md) has the map, the points and a walkthrough.
- `scripts/play-local.mjs`: a scripted client that starts the world locally and plays it to a win, as an AI app and as a texting program.
- `scripts/play-drover.mjs`: a scripted client that talks to the drover and checks what they know.
- `scripts/check-media.mjs` plays the local world through `/mcp` with its own media factory. The provider stand-ins in `scripts/stand-in-voice.mjs` need no key and spend nothing.

The world is pure data: a world pack the engine loads. Engine, runtime, protocol and tool code lives in Clockgrove, never here. Its places, characters, puzzles and lines are original, never copied from a classic adventure.

## Status

Pre-1.0. The humming stone pack exists in `worlds/cave`, and `pnpm check` checks it: the pack check, then its saved wins, played again in a running world. CI also checks Git LFS, REUSE and installing the locked packages.

### Play it locally

You need PostgreSQL 18 with pgvector. `node scripts/play-local.mjs` plays the walkthrough and checks the win. To play by hand, run `pnpm exec clockgrove world dev --pack worlds/cave --port 0` and add the `mcpUrl` of its `clockgrove.world.ready` line to an AI app on the same machine. That line also holds credentials, which you keep private.

## Checking the pack against Clockgrove

The cave crawl uses Clockgrove like any third party: from its published npm packages. [`package.json`](package.json) names `clockgrove` and its required peer `wrangler` at exact versions, and [`pnpm-lock.yaml`](pnpm-lock.yaml) locks them. CI's required `ci` check, Pendulum's validation and a local run all use the same command.

From a fresh clone you need Node.js 26.15.0 or later ([`mise.toml`](mise.toml) pins it), pnpm, the version in `packageManager`, and PostgreSQL 18 with pgvector ([`scripts/setup-postgres.sh`](scripts/setup-postgres.sh)):

```sh
pnpm install
pnpm check
```

CI installs with `pnpm install --frozen-lockfile`, so the lockfile must match `package.json`.

With no `pnpm` on your `PATH`, run the same commands through Corepack, which Node.js 26 does not include (`npm install -g corepack`): `corepack pnpm install`, then `corepack pnpm check`. Pendulum's install and validation do this.

`pnpm check` runs [`scripts/check-pack.sh`](scripts/check-pack.sh). While `worlds/cave` is absent or empty, it prints `clockgrove: SKIPPED, no world pack yet` and exits 0. A `worlds/cave` that holds files but no `manifest.json` is a broken pack, and the check runs and fails. Otherwise it runs `clockgrove pack check --pack worlds/cave`. The cave is a living pack (`livingOnly` in its [visitor policy](worlds/cave/resources/policies/visitors.json)), so the check then runs `clockgrove world playtest replay --pack worlds/cave`, which plays the wins saved in `worlds/cave/playtest-goldens` again in a running world. It fails if no win is saved. A pack that is not living gets `clockgrove pack winnability` instead.

A golden mismatch writes `<scenario>.actual.json` beside the golden for review; Git ignores it.

To move Clockgrove:

- Dependabot opens one grouped PR for each Clockgrove release.
- Or by hand: edit the exact versions in `package.json` (`clockgrove` and its `wrangler` peer together), run `pnpm install`, then `pnpm check`. If a golden differs, review its `.actual.json` and replace the golden only when the new behaviour is intended. Open a PR; its `ci` check proves the pack against the new release.

Only a maintainer's PR (or Dependabot's) moves Clockgrove or changes the check: `package.json`, `pnpm-lock.yaml` and `scripts/check-pack.sh` are Pendulum protected paths, so a Pendulum worker can't change them.

## License

The cave crawl is licensed under the [MIT License](LICENSE) ([REUSE.toml](REUSE.toml)). See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).
