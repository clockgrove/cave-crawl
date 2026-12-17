# The cave crawl

The cave crawl is an original text adventure world for [Clockgrove](https://github.com/clockgrove/clockgrove), the engine for persistent, living worlds. You play it in words: type "go down" and the lantern light shrinks to a circle on wet stone. Somewhere ahead water drips, and somewhere below, something hums. People and AI agents play it alike, over MCP through [clockgrove/text](https://github.com/clockgrove/text), the text MCP server.

It's a classic cave crawl, with dark passages, a lantern that runs out, fair puzzles, treasures to carry home and an inhabitant with errands of his own. What the old games faked, Clockgrove makes real: the world keeps the truth in its journal, so the lantern really runs down and "why?" always has a true answer.

The design is the [cave crawl PRD](https://claude.ai/artifact/JXL9MJWv2CdSfe5ZUxm3G5). It plans the cave in layers, each a whole game that builds only on the layers inside it.

## The humming stone

The first world is **the humming stone**, Layer 0 of the PRD: go into the dark on purpose, find a stone by sound and touch, bring it home and win, in a few minutes. Later layers grow the cave around it. The engine work it needs is tracked in Clockgrove ([clockgrove/clockgrove#1499](https://github.com/clockgrove/clockgrove/issues/1499)).

## What's here

This repository holds everything specific to the cave crawl:
- `worlds/cave`: the world pack (manifest, resources, scenarios and goldens), once its first Objective writes it.

The world is pure data: a world pack the engine loads. Engine, runtime, protocol and tool code lives in Clockgrove, never here. Its places, characters, puzzles and lines are original, never copied from a classic adventure.

## Status

Pre-1.0, and new: the repository has its scaffolding, CI and Pendulum, but no world pack yet. Until `worlds/cave/manifest.json` exists, the pack check skips and says so, and CI passes on the rest (Git LFS, REUSE, the pinned engine's install).

## Checking the pack against Clockgrove

The cave crawl uses Clockgrove from a source checkout at one pinned commit, with no npm packages. The commit is in [`CLOCKGROVE_COMMIT`](CLOCKGROVE_COMMIT), and nowhere else. CI's required `ci` check, Pendulum's validation and a local run all use [`scripts/clockgrove.sh`](scripts/clockgrove.sh), which runs Clockgrove's [external world-pack check](https://github.com/clockgrove/clockgrove/blob/main/packages/simulator/docs/conformance.md#external-worlds-from-a-pinned-checkout) on `worlds/cave`.

Run it locally with the Node.js version the pinned commit names in its `package.json` `engines` (also in [`mise.toml`](mise.toml)) and Corepack:

```sh
bash scripts/clockgrove.sh check
```

While `worlds/cave` is absent or empty, `check` prints `SKIPPED, no world pack yet` and exits 0 without fetching anything. A `worlds/cave` that holds files but no `manifest.json` is a broken pack, and the check runs and fails.

The first real run clones the pinned commit into `.clockgrove/` in this repository, which Git ignores (set `CLOCKGROVE_DIR` to use another directory), and installs its locked dependencies with lifecycle scripts off. Later runs reuse that checkout. It sits in the repository, not your home directory, so it also works in sandboxes that may write only the clone, like Pendulum's local mode. pnpm is the version Clockgrove pins in `packageManager`, through Corepack; where Corepack can't fetch it, the script uses the pnpm on your `PATH` and says so. A golden mismatch writes `<scenario>.actual.json` beside the golden for review; Git ignores it.

To move the pin:

1. Put the new full Clockgrove commit in `CLOCKGROVE_COMMIT`.
2. If that commit pins a different Node.js, update `node-version` in `.github/workflows/ci.yml`, `PENDULUM_NODE_VERSION` in `.github/workflows/pendulum.yml` and `mise.toml` to match. The script stops with a message when they differ.
3. Run `bash scripts/clockgrove.sh check`. If a golden differs, review its `.actual.json` and replace the golden only when the new behaviour is intended.
4. Open a PR; its `ci` check proves the pack against the new commit. Only a maintainer's PR moves the pin: `CLOCKGROVE_COMMIT` is a Pendulum protected path, so a Pendulum worker can't change it.

## License

The cave crawl is licensed under the [MIT License](LICENSE) ([REUSE.toml](REUSE.toml)). See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).
