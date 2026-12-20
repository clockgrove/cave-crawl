#!/usr/bin/env bash
# Installs PostgreSQL 18 with pgvector from the PostgreSQL project's apt repository (PGDG), which
# `clockgrove world dev` needs to serve the world locally. Pendulum's setup runs it on Actions runners
# before the stage's sandbox starts; on your own machine, run it once (it uses sudo).
set -euo pipefail
key=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc
sudo install -d "$(dirname "$key")"
sudo curl -fsSL -o "$key" https://www.postgresql.org/media/keys/ACCC4CF8.asc
. /etc/os-release
echo "deb [signed-by=$key] https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" | sudo tee /etc/apt/sources.list.d/pgdg.list >/dev/null
sudo apt-get update -qq
sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql-18 postgresql-client-18 postgresql-18-pgvector >/dev/null
# clockgrove world dev takes psql and pg_config from PATH first: an older PostgreSQL's there would fail its version check.
for tool in psql pg_config; do
  command -v "$tool" >/dev/null || continue
  "$tool" --version | grep -q ' 18\.' || { echo "$tool on PATH is $("$tool" --version); world dev needs PostgreSQL 18" >&2; exit 1; }
done
echo "installed: $(dpkg-query -W -f='${Package} ${Version}\n' postgresql-18 postgresql-18-pgvector | tr '\n' ' ')"
