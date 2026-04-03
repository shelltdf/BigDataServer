# User manual — BigDataServer

## Prerequisites

- Node.js 18+ installed on the host.

## Start server

From repository root:

```bash
python run.py
```

Or manually: build the web app, then start the server (see developer manual).

## Use the UI

1. Open `http://localhost:3000` (or the port printed in the console).
2. Dashboard shows server status.
3. Click **Management** (top right) to manage projects: create **static** or **GIS** projects, upload files into project storage.

## Data location

Project files live under `server/data/projects/` on the server machine. Back up this directory to preserve data.
