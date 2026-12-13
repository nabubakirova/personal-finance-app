#!/usr/bin/env bash
set -euo pipefail
umask 077

repo="$(cd "$(dirname "$0")/../.." && pwd)"
if [[ -n "$(docker ps -a --filter 'name=^/supabase_db_our-finance-demo$' --format '{{.Names}}')" ]]; then
  echo 'The isolated demo already exists. Use its workspace to rerun the smoke test.' >&2
  exit 1
fi

workdir="$(mktemp -d "${TMPDIR:-/tmp}/our-finance-demo.XXXXXX")"
mkdir "$workdir/supabase"
cp -R "$repo/supabase/migrations" "$workdir/supabase/"
sed -e 's/project_id = "personal-finance-app"/project_id = "our-finance-demo"/' \
    -e 's/5432/5632/g' -e 's/8083/8283/g' \
    "$repo/supabase/config.toml" > "$workdir/supabase/config.toml"
touch "$workdir/supabase/seed.sql"

echo "Demo workspace: $workdir"
cd "$workdir"
cli=(npx --yes supabase@3.2.0)
if ! "${cli[@]}" start -x imgproxy,realtime,storage-api,edge-runtime,studio,mailpit,logflare,vector,supavisor > start.log 2>&1; then
  echo "Supabase startup failed. Its private log is at $workdir/start.log." >&2
  exit 1
fi

"${cli[@]}" status -o json | "$repo/backend/.venv/bin/python" "$repo/backend/scripts/demo_household.py" "$workdir"
echo "Local demo logins are in $workdir/demo-logins.json."
