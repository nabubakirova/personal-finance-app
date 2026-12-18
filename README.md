# Our Finance

Our Finance is a personal budgeting app. Each signed-in person can track income, expenses, transfers, budgets, and savings in a private dashboard.

**Stack:** Expo and TypeScript · FastAPI and Python · Supabase Auth and PostgreSQL · Docker · GitHub Actions · Render

## Live demo

[Open the hosted dashboard](https://personal-finance-app-vafv.onrender.com/) · [API health check](https://our-finance-demo-api.onrender.com/api/v1/health)

The dashboard requires a demo login. The screenshot shows an earlier version with fictional data.

<img src="docs/images/hosted-demo.png" alt="Our Finance demo dashboard showing December income, expenses, and net activity" width="520">

## What the app does

- **Private dashboards** show monthly cash flow, spending by category and merchant, and yearly trends.
- **Transaction and transfer forms** record income, expenses, and transfers. Transfers appear in their own activity list and stay out of income and expense totals.
- **Budgets and savings goals** track each person’s own limits and progress.
- **Banking demo integrations** import fictional Plaid Sandbox transactions and support account linking, synchronization, and transaction review for the official SimpleFIN demo.

## Architecture

```mermaid
flowchart LR
  Web["Expo web dashboard"] -->|"Sign-in and personal data"| Supabase["Supabase Auth and PostgreSQL"]
  Web -->|"Authenticated banking requests"| API["FastAPI in Docker"]
  API -->|"Verify sessions and store imports"| Supabase
  API -->|"Fictional bank feeds"| Providers["Plaid Sandbox and SimpleFIN demo"]
```

The browser uses a Supabase publishable key and the signed-in user's session. PostgreSQL row-level security limits account and transaction access to the owner. FastAPI verifies the user's Supabase session for banking requests. Provider credentials are encrypted and stored server-side.

## Delivery and verification

| What was verified | Result |
| --- | --- |
| **CI on pushes and pull requests** | GitHub Actions ran the offline backend tests, TypeScript checks, web build, and Docker smoke test. The Docker job waits for API readiness and checks that unauthenticated banking requests return HTTP 401. |
| **Local integration** | Two fictional users signed in, saved their own expenses, and had separate accounts, transactions, and totals. Duplicate submissions produced one row, and transfers left those totals unchanged. |
| **Plaid Sandbox** | The local demo linked 10 fictional accounts and displayed 30 imported expenses. A repeat sync added 0 and updated 0 transactions. |
| **Hosted deployment** | The Docker API passed its HTTPS health check on Render. The hosted dashboard displayed seeded December totals after sign-in. The API accepted the dashboard origin in a CORS preflight check. |

## Run locally

Use **Node.js 24**, **Python 3.14**, and **Docker Desktop**. From the repository root:

```sh
cd backend
python3.14 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
cd ..

bash backend/scripts/run-demo-household.sh
```

The launcher creates an isolated Supabase stack, applies the migrations, and seeds two fictional users and four transactions. It runs the API smoke test and prints the path to the private demo login file.

To open the dashboard, use the demo project's API URL and publishable key for `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Set them in the terminal before running Expo. The demo API URL is `http://127.0.0.1:56321`.

```sh
cd frontend
npm ci
EXPO_NO_DOTENV=1 npm run web
```

Registration is hidden by default. To test it on the development stack, set `EXPO_PUBLIC_ENABLE_SIGNUP=true` in the development frontend's untracked `.env.local`, then restart Expo on port 8081. Open the confirmation email in [local Mailpit](http://localhost:54324). Leave the flag unset for demo builds and disable new signups in the hosted demo's Supabase Auth settings. The flag only controls the form.

Sign in with one of the demo users and select **December 2026**. The banking panel also requires the FastAPI service. See `backend/.env.example` for server settings. Keep server credentials out of the Expo environment.

<details>
<summary>Backend container and offline tests</summary>

From the repository root, build and run the API container:

```sh
docker build -t our-finance-api:local backend
docker run --rm -p 127.0.0.1:8001:8000 our-finance-api:local
```

In another terminal, check that the API responds:

```sh
curl -fsS http://127.0.0.1:8001/api/v1/health
```

To run the backend tests without a database or provider credentials:

```sh
cd backend
PYTHON_DOTENV_DISABLED=1 RUN_BANK_DB_TESTS=0 RUN_SIMPLEFIN_LIVE_TESTS=0 \
  .venv/bin/python -m pytest -q --tb=short
```

</details>

## Project structure

| Path | Purpose |
| --- | --- |
| `frontend/` | Expo web dashboard and native prototype |
| `backend/app/` | FastAPI service, provider integration, and transaction posting |
| `backend/tests/` | API, import, and transaction rules tests |
| `backend/scripts/` | Isolated demo setup and smoke test |
| `supabase/migrations/` | PostgreSQL schema and access policies |
| `.github/workflows/ci.yml` | Backend, frontend, and container checks |

## Roadmap

Upcoming work includes credit-card payment matching and statuses, persistent investment holdings, and deployment monitoring and automation. Cards and Investments currently display sample data.

<details>
<summary>Banking implementation notes and optional integration tests</summary>

### Phase 6 banking notes

Banking development uses fictional accounts. Plaid Sandbox can save encrypted
credentials, import supported USD accounts, synchronize source transactions, and
post eligible records to reports. The web Overview can synchronize the signed-in
owner's Plaid Sandbox connections through the backend.

SimpleFIN now has a demo checker, an account/transaction adapter, a database
snapshot importer, and authenticated dashboard controls for connecting the official
demo, linking accounts, syncing and reviewing transactions. Real bank setup tokens
are not accepted at this stage. Every action uses the verified signed-in owner.

In Overview, open **Your bank connections → Connect SimpleFIN demo**. Leave the
token blank to fetch a fresh official demo token automatically, or paste a v2 demo
token from the official developer guide. Then open **Accounts & transaction review**,
confirm each account's type, and link it to an existing unlinked account or create a
new app account. Existing targets must belong to you, have a matching type, and
have no bank link. A repeated link reuses its original account.

Choose **Sync demo**, then classify individual records. Purchases and confirmed
income enter reports; transfers are excluded; refunds remain held for later
reconciliation; pending records cannot be approved. You can change a classification
or return a record to review. A revision check rejects decisions made against stale
data. The review panel shows up to 100 recent records, including already classified
ones. Demo sync uses the latest 90-day period represented in the sample data, which
may contain older dates. This is not a production sync scheduling strategy.

#### Commands and checks

Run these from `backend/`, with the virtual environment active.

```sh
# Read the official SimpleFIN demo. Credentials remain in memory.
python -m app.preview_simplefin
```

```sh
# Run automated tests that do not require a running database.
python -m pytest -q --tb=short
```

```sh
# Include local Supabase database tests. Each fixture rolls back its records.
RUN_BANK_DB_TESTS=1 python -m pytest -q --tb=short
```

```sh
# Optional live API test against the official demo, using temporary database records.
# This makes network requests. All local test records are rolled back.
RUN_BANK_DB_TESTS=1 RUN_SIMPLEFIN_LIVE_TESTS=1 python -m pytest -q -s tests/test_simplefin_live.py --tb=short
```

From the repository root:

```sh
# Check changed files for whitespace errors.
git diff --check
```

`backend/app/simplefin_adapter.py` uses explicit account types, exact whole cents,
UTC posted dates, and identities scoped by institution connection and account.
It holds unclassified money movements, pending transactions, refunds and transfers
out of report totals. Confirmed income must have a positive SimpleFIN amount;
confirmed expenses must have a negative amount. Provider descriptions and optional
metadata cannot approve a transaction themselves.

`backend/app/simplefin_import.py` applies a downloaded snapshot atomically to an
existing SimpleFIN demo connection. It enforces ownership and local date filtering
with an inclusive start and exclusive end, and rejects windows over 90 days.
Repeated records keep one report copy and preserve user categories. Changed
financial facts require renewed review. Missing records are not treated as deleted:
SimpleFIN snapshots do not provide Plaid's explicit removal feed. Provider errors
reject the batch rather than silently treating partial data as complete.

The SimpleFIN tests cover deposits, purchases, refunds, transfers, pending-to-posted
records, invalid amounts and dates, repeated imports, reused transaction IDs across
accounts, owner separation, unsupported currencies, date boundaries, and rollback
after a failed batch. Network tests use simulated HTTP responses for bad credentials,
redirects, rate limits, malformed data, and partial provider errors.

`backend/app/simplefin_service.py` saves encrypted access credentials and private
downloaded snapshots, validates household membership, prevents replacing existing
links, and applies review decisions under a connection lock. Repeated syncs use
cached data for one hour to limit provider requests. `simplefin_api.py` exposes
authenticated routes; validation and provider failures keep credentials out of
responses. `frontend/src/web/SimplefinConnection.tsx` provides the setup, linking,
sync and review controls in the existing day/night theme.

The migration `supabase/migrations/20261120230000_cache_simplefin_demo_snapshots.sql`
adds only a private snapshot cache with no browser role access. It was applied to
the local stack with `npx supabase migration up` from the repository root.

The live API exercise connected the official demo, received 3 accounts and 8 source
records, approved one purchase and repeated the sync with no duplicate report row.
Its local household, accounts and transactions were rolled back afterward. Browser
visual checks remain manual because Chrome control was not approved in this session.

#### Provider comparison — November 20, 2026

| Observation | Plaid Sandbox | SimpleFIN official demo |
| --- | --- | --- |
| Data received during our exercises | 14 preview accounts; 10 supported account imports; 51 stored source transactions | 3 USD accounts; 8 transactions |
| Repeated downloads/imports | No duplicate report rows in database tests | Live repeat identical; no duplicate report rows in database tests |
| Amount direction | Positive is money out | Positive is money in |
| Account types and categories | Structured fields available | Account type needs explicit mapping; optional metadata is insufficient for automatic classification |
| Synchronization | Cursor with added, modified and removed records | Date-window snapshots; filter locally and overlap windows |
| Current application support | Owner-scoped Sandbox Sync button | Official demo setup, account linking, sync and classification review |

These fixtures are different, so record counts do not measure provider quality.
The SimpleFIN live demo returned no deposits or pending records, and date-window
requests returned out-of-window data, including four records in a window after all
eight original records. Balances-only requests worked and the responses contained
no provider errors. These findings concern the demo, not real-bank reliability.

Our current choice is to keep Plaid Sandbox as the working app integration while
continuing to evaluate SimpleFIN. Real-bank coverage, connection recovery, data
freshness, and current production pricing remain unverified. No final production
provider decision has been made.

References: [SimpleFIN developer guide](https://beta-bridge.simplefin.org/info/developers)
and [SimpleFIN protocol](https://www.simplefin.org/protocol.html). The guide describes
daily updates, a limit of 90 days per request, and overlapping date windows.

</details>
