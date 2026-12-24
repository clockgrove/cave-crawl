# Cave crawl agent rules

The cave crawl is a public repository: an original text adventure world built on the Clockgrove engine, played in words. Its first world is the humming stone. These rules apply to every contributor, human or agent.

## Public repository

- Never commit secrets, credentials, tokens, personal data or anything private. Model keys come from the environment.
- If a task seems to need something private, stop and ask in the issue.

## Issues

- File every issue with Pendulum's `pendulum-file` skill (`pendulum file-issue`): it sets the native issue type (`Feature`, `Task` or `Bug`) and exactly one of `P0`, `P1`, `P2`, refuses an issue without both and verifies both once filed ([CONTRIBUTING.md](CONTRIBUTING.md)).

## Design

- **The cave is planned in layers:** [the humming stone](https://github.com/clockgrove/cave-crawl/issues/3) (Layer 0), [the lantern cave](https://github.com/clockgrove/clockgrove/issues/1509) (Layer 1) and [the whole cave](https://github.com/clockgrove/clockgrove/issues/1474) (Layer 2). Later layers add [the narrator's voice](https://github.com/clockgrove/clockgrove/issues/1511), [live decisions](https://github.com/clockgrove/clockgrove/issues/1512) and [a shared world](https://github.com/clockgrove/clockgrove/issues/1513). Read the layer you are working on, and the layers inside it, before changing the world.
- **A layer builds only on the layers inside it.** Never break an inner layer to grow an outer one: with models off the world still plays, and the humming stone stays winnable.

## Scope

- **The world is pure data.** Everything here is a world pack in `worlds/cave` (manifest, resources, scenarios, goldens) that the engine loads. Engine, runtime, protocol, contract, tool and MCP server code belongs in [clockgrove/clockgrove](https://github.com/clockgrove/clockgrove). If the world needs something the engine can't do, open an issue there; never work around it with code here.
- **Original content only.** Every place, character, object, puzzle and line is written for this world. Never copy or closely paraphrase a classic adventure (Colossal Cave, Zork, the Infocom games or any other): no matching maps, puzzles, names or prose. The genre's conventions (darkness, a lantern, treasures, a score) are fair to use; their specific expressions are not.
- **The pack passes the engine's check.** `pnpm check` is the gate, here, in CI and in Pendulum's validation. Change a golden only when the new behaviour is intended, and say why in the pull request.
- **Media goes in Git LFS:** `.gitattributes` decides what's stored there.
- **No shared lists.** A change adds no entry to a file that unrelated changes also add to when the item can carry it itself. A list that must exist is sorted and checked against what it lists.

## Dependencies

- **Use an existing SDK or library before writing your own.** For a protocol, a file format, a codec or a provider's API, look first for the official SDK, then for a maintained library whose licence this repository can take. Hand-written protocol code falls behind its standard, and every line of it is ours to maintain.
- **Write it yourself only when nothing fits:** no library exists, its licence doesn't fit, it brings an unwanted install script or native binary, or the output must be byte-for-byte deterministic. Record the exception as an ADR in `docs/adr/`: what you looked at and why it didn't fit.
- **Name the choice in the pull request:** the SDK or library you chose, or the recorded exception that applies. A reviewer treats unrecorded hand-written protocol, format or codec code as a finding.
