# Detailed design — dashboard

## Goal

Display server health and navigation to management without requiring authentication in MVP.

## Data source

- Client calls `GET /api/status` on load (and may poll every N seconds).
- Response includes: `version`, `uptimeSeconds`, `projectCount`, `timestamp`.

## UI behavior

- Render metrics in cards or a simple grid.
- Top-right **Management** button uses client router to `/admin`.
- If API fails, show error state and retry.

## Sequence (mermaid)

```mermaid
sequenceDiagram
  participant B as Browser
  participant API as GET /api/status
  B->>API: fetch
  API-->>B: 200 JSON
  B->>B: render dashboard
```
