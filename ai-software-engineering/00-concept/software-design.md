# BigDataServer — software design

## Subsystems

1. **HTTP core**: Listens on a configurable port; serves the compiled **admin SPA** static assets for non-API routes; mounts REST API under a stable prefix.
2. **Project registry**: Persists project metadata (id, name, type, paths, timestamps) in a machine-local store; creates per-project directories on creation.
3. **Project-type handlers**: Pluggable behavior by `type` — `static` exposes files from the project directory; `gis` reserves behavior for geospatial services (MVP: storage + health only).
4. **Status aggregator**: Collects process uptime, version string, and registry-derived counts for the dashboard API.

## Implementation mapping (reference)

- Server process and API: implementation under repository `server/` (see `02-physical/bigdata-server/`).
- Browser UI: implementation under repository `web/` (see `02-physical/admin-web-spa/`).

## Dependencies (logical)

- Local filesystem for registry file and project roots.
- No mandatory external database for MVP.
