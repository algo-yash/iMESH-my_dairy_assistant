# MONARCH — Project status

Last updated: 2026-12-05. Branch: `claude/monarch-finance-app-jfnj9r`.

## Summary

MONARCH is built end to end: a FastAPI + PostgreSQL backend with a ledger-based money model, and a React app covering every route in the brief. Everything listed under "Verified" below was run in this session. Docker images were **not** built here because the Docker daemon is not available in the sandbox; the compose file validates but has not been brought up.

## Completed

**Backend (FastAPI, SQLAlchemy 2, Alembic, PostgreSQL 16)**
- Auth: register, login, refresh, logout, logout-everywhere (token version bump), profile, change password, rate-limited login and registration.
- Accounts with manual balance adjustments that record before/after balances and a reason; archive and delete rules.
- Transactions: income, expense, transfers (two linked legs), refunds (income rows linked to an expense, capped at the original), idempotent create via `Idempotency-Key`, duplicate, edit, delete with guards, CSV export with formula-injection protection.
- Balances are recalculated under row locks after every change, so they never drift.
- Categories, budgets (spent = expenses minus refunds, floored at zero; deduplicated threshold alerts), notifications.
- Investments: holdings, manual price updates with history, refresh that reports "no provider" rather than inventing prices, allocation summary.
- Goals as earmarks: contributions and withdrawals, progress, monthly requirement (rounded up), pace-based completion estimate. Never changes balances or net worth.
- Subscriptions: monthly equivalents, status control, exactly-once mark-paid (requires the current due date; a repeat returns 409; a unique constraint is the final guard).
- Dashboard, analytics (monthly series, categories, daily spend, month-over-month, net worth trend), deterministic insights behind a provider interface (`AI_PROVIDER=none`).
- Settings: profile, JSON export, account deletion with password confirmation.
- Demo data: `seed-demo` and `reset-demo` (reset touches only the flagged demo user).
- Money is decimal-only with explicit ROUND_HALF_UP to paise; ISO dates; user isolation returns 404 for others' records.

**Frontend (React, TypeScript, Vite, Tailwind v4, Recharts, TanStack Query)**
- Routes: dashboard, transactions (URL-synced filters, refunds, transfers, edit, duplicate, CSV), accounts (detail drawer with trend, activity, audited corrections), budgets, investments, analytics, goals, subscriptions, settings, login, register.
- Shared: responsive shell (sidebar, rail, mobile tab bar), command palette (Ctrl/Cmd+K), quick add (N), notifications, demo banner, confirm dialogs, toasts.
- Money is shown from API strings with Indian digit grouping (`₹12,34,567.50`).

**Delivery**
- `docker-compose.yml` (db, api, web), backend and frontend Dockerfiles, nginx config that proxies `/api`.
- `.env.example` (placeholders only), root `.gitignore` (venv, node_modules, `.env`, dumps, build output).
- Docs: `README.md`, `docs/DEPLOYMENT.md`, `docs/BACKUP.md`.

## Verified (executed in this session)

| Check | Command | Result |
| --- | --- | --- |
| Backend lint | `ruff check app tests` | passed |
| Backend tests | `pytest -q` (against PostgreSQL, `monarch_test`) | 65 passed |
| Migrations | `alembic upgrade head` on PostgreSQL 16 | applied |
| Demo seed / reset | `python -m app.cli seed-demo` / `reset-demo` | worked; demo login verified through the API |
| Frontend types | `npx tsc -p tsconfig.app.json --noEmit` | passed |
| Frontend unit tests | `npm test` (Vitest: money, dates, percentages, month range) | 10 passed |
| Frontend build | `npm run build` | passed |
| Browser smoke | `npm run e2e` (Playwright + Chromium, dev server + API, seeded demo) | 3 passed: sign-in gate, all 9 pages load with no console or page errors, iPad portrait navigation |
| Compose file | `docker compose config` | valid, three services |
| Lint (oxlint) | `npm run lint` | no errors; 5 warnings (see below) |

Bugs found and fixed by the smoke run:
- Form labels were not associated with their inputs (fixed in the shared `Input` and `Select` components; this also fixes accessibility).
- The demo account used `@monarch.local`, which the email validator rejects as special-use, so the demo could not sign in. Changed to `sample.user@monarch-demo.dev` with a regression test.

## Not verified

- Docker image builds and `docker compose up` (no daemon in the sandbox).
- Visual review on a real iPad or simulator; no screenshots were reviewed for layout.
- Accessibility audit beyond labels; no Lighthouse run.
- Manual end-to-end flows beyond the smoke test (creating and refunding transactions in the browser, mark-paid, goal movements). Those rules are covered by backend tests, not by browser tests.

## Known issues and limitations

- No JSON restore. The per-user JSON export is for portability; disaster recovery uses `pg_dump` (see `docs/BACKUP.md`).
- No real market-data or AI provider. Prices are entered manually; "refresh prices" reports that no provider is configured.
- INR only. No light theme.
- Rate limiter is in memory: run one API worker, or limits apply per process.
- Net worth trend uses account balances only; investments are excluded and labelled as such.
- An account with transactions cannot be deleted; archive it instead.
- A refund cannot be deleted on its own, and the original expense cannot be deleted while refunds exist.
- Password minimum is 8 characters; there is no breach check.
- Investment price history is available from the API but has no UI.
- Lint warnings: five pages (Accounts, Budgets, Goals, Investments, Subscriptions) set state inside an effect to handle the `?new=1` deep link. It works; it should be refactored into event-driven opening.
- The production bundle is about 1.09 MB (319 KB gzipped) and is not code-split.
- Inter is loaded from Google Fonts; without internet access the system font is used.
- Local test default database password `monarch_test` is hard-coded in `backend/tests/conftest.py` as a fallback; override it with `DATABASE_URL`.
- The rate limiter, audit log and idempotency store are tested only against a single process.

## Next tasks

1. On a machine with Docker, run `docker compose up -d --build`, seed the demo, and run `E2E_BASE_URL=http://localhost:8080 npm run e2e`.
2. Add Playwright flows for transaction create with refund, subscription mark-paid, and goal set-aside.
3. Replace the `?new=1` effect pattern with event-driven opening and clear the lint warnings.
4. Code-split the routes with `React.lazy` to cut the initial bundle.
5. Visual QA on iPad portrait and landscape; fix anything that does not match the design brief.
6. Add a JSON import path or document a `pg_restore`-based restore test as part of the release checklist.
7. Plug real market-data and AI providers into the existing provider interfaces, with consent defaults kept off.
