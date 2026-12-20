# Our Finance

[![CI](https://github.com/nabubakirova/personal-finance-app/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/nabubakirova/personal-finance-app/actions/workflows/ci.yml)

Our Finance is a personal budgeting app with a private dashboard for each user. It tracks cash flow, budgets, savings goals and credit card payments. It matches card payments across accounts so paying off a purchase doesn’t count as a second expense.

**Expo · TypeScript · Python · FastAPI · PostgreSQL · Supabase · Docker · GitHub Actions · Render**

[Hosted dashboard](https://personal-finance-app-vafv.onrender.com/) (demo login required) · [API health](https://our-finance-demo-api.onrender.com/api/v1/health) · [Run locally](docs/local-demo.md)

## CI/CD and cloud deployment

| Stage | What happens |
| --- | --- |
| **Continuous integration** | [GitHub Actions](.github/workflows/ci.yml) runs five jobs on every push and pull request. They scan Git history with Gitleaks, test database privacy policies with pgTAP on a fresh Supabase database, run pytest, type-check and build the Expo dashboard, and smoke-test the Docker image. |
| **Container verification** | CI builds the [FastAPI image](backend/Dockerfile), starts it and waits for `/api/v1/health` to return `{"status":"ok"}`. It then checks that an unauthenticated request to `/api/v1/banking/connections` returns HTTP 401. |
| **Continuous deployment** | Render automatically deploys changes from `main` to two services. A static site serves the Expo web build, and a Docker web service runs FastAPI over HTTPS. Render checks the API health endpoint. |
| **Database releases** | [Versioned SQL migrations](supabase/migrations) define the schema and access policies. Hosted migrations are reviewed with a dry run and applied manually through the Supabase CLI. |

## Application preview

Avery’s fictional December dashboard shows how $3,200 in income and $328.47 in expenses translate to $2,871.53 in net activity.

![Avery’s December 2026 dashboard showing $3,200 in income, $328.47 in expenses and a monthly cash flow chart](docs/images/dashboard.png)

The Cards screen tracks balances, statement closing dates and payment reminders, including for cards entered manually.

![Cards showing a $73.45 balance, a December 1 statement closing date and a Due soon reminder for December 20](docs/images/cards.png)

## Architecture and security

```mermaid
flowchart LR
    Web["Expo dashboard · Render Static Site"] -->|Sign-in| Auth["Supabase Auth"]
    Web -->|User session| Data["Supabase Data API"]
    Data -->|Row-level security| DB[(PostgreSQL)]
    Web -->|Banking requests| API["FastAPI · Docker on Render"]
    API -->|Verify session| Auth
    API -->|Store imports and matches| DB
    API -->|Fictional transactions| Banks["Plaid Sandbox and SimpleFIN demo"]
```

- **Private data.** [PostgreSQL row-level security](supabase/migrations/20261215220000_require_private_finance_access.sql) restricts which accounts users can see. Transfers require access to both accounts. [FastAPI verifies the session](backend/app/auth.py) with Supabase before handling banking requests.
- **Secrets.** The browser uses a publishable key. The API keeps database credentials server-side and [encrypts bank tokens](backend/app/bank_encryption.py) before storage.
- **CI permissions.** The workflow requests read-only repository access. It verifies the Gitleaks download against a pinned SHA-256 checksum, redacts findings and fails the scan on a match.
- **Container isolation.** The API runs as a non-root user on a slim Python image. A [Docker build allowlist](backend/.dockerignore) excludes local environment files and unrelated code.

## How the app handles financial data

- [Card payment matching](backend/app/card_payment_matching.py) pairs unambiguous same-day Plaid Sandbox entries. Users can distinguish pending payments from detected matches and verify their own payments.
- [Import tests](backend/tests/test_bank_posting_database.py) exercise repeated bank syncs and payment matching. Database and live provider tests run separately from offline CI.
- The [local demo](backend/scripts/demo_household.py) signs in as two fictional users and checks private totals, duplicate submissions and transfer permissions against a real local database.

[Local setup and test commands](docs/local-demo.md) · [Banking integrations and test results](docs/banking.md)

## Scope and next steps

The demo uses fictional bank data. Real bank connections and persistent investment tracking are outside the current release. Planned work includes password recovery, deployment monitoring and automated database releases.
