# MONARCH

A premium, iPad-first personal finance app for Indian rupee (₹) households. Track accounts, transactions, budgets, investments, goals and subscriptions, with analytics and deterministic insights. Money is stored and calculated as exact decimals; no float arithmetic touches balances.

- **Frontend:** React, TypeScript, Vite, Tailwind CSS v4, Recharts, TanStack Query, React Hook Form, Zod
- **Backend:** Python 3.13, FastAPI, SQLAlchemy 2, Pydantic v2, Alembic, PostgreSQL 16, PyJWT, bcrypt

See [PROJECT_STATUS.md](PROJECT_STATUS.md) for what is complete, what is not, and what was actually tested.

## Quick start with Docker

Requirements: Docker with Compose v2.

```bash
cp .env.example .env
# Edit .env: set POSTGRES_PASSWORD and SECRET_KEY (openssl rand -hex 32)
docker compose up -d --build
docker compose exec api python -m app.cli seed-demo   # optional sample data
```

Open http://localhost:8080. The `web` container serves the built app and proxies `/api` to the API, so only one port is exposed. Change it with `WEB_PORT` in `.env`.

Demo account (created by `seed-demo`, fictional data only): `sample.user@monarch-demo.dev` / `sample-password-2026`. Reset it with `docker compose exec api python -m app.cli reset-demo`. Reset only touches the flagged demo user.

## Local development

Backend (PostgreSQL must be running and reachable):

```bash
cd backend
python3 -m venv venv
./venv/bin/pip install -r requirements-dev.txt
export DATABASE_URL=postgresql+psycopg2://postgres:postgres@localhost:5432/monarch
export SECRET_KEY=$(openssl rand -hex 32)
./venv/bin/alembic upgrade head
./venv/bin/uvicorn app.main:app --reload --port 8000
```

Frontend (Vite proxies `/api` to `localhost:8000`):

```bash
cd frontend
npm ci
npm run dev        # http://localhost:5173
```

The backend also reads `backend/.env` if you prefer a file. That file is git-ignored.

## Tests

```bash
# Backend: lint and unit/integration tests (needs a database named monarch_test)
cd backend && ./venv/bin/ruff check app tests && ./venv/bin/python -m pytest -q

# Frontend: type check, unit tests, production build
cd frontend && npx tsc -p tsconfig.app.json --noEmit && npm test && npm run build

# Browser smoke tests against a running stack (API on :8000, web on E2E_BASE_URL)
cd frontend && E2E_BASE_URL=http://localhost:5173 npm run e2e
```

Set `PW_CHROMIUM_PATH` to reuse an installed Chromium for Playwright.

## Configuration

All settings are environment variables. `.env.example` lists them. Nothing secret is committed.

| Variable | Purpose |
| --- | --- |
| `SECRET_KEY` | Signs tokens. Required in production; use 32+ random bytes. |
| `DATABASE_URL` | SQLAlchemy URL for PostgreSQL. |
| `CORS_ORIGINS` | JSON list of allowed browser origins. Not needed behind the bundled proxy. |
| `ACCESS_TOKEN_EXPIRE_MINUTES`, `REFRESH_TOKEN_EXPIRE_DAYS` | Token lifetimes. |
| `AUTH_RATE_LIMIT_PER_MINUTE` | Per-client limit on login and registration. |
| `MARKET_DATA_PROVIDER`, `AI_PROVIDER` | `none` is the only built-in provider. No prices or AI calls are made unless a provider is added. |

## Project layout

```
backend/   FastAPI app (app/api, app/services, app/models, app/schemas), Alembic, tests
frontend/  React app (src/pages, src/components, src/lib), Playwright e2e, Dockerfile, nginx.conf
docs/      Deployment and backup guide
docker-compose.yml, .env.example
```

## Documentation

- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): running it on a server, HTTPS, updates
- [docs/BACKUP.md](docs/BACKUP.md): backups and restores with `pg_dump`
- [PROJECT_STATUS.md](PROJECT_STATUS.md): status, tests run, known issues
