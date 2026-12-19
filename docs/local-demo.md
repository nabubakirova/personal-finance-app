# Run the local demo

[Back to Our Finance](../README.md) · [Banking integration tests](banking.md)

Use Bash, Node.js 24, Python 3.14 and Docker Desktop. Start in the repository root.
The demo uses fictional records and a separate local Supabase project.

## 1. Create the isolated workspace

```sh
python3.14 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements-dev.txt
bash backend/scripts/run-demo-household.sh
```

The launcher prints a workspace path, applies the SQL migrations, creates Avery and Jordan,
and seeds four December 2026 transactions. It checks sign-in, owner isolation, transfer
permissions and repeated submissions against local Supabase. It stops if the demo
container already exists. Reuse the original workspace in that case.

Keep the generated `demo-logins.json` private. The demo uses ports 56321 for Supabase
and 56322 for PostgreSQL. The regular development stack uses 54321 and 54322.

## 2. Start the API

In the first terminal, replace the path with the one printed by the launcher.
Run the following from the repository root. The command passes the database
connection string only to the API process.

```sh
export DEMO_DIR="/path/to/printed/workspace"
npx --yes supabase@3.2.0 status --workdir "$DEMO_DIR" -o json |
  backend/.venv/bin/python -c '
import json, os, sys
from urllib.parse import urlsplit
s = json.load(sys.stdin)
db = urlsplit(s["DB_URL"])
if s["API_URL"] != "http://127.0.0.1:56321" or db.hostname != "127.0.0.1" or db.port != 56322:
    sys.exit("Check the isolated demo workspace path.")
os.environ.update(PYTHON_DOTENV_DISABLED="1", DATABASE_URL=s["DB_URL"],
                  SUPABASE_URL=s["API_URL"], SUPABASE_PUBLISHABLE_KEY=s["PUBLISHABLE_KEY"],
                  CORS_ORIGINS="http://localhost:8082")
os.execv(sys.executable, [sys.executable, "-m", "uvicorn", "app.main:app",
                         "--app-dir", "backend", "--host", "127.0.0.1", "--port", "8001"])
'
```

Check [API health](http://127.0.0.1:8001/api/v1/health). A healthy process returns
`{"status":"ok"}`. Provider integrations need separate [server settings](../backend/.env.example).

## 3. Serve the dashboard

Open a second terminal at the repository root. Set the same workspace path.
A static Expo export keeps the demo separate from the development server's
`.env.local` settings and includes the dashboard stylesheet.

```sh
export DEMO_DIR="/path/to/printed/workspace"
cd frontend
npm ci
demo_key=$(npx --yes supabase@3.2.0 status --workdir "$DEMO_DIR" -o json |
  node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).PUBLISHABLE_KEY') &&
preview=$(mktemp -d) &&
EXPO_NO_DOTENV=1 EXPO_PUBLIC_ENABLE_SIGNUP=false \
EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:56321 \
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$demo_key" \
EXPO_PUBLIC_API_URL=http://127.0.0.1:8001 \
npx --no-install expo export --platform web --output-dir "$preview" &&
python3 -m http.server 8082 --bind 127.0.0.1 --directory "$preview"
```

Open [localhost:8082](http://localhost:8082), sign in with a generated login and
select **December 2026**. Sign out and switch users to compare their private totals.
The README screenshots include additional fictional card and expense entries beyond
the initial seed. Stop each foreground server with Ctrl+C.

## Development registration

Registration is hidden by default. To test it on the development stack, set `EXPO_PUBLIC_ENABLE_SIGNUP=true` in the development frontend's untracked `.env.local`, then restart Expo on port 8081. Open the confirmation email in [local Mailpit](http://localhost:54324). Leave the flag unset for demo builds and disable new signups in the hosted demo's Supabase Auth settings. The flag only controls the form.

## Standalone container and offline tests

Use a free port 8001 for this standalone check. Stop the demo API first if needed.
This container check needs no database credentials.

```sh
docker build -t our-finance-api:local backend
docker run --rm -p 127.0.0.1:8001:8000 our-finance-api:local
```

In another terminal at the repository root, check that the API responds:

```sh
curl -fsS http://127.0.0.1:8001/api/v1/health
```

To run the backend tests without a database or provider credentials:

```sh
cd backend
PYTHON_DOTENV_DISABLED=1 RUN_BANK_DB_TESTS=0 RUN_SIMPLEFIN_LIVE_TESTS=0 \
  .venv/bin/python -m pytest -q --tb=short
```
