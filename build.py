#!/usr/bin/env python3
"""Install dependencies and build the Vue admin SPA."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def run(cmd: list[str], cwd: Path) -> None:
    print(f"+ {' '.join(cmd)} (cwd={cwd})", flush=True)
    subprocess.run(cmd, cwd=cwd, check=True)


def main() -> int:
    npm = "npm.cmd" if sys.platform == "win32" else "npm"
    run([npm, "install"], ROOT / "server")
    run([npm, "install"], ROOT / "web")
    run([npm, "run", "build"], ROOT / "web")
    print("Build OK: web/dist and server/node_modules ready.", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
