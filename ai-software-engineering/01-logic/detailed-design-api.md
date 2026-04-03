# Detailed design — REST API

## Status codes

- `200` success for GET/PATCH with body.
- `201` success for POST create.
- `204` success for DELETE with no body.
- `400` validation (missing name, bad type).
- `404` unknown project id.
- `500` unexpected server failure.

## Validation

- `name`: non-empty string after trim.
- `type`: one of allowed enums.

## Upload

- `Content-Type: multipart/form-data`, field name `file` (MVP single file per request).

## CORS

- For MVP, allow configurable origin or `*` for LAN demos; production should restrict (ops doc).
