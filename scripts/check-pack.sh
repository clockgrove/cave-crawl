#!/usr/bin/env bash
# Checks this repository's world pack, worlds/cave, with the clockgrove CLI installed from npm (package.json).
# CI, Pendulum and local runs all use this script, through `pnpm check`, so they run the same check.
# Until worlds/cave/manifest.json exists it skips, says so and exits 0.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
pack=worlds/cave
clockgrove=node_modules/.bin/clockgrove

# The pack is written by its first Objective. Until then there is nothing to check, so the check skips
# rather than fails, and says why; once worlds/cave/manifest.json exists every run checks the pack. A
# worlds/cave holding files but no manifest is a broken pack, not a missing one, so the check runs and fails.
if [[ ! -f "$pack/manifest.json" ]] && [[ -z "$(ls -A "$pack" 2> /dev/null)" ]]; then
  echo "clockgrove: SKIPPED, no world pack yet: $pack/manifest.json does not exist. The world-pack check runs once it does."
  exit 0
fi

if [[ ! -x "$clockgrove" ]]; then
  echo "clockgrove: not installed; run pnpm install" >&2
  exit 2
fi

# The optional Cloudflare geolocation fetch is off: the check makes no network call.
export CLOUDFLARE_CF_FETCH_ENABLED=false
"$clockgrove" pack check --pack "$pack"
"$clockgrove" pack winnability --pack "$pack"
