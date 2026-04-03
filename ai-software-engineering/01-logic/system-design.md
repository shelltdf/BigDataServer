# BigDataServer — system design

## Context

One deployment runs one **Node.js HTTP server** that serves both the **REST API** and the **Vue SPA** (production build as static files). The SPA has two main areas: **dashboard** (`/`) and **management** (`/admin`).

## Modules

| Module | Responsibility |
|--------|----------------|
| `http-core` | Express app, CORS, JSON body, static SPA, API mount at `/api` |
| `registry` | Load/save `projects.json`, validate records, assign ids |
| `project-fs` | Create/delete directories, resolve paths under data root |
| `uploads` | Multipart handling, write under `uploads/` per project |
| `static-serve` | For `static` projects, optional dedicated route prefix serving files from project root |
| `status` | Aggregate uptime, version, counts |

## Physical targets

- `bigdata-server`: Node process — maps to `server/` in repo.
- `admin-web-spa`: Vue build output — maps to `web/` in repo.

## Dependencies

- Dashboard and admin pages consume the same REST API; no separate BFF.
