# Detailed design — projects

## Lifecycle

1. **Create**: Client sends `POST /api/projects` with `name` and `type`. Server generates `id`, creates `data/projects/<id>/` and `uploads/` subdirectory, appends registry entry.
2. **List**: `GET /api/projects` returns all records (MVP: full list).
3. **Update**: `PATCH /api/projects/:id` allows renaming; updates `updatedAt`.
4. **Delete**: `DELETE` removes registry entry and deletes directory tree (best-effort).
5. **Upload**: `POST` multipart to `uploads/` with original filename; collisions may overwrite (MVP).

## Types

- `static`: static file HTTP exposure enabled (see server spec for URL prefix).
- `gis`: same storage layout; GIS-specific HTTP behavior may be stubbed.

## Invariants

- Project ids are opaque strings (UUID v4 recommended).
- Path traversal in upload and static serving must be rejected.
