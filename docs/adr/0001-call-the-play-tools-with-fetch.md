# 1. Call the play tools with one fetch

Date: 2026-12-26. Status: accepted.

## Context

`scripts/play-local.mjs` and `scripts/play-drover.mjs` play the cave as a guest, through the play tools of the world's `/mcp`. `AGENTS.md` prefers an SDK to a hand-written protocol. The official MCP client, `@modelcontextprotocol/client`, fits this work, but it isn't a dependency here, and only a maintainer changes `package.json` and `pnpm-lock.yaml`. `@clockgrove/client`, which is installed, has no call for the play tools.

## Decision

`scripts/play-tools.mjs` sends the one method the scripts need, `tools/call`, as a JSON-RPC POST with `fetch`. The endpoint keeps no session, so there is no handshake to get right. It answers in JSON.

A body's own care, which holds the warning before a fatal step, isn't a play tool. `scripts/play-local.mjs` builds that command with `visitorRequest` from `@clockgrove/client` and posts it with `fetch`.

## Consequences

- No new package, and one short function to keep.
- The function knows nothing of streams, sessions or sign-in. If a script needs any of them, add the official client and delete the function.
