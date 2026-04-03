# Developer manual — BigDataServer

## Layout

- `ai-software-engineering/` — engineering docs (not runtime code).
- `server/` — Node HTTP server.
- `web/` — Vue 3 admin SPA.

## Commands (repository root)

| Script | Purpose |
|--------|---------|
| `python build.py` | Install deps, build web SPA |
| `python test.py` | Smoke checks |
| `python run.py` | Build if needed, start server |
| `python dev.py` | Dev: web dev server + API (two processes) |
| `python publish.py` | Produce `dist/` + note for deployment |

## Environment

- `PORT` — HTTP port (default `3000`).

## Implementation notes

- Registry is `server/data/projects.json`; created on first write.
- Do not commit large binary uploads; `server/data/` is gitignored except empty structure if needed.
