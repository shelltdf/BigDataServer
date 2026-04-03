# Physical spec — bigdata-server

## Runtime

- Node.js >= 18.
- Default listen: `PORT` env or `3000`.

## Data layout

- `server/data/server.json` — global server settings (created if missing).
- `server/data/projects.json` — project registry (ids, names, types, timestamps).
- `server/data/projects/<uuid>/` — project root (absolute path exposed in API as `storagePath`).
- `server/data/projects/<uuid>/project.json` — **portable** per-project config (schema version, name, type, `settings` by type).
- `server/data/projects/<uuid>/uploads/` — optional uploaded files (e.g. static management).

## REST (authoritative shapes)

### GET /api/metrics/dashboard

Response `200`: extended snapshot for the admin dashboard — `StatusPayload` fields plus `http` (active connections, cumulative bytes in/out for this process), `heatmap` (7×24 visit matrix, excludes `/api/*`, `/static/*`, `/assets/*`, and common static file extensions), `cpu`, `memory`, `disk`, `gpu`, `network` (system-level via `systeminformation`; first poll may show 0 B/s until the next sample).

### GET /api/status

Response `200`:

```json
{
  "version": "string",
  "uptimeSeconds": 0,
  "projectCount": 0,
  "timestamp": "ISO-8601"
}
```

### GET /api/server/info

Response `200`:

```json
{
  "version": "string",
  "dataDirectory": "absolute/path",
  "serverConfigPath": "absolute/path/server.json",
  "registryPath": "absolute/path/projects.json",
  "dataDirectoryRelative": "server/data",
  "serverConfigPathRelative": "server/data/server.json",
  "registryPathRelative": "server/data/projects.json",
  "serverConfig": { "schemaVersion": 1, "updatedAt": "ISO-8601", "meta": {} }
}
```

Relative fields are POSIX paths from the **repository root** (for UI); absolute fields remain for programmatic use.

### PATCH /api/server/config

Body: `{ "meta": { "description": "string" } }` (partial merge into `server.json`).

Response `200`: `{ "serverConfig": { ... } }`.

### GET /api/projects

Response `200`: `{ "projects": [ Project ] }`

### POST /api/projects

Body: `{ "name": "string", "type": "static" | "gis" }`

Response `201`: `{ "project": Project }`

`Project`:

```json
{
  "id": "uuid",
  "name": "string",
  "type": "static" | "gis",
  "storagePath": "absolute/path/to/project/root",
  "configPath": "absolute/path/to/project.json",
  "storagePathRelative": "server/data/projects/<uuid>",
  "configPathRelative": "server/data/projects/<uuid>/project.json",
  "settings": { "static": {}, "gis": {} },
  "createdAt": "ISO-8601",
  "updatedAt": "ISO-8601"
}
```

`settings` contains type-specific objects (e.g. `settings.static.defaultDocument`, `settings.gis.notes`).

### GET /api/projects/:id

`404` if missing. Else `200` `{ "project": Project }`.

### PATCH /api/projects/:id

Body: `{ "name?": "string", "settings?": object }` — shallow/deep merge for `settings` per implementation.

`200` `{ "project": Project }`.

### DELETE /api/projects/:id

`204` empty; `404` if missing.

### GET /api/projects/:id/fs

Query `path` (optional, relative path under project root, `/` segments). **Static projects only.**

`200` `{ "path": "relative/posix", "absolutePath": "...", "entries": [{ "name", "kind": "file"|"directory", "size", "mtime" }] }`.

### DELETE /api/projects/:id/fs

Body `{ "path": "relative/to/entry" }`. Deletes file or folder (recursive). **Static only.** `project.json` paths are rejected.

`204` empty.

### POST /api/projects/:id/fs/mkdir

Body `{ "path": "relative/new/folder" }`. **Static only.** `201` `{ "absolutePath": "..." }`.

### POST /api/projects/:id/upload

Multipart fields: `file` (required), `relativeDir` (optional, directory under project root for the upload).

`200` `{ "path": "absolute/path/to/file", "size": 0 }`.

## Static project HTTP

- For `type === "static"`, files are exposed at `GET /static/:projectId/*` mapping to the project root with path traversal blocked.

## SPA

- Non-`/api` GET requests serve `web/dist/` when present; SPA routes include `/admin`, `/admin/static/:id`, `/admin/gis/:id`.

## Errors

```json
{ "error": "message", "code": "OPTIONAL" }
```
