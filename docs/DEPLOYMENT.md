# Deployment

This guide covers running MONARCH on a single Linux server with Docker Compose.

## 1. Prepare the server

- Docker Engine with the Compose v2 plugin.
- A DNS name pointing at the server, if you want HTTPS.
- Open ports 80 and 443 only if you put a TLS proxy in front. Otherwise open the `WEB_PORT` you choose.

## 2. Configure

```bash
git clone <your repository URL> monarch && cd monarch
cp .env.example .env
```

Edit `.env`:

- `POSTGRES_PASSWORD`: a long random value (`openssl rand -hex 24`).
- `SECRET_KEY`: a long random value (`openssl rand -hex 32`). Changing it signs everyone out.
- `CORS_ORIGINS`: only needed if browsers call the API from another origin.
- `WEB_PORT`: host port for the web container, default `8080`.

Never commit `.env`. It is git-ignored.

## 3. Start

```bash
docker compose up -d --build
docker compose ps          # db and api should become healthy
docker compose logs -f api # migrations run automatically on start
```

The API container runs `alembic upgrade head` before it starts serving, so upgrades apply migrations automatically.

## 4. HTTPS

Put a TLS-terminating reverse proxy in front of `WEB_PORT` (Caddy, Nginx, Traefik, or a cloud load balancer). Example Caddyfile:

```
monarch.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

Use HTTPS only. Tokens are sent as bearer tokens, so plain HTTP exposes them.

## 5. Updates

```bash
git pull
docker compose up -d --build
```

Take a backup first (see [BACKUP.md](BACKUP.md)). Migrations are forward-only; there is no automatic downgrade.

## 6. Operational notes

- The rate limiter is in memory. Run a single API worker (the default) or the limit applies per process.
- No outbound network calls are made by default. Market data and AI providers are `none`.
- Logs go to stdout. Audit records for sensitive actions are stored in the `audit_logs` table.
