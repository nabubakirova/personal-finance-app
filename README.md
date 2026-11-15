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


