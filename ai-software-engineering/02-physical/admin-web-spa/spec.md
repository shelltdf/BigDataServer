# Physical spec — admin-web-spa

## Routes (client-side)

- `/` — Dashboard: fetch `/api/status`, link to management.
- `/admin` — Project list, create form, server paths (`/api/server/info`), per-row **管理** by type.
- `/admin/static/:id` — Static-only management (settings + optional upload).
- `/admin/gis/:id` — GIS-only management (type settings).

## Build

- `npm run build` in `web/` produces `dist/`.
- Base path: `/` (dev proxy `/api` to backend).

## API base

- Production: same origin; requests use `/api/...`.
