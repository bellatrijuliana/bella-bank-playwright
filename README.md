# Bella Bank — QA Portfolio Project

![Playwright Tests](https://github.com/bellatrijuliana/bella-bank-playwright/actions/workflows/playwright.yml/badge.svg)

## Test Report

![Test Report](docs/test-report.png)

End-to-end test suite for a fintech mock application, built as a portfolio project to demonstrate Playwright, TypeScript, and API testing skills in a realistic digital banking context.

---

## Project structure

```
bella-bank/
├── mock-app/               Flask REST API — simulates a digital bank backend
│   ├── app.py              Main application (12 endpoints)
│   ├── database.py         SQLite schema and helpers
│   ├── seed.py             Seed test accounts with balances
│   └── requirements.txt
│
├── tests/                  Playwright test suite
│   ├── specs/
│   │   ├── auth.spec.ts        Registration, login, 2FA, lockout (9 TC)
│   │   ├── wallet.spec.ts      Balance, top-up (5 TC)
│   │   ├── transfer.spec.ts    Fund transfer edge cases (6 TC)
│   │   ├── transactions.spec.ts Transaction history and detail (4 TC)
│   │   ├── settings.spec.ts    Password change, profile (5 TC)
│   │   └── api.spec.ts         HTTP contract, auth tokens (6 TC)
│   ├── pages/
│   │   └── ApiClient.ts        Page Object Model for API layer
│   ├── fixtures/
│   │   └── testData.ts         Test user factory and seed constants
│   ├── playwright.config.ts
│   └── package.json
│
└── .github/
    └── workflows/
        └── playwright.yml      GitHub Actions CI
```

---

## Tech stack

| Layer | Technology |
|---|---|
| Test framework | Playwright 1.44 + TypeScript |
| Pattern | Page Object Model (ApiClient) |
| API under test | Python Flask + SQLite |
| CI/CD | GitHub Actions |
| Report | Playwright HTML reporter |

---

## Setup

### 1. Start the mock app

```bash
cd mock-app
pip install -r requirements.txt
python app.py
```

The API starts at `http://localhost:5050`. Verify with:

```bash
curl http://localhost:5050/health
```

### 2. Seed test data (optional)

```bash
cd mock-app
python seed.py
```

Creates two test accounts with initial balances and a sample transaction.

### 3. Install Playwright

```bash
cd tests
npm install
npx playwright install chromium
```

### 4. Run tests

```bash
# All tests
npm test

# Individual spec
npm run test:auth
npm run test:wallet
npm run test:transfer
npm run test:transactions
npm run test:settings
npm run test:api

# Open HTML report
npm run test:report
```

---

## Test coverage — 35 test cases

| File | Count | Scenarios covered |
|---|---|---|
| auth.spec.ts | 9 | Register, 2FA login, lockout, duplicate email, invalid OTP |
| wallet.spec.ts | 5 | Balance check, top-up happy path, min/max/negative limits |
| transfer.spec.ts | 6 | Successful transfer, insufficient balance, invalid account, self-transfer, limits |
| transactions.spec.ts | 4 | History list, filter by type, detail view, invalid ID |
| settings.spec.ts | 5 | Profile, password change, wrong password, mismatch, same password |
| api.spec.ts | 6 | Health check, response shape, 404, token validation, logout |

### Test types distribution

| Type | Count |
|---|---|
| Happy path | 12 |
| Negative | 13 |
| Edge case | 7 |
| API contract | 3 |

---

## API endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | /health | No | Service health check |
| POST | /auth/register | No | Register + KYC submission |
| POST | /auth/login | No | Login, triggers OTP |
| POST | /auth/verify-otp | No | Verify 2FA OTP, returns token |
| POST | /auth/logout | Yes | Invalidate session |
| GET | /wallet/balance | Yes | Get balance and account number |
| POST | /wallet/topup | Yes | Simulate top-up |
| POST | /transfer | Yes | Transfer to another account |
| GET | /transactions | Yes | Transaction history with filter |
| GET | /transactions/:id | Yes | Single transaction detail |
| GET | /settings/profile | Yes | Get user profile |
| PUT | /settings/change-password | Yes | Change password |
| POST | /settings/deactivate | Yes | Soft-delete account |

---

## Key design decisions

**Why Flask for the mock app?** Keeps the project in Python, minimal setup, easy to run locally and in CI without a database server.

**Why Playwright for API testing?** Playwright's `APIRequestContext` provides a clean way to test REST APIs within the same framework used for UI testing — no need to introduce axios or supertest as separate dependencies.

**Why Page Object Model?** The `ApiClient` class abstracts all HTTP calls behind typed methods. Test files stay readable and changes to endpoints only need to be updated in one place.

**Why SQLite?** Zero configuration, file-based, reset-able. The database is created fresh with `python app.py`, making test isolation straightforward.

---

## CI/CD

Tests run automatically on every push to `main` or `develop` via GitHub Actions. The workflow:

1. Starts the Flask mock app
2. Waits for it to be healthy
3. Installs Playwright and Chromium
4. Runs all tests
5. Uploads the HTML report as an artifact (kept for 14 days)

---

## Author

Built by Bella Tri Juliana as a QA portfolio project demonstrating test automation skills for fintech applications.