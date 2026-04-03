#!/usr/bin/env python3
"""Smoke tests: server registry unit tests via npm test."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def main() -> int:
    npm = "npm.cmd" if sys.platform == "win32" else "npm"
    cmd = [npm, "test"]
    print(f"+ {' '.join(cmd)} (cwd={ROOT / 'server'})", flush=True)
    subprocess.run(cmd, cwd=ROOT / "server", check=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
