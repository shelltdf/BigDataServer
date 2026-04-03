# BigDataServer — product design

## Vision

BigDataServer is a single-process HTTP server that exposes a browser-based **server management** experience. Operators inspect overall health on a **dashboard**, then open **project management** to configure isolated workloads. Each **project** is the unit of management; types include **HTTP static file service** and **GIS service** (extensible). Every project receives a dedicated **local storage directory** for user uploads and runtime data.

## Personas

- **Operator**: installs the server, opens the web UI, monitors status, creates and configures projects, uploads or manages data per project.

## Primary journeys

1. **Dashboard**: Open the home URL. See server status (uptime, version, resource hints, project count). Use the top-right **Management** control to navigate to administration.
2. **Project administration**: List projects, create with a name and type, edit metadata, delete. Per-project storage is created automatically; uploads go into that space according to project type rules.
3. **Static project**: Files under the project directory are served under a configurable URL prefix (MVP: fixed convention documented in ops).
4. **GIS project**: Reserved type for geospatial pipelines; MVP may expose placeholder endpoints and the same storage layout until GIS pipelines are implemented.

## UI shell (browser)

- **Home / Dashboard**: Cards or panels for server identity, uptime, API reachability, and summary counts.
- **Management**: Separate route; table or list of projects with type badges; actions: create, edit, delete; link or panel for upload entry point per project when applicable.
- Navigation: **Management** button at top-right on dashboard to enter admin; consistent back link or header to return to dashboard.

## Out of scope (initial MVP)

- Multi-user authentication and RBAC (may be added later).
- Clustering and multi-node replication.
