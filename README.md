# Our Finance

Our Finance is a personal finance tracker for two people who want to manage their individual finances and see a shared household picture.

## First milestone

Use two test logins to create a household, add sample cards, enter income and expenses, and view a dashboard on MacBook and iPhone. Develop with simulated data and local tools. Keep account credentials, card numbers, API secrets, and real financial records out of Git.

The first five phases cover local setup, UI design, PostgreSQL and authentication, manual finance tracking, and reporting. Automatic bank imports and credit-card payment detection are final V1 requirements. Plaid and SimpleFIN integrations will run through the backend. Accounts and transactions will have owners, household sharing will follow permissions, and reports will avoid counting transfers and card payments as expenses twice.

## Project structure

| Directory | Purpose |
| --- | --- |
| `frontend/` | Expo and TypeScript app for iOS, Android, and web |
| `backend/app/` | FastAPI service with versioned routes under `/api/v1` |
| `backend/tests/` | API tests using pytest |

## Local development

Use Node.js 24 and Python 3.14. If you installed Node with Homebrew as `node@24`, run this in the terminal where you start Expo.

```sh
export PATH="$(brew --prefix node@24)/bin:$PATH"
```

From the repository root, start the API in one terminal.

```sh
cd backend
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
python -m uvicorn app.main:app --reload
```

Open `http://127.0.0.1:8000/docs` for interactive API docs. `GET /api/v1/health` returns `{"status":"ok"}`. From `backend/`, run `python -m pytest` with the virtual environment active.

In another terminal, start the web app from the repository root.

```sh
cd frontend
npm ci
npm run web
```

## Phase 6 banking: current status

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

### Commands and checks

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

### Provider comparison — November 20, 2026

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


