# Drawnix Cloud API

Self-hosted sync backend for Drawnix (Fastify + PostgreSQL).

## Requirements

- Node.js version from repository `.nvmrc` / `.node-version`
- PostgreSQL 14+

## Setup

```bash
cd apps/api
npm install
cp .env.example .env
# edit .env: DATABASE_URL, SESSION_SECRET, etc.
npm run migrate
npm run seed:user -- alice change-this-password
```

## Run locally (single port with frontend)

From the repository root:

```bash
node scripts/dev-cloud.mjs
```

- Frontend: http://localhost:7200
- Backend listens internally on http://localhost:3000
- Vite proxies `/api` to the backend, so the browser uses one origin/port.

To run the API only:

```bash
cd apps/api
npm run dev
```

## Tests

```bash
cd apps/api
npm test
```

## Configuration

Quotas and retention are configurable in `config/app.config.json`.
Set `APP_CONFIG_PATH` to use a different config file.

Environment variables (see `.env.example`):

- `DATABASE_URL`
- `SESSION_SECRET`
- `PORT` / `HOST`
- `COOKIE_SECURE`
- `APP_CONFIG_PATH`
- `WEB_DIST_DIR` (serve built frontend from the API process)

User accounts are provisioned only by `npm run seed:user -- <username> <password>`.
There is no registration or user management HTTP API.
