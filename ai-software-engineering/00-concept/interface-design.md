# BigDataServer — interface design (programmatic only)

All browser UI behavior belongs in `product-design.md` / logic UI detailed design; this file covers **HTTP REST** only.

## Conventions

- **Base URL**: `/api`
- **JSON** request and response bodies unless noted.
- **Errors**: JSON `{ "error": string, "code?": string }` with appropriate HTTP status.

## Endpoints (MVP)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/status` | Server status for dashboard |
| GET | `/api/server/info` | Data directory and `server.json` path + config payload |
| PATCH | `/api/server/config` | Merge into global `server.json` (e.g. `meta`) |
| GET | `/api/projects` | List projects (absolute paths + settings) |
| POST | `/api/projects` | Create project `{ name, type }` |
| GET | `/api/projects/:id` | Project detail |
| PATCH | `/api/projects/:id` | Update `{ name?, settings? }` (per-type settings in `project.json`) |
| DELETE | `/api/projects/:id` | Delete project and storage |
| POST | `/api/projects/:id/upload` | Multipart file upload (optional; e.g. static management page) |

## Project types

- `static`, `gis` — validated on create; extensible later.
