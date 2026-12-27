#!/usr/bin/env bash
# Checks this repository's world pack, worlds/cave, with the clockgrove CLI installed from npm (package.json).
# It also checks that worlds/cave/CLOCKGROVE_COMMIT, the engine commit the hosted deploy runs, is that clockgrove's.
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

# The hosted deploy runs the engine commit in worlds/cave/CLOCKGROVE_COMMIT; the pack is checked with the npm
# clockgrove package.json pins. Both must be one engine: the pin equals that package's clockgroveRevision.
pin_file="$pack/CLOCKGROVE_COMMIT"
revision="$(node -p 'require("./node_modules/clockgrove/package.json").clockgroveRevision ?? ""')"
version="$(node -p 'require("./node_modules/clockgrove/package.json").version')"
if [[ ! -f "$pin_file" ]]; then
  echo "clockgrove: $pin_file is missing; it holds the engine commit of clockgrove@$version ($revision)" >&2
  exit 1
fi
pin="$(< "$pin_file")"
if [[ ! "$revision" =~ ^[0-9a-f]{40}$ ]] || [[ "$pin" != "$revision" ]]; then
  echo "clockgrove: $pin_file holds ${pin:-nothing}, but clockgrove@$version is engine commit ${revision:-unknown}; write that commit to the pin" >&2
  exit 1
fi
# The deploy workflow calls the engine's reusable deploy at the pin: GitHub reads `uses:` before any step runs.
deploy_workflow=.github/workflows/deploy.yml
if ! grep -qx "    uses: clockgrove/clockgrove/.github/workflows/deploy.yml@$pin" "$deploy_workflow"; then
  echo "clockgrove: $deploy_workflow must call clockgrove/clockgrove/.github/workflows/deploy.yml@$pin, the pin" >&2
  exit 1
fi
echo "clockgrove: $pin_file and $deploy_workflow match clockgrove@$version ($revision)"

# The optional Cloudflare geolocation fetch is off: the check makes no network call.
export CLOUDFLARE_CF_FETCH_ENABLED=false
"$clockgrove" pack check --pack "$pack"
# A living pack is won in a running world, through acts `pack winnability` doesn't try, so its saved wins
# (worlds/cave/playtest-goldens) are played again instead. That needs PostgreSQL 18: scripts/setup-postgres.sh.
living="$(node -p 'JSON.parse(fs.readFileSync(process.argv[1], "utf8")).livingOnly === true' "$pack/resources/policies/visitors.json")"
if [[ "$living" == true ]]; then
  if ! compgen -G "$pack/playtest-goldens/*.json" > /dev/null; then
    echo "clockgrove: a living pack needs a saved win in $pack/playtest-goldens" >&2
    exit 1
  fi
  if [[ -d /usr/lib/postgresql/18/bin ]]; then export PATH="/usr/lib/postgresql/18/bin:$PATH"; fi
  "$clockgrove" world playtest replay --pack "$pack"
else
  "$clockgrove" pack winnability --pack "$pack"
fi
