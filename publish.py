#!/usr/bin/env python3
"""Produce distributable artifacts: web dist + server package."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def main() -> int:
    subprocess.run([sys.executable, str(ROOT / "build.py")], cwd=ROOT, check=True)
    print("Publish bundle:", flush=True)
    print(f"  - {ROOT / 'web' / 'dist'}", flush=True)
    print(f"  - run: cd server && npm start  (with PORT env optional)", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
