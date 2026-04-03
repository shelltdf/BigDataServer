#!/usr/bin/env python3
"""Development: API server on :3000 and Vite dev server on :5173 (proxy to API)."""

from __future__ import annotations

import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def main() -> int:
    npm = "npm.cmd" if sys.platform == "win32" else "npm"
    if not (ROOT / "server" / "node_modules").is_dir():
        subprocess.run([npm, "install"], cwd=ROOT / "server", check=True)
    if not (ROOT / "web" / "node_modules").is_dir():
        subprocess.run([npm, "install"], cwd=ROOT / "web", check=True)
    env = {**os.environ, "PORT": "3000"}
    server_cmd = [npm, "start"]
    print(f"+ {' '.join(server_cmd)} (cwd={ROOT / 'server'})", flush=True)
    proc = subprocess.Popen(server_cmd, cwd=ROOT / "server", env=env)
    time.sleep(1.5)
    web_cmd = [npm, "run", "dev"]
    print(f"+ {' '.join(web_cmd)} (cwd={ROOT / 'web'})", flush=True)
    try:
        subprocess.run(web_cmd, cwd=ROOT / "web", check=True)
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=8)
        except subprocess.TimeoutExpired:
            proc.kill()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
