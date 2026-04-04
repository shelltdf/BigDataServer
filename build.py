#!/usr/bin/env python3
"""Install dependencies and build the Vue admin SPA.

On Windows, vendors GDAL (gdaladdo + DLLs + PROJ data) into server/vendor/gdal/ unless present.

  BIGDATA_GDAL_VENDOR=osgeo4w|gisinternals   — 默认 osgeo4w（安装器从 download.osgeo.org 拉包）
  BIGDATA_SKIP_GDAL_DOWNLOAD=1             — skip GDAL vendoring entirely

OSGeo4W 模式（默认）:
  BIGDATA_OSGEO4W_SETUP_URL=…              — 安装程序 URL（默认 osgeo4w/v2/osgeo4w-setup.exe，约 1MB）
  BIGDATA_OSGEO4W_SITE=…                   — 软件源（默认 https://download.osgeo.org/osgeo4w/v2）
  BIGDATA_OSGEO4W_PACKAGES=gdal,proj       — 静默安装包列表
  BIGDATA_OSGEO4W_INSTALL_TIMEOUT=7200      — 安装进程超时（秒）

GISInternals zip 模式（旧）:
  BIGDATA_GDAL_ZIP_URL / BIGDATA_GDAL_ZIP_URLS — 与原先相同

通用网络:
  BIGDATA_NO_CURL=1
  BIGDATA_GDAL_CONNECT_TIMEOUT / BIGDATA_GDAL_MAX_TIME / BIGDATA_GDAL_URLLIB_TIMEOUT

若仍失败：HTTPS_PROXY，或手动安装 OSGeo4W 后运行 server 下 npm run vendor-gdal-copy。
"""

from __future__ import annotations

import os
import shutil
import ssl
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent

# GISInternals stable packages (GDAL + MapServer SDK). Layout: bin/*.dll, bin/gdal/apps/gdaladdo.exe
# Update filenames when https://download.gisinternals.com/release.php lists new builds.
# Multiple entries: same official host, different MSVC runtimes (1929 vs 1944); one may work when another stalls.
DEFAULT_GDAL_ZIP_FALLBACKS: list[str] = [
    "https://download.gisinternals.com/release-1944-x64-gdal-3-12-1-mapserver-8-6-0.zip",  # MSVC 2022 x64
    "https://download.gisinternals.com/release-1929-x64-gdal-3-12-1-mapserver-8-6-0.zip",  # MSVC 2019 x64
]

# OSGeo4W v2 网络安装程序（小文件）；真正 GDAL 包由安装器从 BIGDATA_OSGEO4W_SITE 下载
DEFAULT_OSGEO4W_SETUP_URL = "https://download.osgeo.org/osgeo4w/v2/osgeo4w-setup.exe"


def run(cmd: list[str], cwd: Path) -> None:
    print(f"+ {' '.join(cmd)} (cwd={cwd})", flush=True)
    subprocess.run(cmd, cwd=cwd, check=True)


def _find_zip_root(extracted: Path) -> Path:
    children = [p for p in extracted.iterdir() if p.name != "__MACOSX"]
    if len(children) == 1 and children[0].is_dir():
        return children[0]
    return extracted


def _truthy_env(name: str) -> bool:
    v = os.environ.get(name, "").strip().lower()
    return v in ("1", "true", "yes", "on")


def _gdal_net_timeouts() -> tuple[int, int, int]:
    """connect (curl), max_time (curl, 0 = unlimited), urllib total socket timeout."""
    ct = max(5, int(os.environ.get("BIGDATA_GDAL_CONNECT_TIMEOUT", "120")))
    mt_raw = os.environ.get("BIGDATA_GDAL_MAX_TIME", "0").strip()
    mt = int(mt_raw) if mt_raw else 0
    ut = max(60, int(os.environ.get("BIGDATA_GDAL_URLLIB_TIMEOUT", "7200")))
    return ct, mt, ut


def _get_gdal_zip_sources() -> list[str]:
    multi = os.environ.get("BIGDATA_GDAL_ZIP_URLS", "").strip()
    if multi:
        return [x.strip() for x in multi.split(",") if x.strip()]
    single = os.environ.get("BIGDATA_GDAL_ZIP_URL", "").strip()
    if single:
        return [single]
    return list(DEFAULT_GDAL_ZIP_FALLBACKS)


def _local_zip_if_any(raw: str) -> Path | None:
    """If raw is an existing local .zip path, return it; else None."""
    s = raw.strip().strip('"').strip("'")
    if not s or s.lower().startswith("http://") or s.lower().startswith("https://"):
        return None
    p = Path(s)
    try:
        if p.is_file() and p.suffix.lower() == ".zip":
            return p.resolve()
    except OSError:
        return None
    return None


def _get_gdal_vendor_mode() -> str:
    v = os.environ.get("BIGDATA_GDAL_VENDOR", "osgeo4w").strip().lower()
    if v in ("osgeo4w", "osgeo", "o4w"):
        return "osgeo4w"
    if v in ("gisinternals", "zip", "gis"):
        return "gisinternals"
    raise ValueError(f"BIGDATA_GDAL_VENDOR 应为 osgeo4w 或 gisinternals，当前: {v!r}")


def _osgeo4w_site() -> str:
    return os.environ.get("BIGDATA_OSGEO4W_SITE", "https://download.osgeo.org/osgeo4w/v2").strip().rstrip("/")


def _osgeo4w_packages() -> list[str]:
    raw = os.environ.get("BIGDATA_OSGEO4W_PACKAGES", "gdal,proj").strip()
    return [x.strip() for x in raw.split(",") if x.strip()]


def _materialize_vendor_gdal_from_osgeo(install_root: Path, dest_bin: Path) -> None:
    """将 OSGeo4W 安装目录中的 gdaladdo、DLL、插件与 PROJ 数据复制到 vendor/gdal。"""
    bin_src = install_root / "bin"
    ga = bin_src / "gdaladdo.exe"
    if not ga.is_file():
        raise RuntimeError(f"OSGeo4W 目录中未找到 gdaladdo.exe: {ga}")
    dest_bin.mkdir(parents=True, exist_ok=True)
    n_dll = 0
    for f in bin_src.glob("*.dll"):
        shutil.copy2(f, dest_bin / f.name)
        n_dll += 1
    shutil.copy2(ga, dest_bin / "gdaladdo.exe")
    print(f"  [OSGeo4W] 已复制 {n_dll} 个 DLL 与 gdaladdo.exe → {dest_bin}", flush=True)
    for sub in ("gdalplugins", "gdal-plugins"):
        p = bin_src / sub
        if p.is_dir():
            dst = dest_bin / "gdalplugins"
            dst.mkdir(exist_ok=True)
            np = 0
            for f in p.glob("*.dll"):
                shutil.copy2(f, dst / f.name)
                np += 1
            if np:
                print(f"  [OSGeo4W] 已复制 {np} 个插件 DLL（{sub}）", flush=True)
    proj_src = install_root / "share" / "proj"
    if proj_src.is_dir():
        proj_dst = ROOT / "server" / "vendor" / "gdal" / "share" / "proj"
        proj_dst.parent.mkdir(parents=True, exist_ok=True)
        if proj_dst.exists():
            shutil.rmtree(proj_dst)
        shutil.copytree(proj_src, proj_dst)
        print(f"  [OSGeo4W] 已复制 PROJ 数据 → {proj_dst}", flush=True)


def _run_osgeo4w_setup(setup_exe: Path, install_root: Path) -> None:
    install_root.mkdir(parents=True, exist_ok=True)
    site = _osgeo4w_site()
    pkgs = _osgeo4w_packages()
    cmd: list[str] = [
        str(setup_exe.resolve()),
        "-q",
        "-A",
        "-a",
        "x86_64",
        "-k",
        "-R",
        str(install_root.resolve()),
        "-s",
        site,
    ]
    for p in pkgs:
        cmd.extend(["-P", p])
    to = max(120, int(os.environ.get("BIGDATA_OSGEO4W_INSTALL_TIMEOUT", "7200")))
    print("", flush=True)
    print("  [OSGeo4W] 正在静默安装（需联网下载 gdal 等包，可能数分钟）…", flush=True)
    print(f"  [OSGeo4W] 根目录: {install_root}", flush=True)
    print(f"  [OSGeo4W] 软件源: {site}", flush=True)
    print(f"  [OSGeo4W] 包: {pkgs}", flush=True)
    print(f"+ {' '.join(cmd)}", flush=True)
    r = subprocess.run(cmd, timeout=to)
    if r.returncode != 0:
        raise RuntimeError(
            f"osgeo4w-setup 失败（退出码 {r.returncode}）。"
            "可尝试：以管理员运行 build.py、检查杀毒/代理，或设置 BIGDATA_GDAL_VENDOR=gisinternals 使用 zip 方案。"
        )


def _install_gdal_via_osgeo4w() -> None:
    dest_bin = ROOT / "server" / "vendor" / "gdal" / "bin"
    install_root = ROOT / "server" / "vendor" / "osgeo4w"
    install_root.mkdir(parents=True, exist_ok=True)

    if (install_root / "bin" / "gdaladdo.exe").is_file():
        print("  [OSGeo4W] 已存在安装目录，跳过 osgeo4w-setup，仅同步到 vendor/gdal …", flush=True)
        _materialize_vendor_gdal_from_osgeo(install_root, dest_bin)
        return

    setup_ref = os.environ.get("BIGDATA_OSGEO4W_SETUP_URL", "").strip() or DEFAULT_OSGEO4W_SETUP_URL
    with tempfile.TemporaryDirectory(prefix="bigdata-osgeo-setup-") as td:
        setup_path = Path(td) / "osgeo4w-setup.exe"
        print("", flush=True)
        lp = Path(setup_ref)
        if lp.is_file() and lp.suffix.lower() == ".exe":
            print(f"  [OSGeo4W] 步骤 A：使用本地安装程序: {lp}", flush=True)
            shutil.copy2(lp, setup_path)
        else:
            print("  [OSGeo4W] 步骤 A：下载官方网络安装程序（约 1MB）…", flush=True)
            _download_file(setup_ref, setup_path)
        if not setup_path.is_file() or setup_path.stat().st_size < 50_000:
            raise RuntimeError(f"osgeo4w-setup.exe 无效或过小: {setup_path}")
        _run_osgeo4w_setup(setup_path, install_root)

    _materialize_vendor_gdal_from_osgeo(install_root, dest_bin)


def _install_gdal_via_gisinternals_zip() -> None:
    dest_bin = ROOT / "server" / "vendor" / "gdal" / "bin"
    gdaladdo = dest_bin / "gdaladdo.exe"
    sources = _get_gdal_zip_sources()
    dest_bin.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(prefix="bigdata-gdal-") as tmp:
        zpath = Path(tmp) / "gisinternals-gdal.zip"
        extract_dir = Path(tmp) / "extracted"
        last_err: BaseException | None = None
        got_zip = False
        for idx, src in enumerate(sources):
            print("", flush=True)
            print(f"  ========== GISInternals zip 来源 {idx + 1} / {len(sources)} ==========", flush=True)
            local = _local_zip_if_any(src)
            try:
                if local:
                    print(f"  [本地] 使用已有 zip: {local}", flush=True)
                    shutil.copy2(local, zpath)
                else:
                    _download_file(src, zpath)
                got_zip = True
                break
            except Exception as e:
                last_err = e
                print(f"  [失败] {type(e).__name__}: {e}", flush=True)
                if zpath.exists():
                    try:
                        zpath.unlink()
                    except OSError:
                        pass
                if idx + 1 < len(sources):
                    print("  [状态] 换下一地址…", flush=True)

        if not got_zip:
            raise RuntimeError(
                "无法获取 GISInternals 格式 zip。"
                "可改用默认的 OSGeo4W：不要设置 BIGDATA_GDAL_VENDOR=gisinternals，或设置 BIGDATA_GDAL_ZIP_URL 为本地路径。"
            ) from last_err

        print("Extracting zip...", flush=True)
        with zipfile.ZipFile(zpath, "r") as zf:
            zf.extractall(extract_dir)

        root = _find_zip_root(extract_dir)
        bin_dir = root / "bin"
        if not bin_dir.is_dir():
            raise RuntimeError(f"Unexpected zip layout: missing bin/ under {root}")

        n_dll = 0
        for f in bin_dir.glob("*.dll"):
            shutil.copy2(f, dest_bin / f.name)
            n_dll += 1
        print(f"Copied {n_dll} DLL(s) from bin/", flush=True)

        apps = bin_dir / "gdal" / "apps" / "gdaladdo.exe"
        if not apps.is_file():
            raise RuntimeError(f"gdaladdo.exe not found: {apps}")
        shutil.copy2(apps, gdaladdo)
        print(f"Copied {gdaladdo.name}", flush=True)

        plug_src = bin_dir / "gdal" / "plugins"
        if plug_src.is_dir():
            plug_dst = dest_bin / "gdalplugins"
            plug_dst.mkdir(exist_ok=True)
            n_p = 0
            for f in plug_src.glob("*.dll"):
                shutil.copy2(f, plug_dst / f.name)
                n_p += 1
            print(f"Copied {n_p} GDAL plugin DLL(s) -> bin/gdalplugins/", flush=True)


def _fmt_bytes(n: int) -> str:
    if n >= 1024**3:
        return f"{n / (1024**3):.2f} GiB"
    if n >= 1024**2:
        return f"{n / (1024**2):.2f} MiB"
    if n >= 1024:
        return f"{n / 1024:.1f} KiB"
    return f"{n} B"


def _fmt_speed(bps: float) -> str:
    if bps >= 1024**2:
        return f"{bps / (1024**2):.1f} MiB/s"
    if bps >= 1024:
        return f"{bps / 1024:.1f} KiB/s"
    return f"{bps:.0f} B/s"


def _progress_bar(pct: float, width: int = 26) -> str:
    p = max(0.0, min(100.0, pct))
    filled = int(round((p / 100.0) * width))
    return "[" + ("#" * filled) + ("-" * (width - filled)) + "]"


def _ssl_context_for_download() -> ssl.SSLContext:
    """TLS setup that works better with some CDN / Python 3.12+ OpenSSL combinations."""
    ctx = ssl.create_default_context()
    try:
        ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    except (AttributeError, ValueError):
        pass
    try:
        ctx.options |= ssl.OP_LEGACY_SERVER_CONNECT  # Python 3.12+
    except AttributeError:
        pass
    return ctx


def _download_file_urllib(url: str, dest: Path, context: ssl.SSLContext, read_timeout: int) -> None:
    print("  [状态] 正在连接服务器…", flush=True)
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            ),
            "Accept": "*/*",
            "Connection": "close",
        },
    )
    chunk_size = 256 * 1024
    t0 = time.monotonic()
    last_draw = t0
    with urllib.request.urlopen(req, timeout=read_timeout, context=context) as resp:
        total = int(resp.headers.get("Content-Length") or 0)
        if total > 0:
            print(f"  [状态] 已连接，总大小约 {_fmt_bytes(total)}，开始下载…", flush=True)
        else:
            print("  [状态] 已连接（服务器未提供总大小），开始下载…", flush=True)
        done = 0
        with open(dest, "wb") as out:
            while True:
                chunk = resp.read(chunk_size)
                if not chunk:
                    break
                out.write(chunk)
                done += len(chunk)
                now = time.monotonic()
                if now - last_draw < 0.2:
                    continue
                last_draw = now
                elapsed = now - t0
                speed = done / elapsed if elapsed > 0 else 0.0
                if total > 0:
                    pct = 100.0 * done / total
                    eta_s = (total - done) / speed if speed > 0 else None
                    eta_txt = f"  剩余约 {int(eta_s)}s" if eta_s is not None and eta_s < 86400 else ""
                    line = (
                        f"\r  [进度] {_progress_bar(pct)} {pct:5.1f}%  "
                        f"{_fmt_bytes(done)} / {_fmt_bytes(total)}  "
                        f"{_fmt_speed(speed)}{eta_txt}  "
                    )
                    print(line, end="", flush=True)
                else:
                    print(
                        f"\r  [进度] 已下载 {_fmt_bytes(done)}  {_fmt_speed(speed)}    ",
                        end="",
                        flush=True,
                    )
    elapsed = time.monotonic() - t0
    speed = done / elapsed if elapsed > 0 else 0.0
    if total > 0:
        print(
            f"\r  [进度] {_progress_bar(100.0)} 100.0%  {_fmt_bytes(done)} / {_fmt_bytes(total)}  "
            f"{_fmt_speed(speed)}  用时 {elapsed:.1f}s",
            flush=True,
        )
    else:
        print(
            f"\r  [进度] 完成 {_fmt_bytes(done)}  平均 {_fmt_speed(speed)}  用时 {elapsed:.1f}s    ",
            flush=True,
        )


def _find_curl() -> str | None:
    for name in ("curl", "curl.exe"):
        p = shutil.which(name)
        if p:
            return p
    return None


def _download_file_curl(url: str, dest: Path) -> bool:
    exe = _find_curl()
    if not exe:
        return False
    dest.parent.mkdir(parents=True, exist_ok=True)
    ct, mt, _ut = _gdal_net_timeouts()
    # 不使用 -s，以便 --progress-bar 在 stderr 输出进度；-f 失败即停，-L 跟随重定向
    cmd = [
        exe,
        "-fL",
        "--show-error",
        "--progress-bar",
        "--retry",
        "3",
        "--connect-timeout",
        str(ct),
        "--max-time",
        str(mt) if mt > 0 else "0",
        "-o",
        str(dest),
        url,
    ]
    print("  [状态] 使用 curl 下载（下方为 curl 自带进度条）…", flush=True)
    print(f"+ curl … -o {dest.name} <url>", flush=True)
    r = subprocess.run(cmd, stderr=sys.stderr)
    if r.returncode != 0:
        print(f"\n  [状态] curl 失败，退出码 {r.returncode}", flush=True)
        return False
    ok = dest.is_file() and dest.stat().st_size > 0
    if ok:
        sz = dest.stat().st_size
        print(f"  [状态] curl 下载完成，{_fmt_bytes(sz)} → {dest}", flush=True)
    return ok


def _download_file_powershell(url: str, dest: Path, timeout_sec: int) -> bool:
    dest.parent.mkdir(parents=True, exist_ok=True)
    # 显示 PowerShell 进度条（控制台需支持；子进程下部分环境仍可能无条形图）
    url_ps = str(url).replace("'", "''")
    dest_ps = str(dest).replace("'", "''")
    to = max(60, int(timeout_sec))
    ps = (
        "$ProgressPreference='Continue'; "
        "Write-Host '[状态] PowerShell Invoke-WebRequest 下载中…'; "
        f"Invoke-WebRequest -Uri '{url_ps}' -OutFile '{dest_ps}' -UseBasicParsing -TimeoutSec {to}"
    )
    cmd = [
        "powershell",
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        ps,
    ]
    print("  [状态] 使用 PowerShell 下载（若终端支持会显示进度）…", flush=True)
    r = subprocess.run(cmd)
    if r.returncode != 0:
        print(f"  [状态] PowerShell 失败，退出码 {r.returncode}", flush=True)
        return False
    ok = dest.is_file() and dest.stat().st_size > 0
    if ok:
        print(f"  [状态] PowerShell 下载完成，{_fmt_bytes(dest.stat().st_size)} → {dest}", flush=True)
    return ok


def _download_file(url: str, dest: Path) -> None:
    _ct, _mt, urllib_timeout = _gdal_net_timeouts()
    print(f"  [网络] 超时设置: urllib={urllib_timeout}s, curl 连接={_ct}s, curl 总时长={'不限' if _mt <= 0 else str(_mt) + 's'}", flush=True)
    print("", flush=True)
    print("  ═══════════════════════════════════════════════════════════════", flush=True)
    print("  GDAL 离线包下载", flush=True)
    print(f"  URL  →  {url}", flush=True)
    print(f"  保存 →  {dest}", flush=True)
    print("  （体积可能超过 100 MiB，请耐心等待）", flush=True)
    print("  ═══════════════════════════════════════════════════════════════", flush=True)

    # Windows: prefer curl (Schannel) — avoids Python/OpenSSL TLS quirks (e.g. SSLEOFError on some hosts).
    if sys.platform == "win32" and not _truthy_env("BIGDATA_NO_CURL"):
        print("\n  ▶ 步骤 1/3：优先尝试 curl.exe（系统 SSL）\n", flush=True)
        if _download_file_curl(url, dest):
            print("\n  [状态] 下载成功（curl）。\n", flush=True)
            return
        print("\n  ▶ 步骤 2/3：Python urllib（终端进度条）\n", flush=True)
    else:
        print("\n  ▶ Python urllib 下载（终端进度条，最多 5 次）\n", flush=True)

    ctx = _ssl_context_for_download()
    last: BaseException | None = None
    for attempt in range(1, 6):
        try:
            if dest.exists():
                dest.unlink()
            print(f"\n  ▶ urllib 第 {attempt}/5 次\n", flush=True)
            _download_file_urllib(url, dest, ctx, urllib_timeout)
            print("\n  [状态] 下载成功（urllib）。\n", flush=True)
            return
        except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, OSError, ssl.SSLError) as e:
            last = e
            print(f"\n  [状态] urllib 第 {attempt}/5 次失败: {e!r}", flush=True)
            if attempt < 5:
                w = min(2**attempt, 20)
                print(f"  [状态] {w}s 后重试…", flush=True)
                time.sleep(w)

    print("\n  ▶ 步骤 3/3：回退 PowerShell Invoke-WebRequest\n", flush=True)
    if _download_file_powershell(url, dest, urllib_timeout):
        print("\n  [状态] 下载成功（PowerShell）。\n", flush=True)
        return

    if sys.platform == "win32" and not _truthy_env("BIGDATA_NO_CURL"):
        print("\n  ▶ 再次尝试 curl（urllib 全部失败后）\n", flush=True)
        if _download_file_curl(url, dest):
            print("\n  [状态] 下载成功（curl）。\n", flush=True)
            return

    raise RuntimeError(f"GDAL zip download failed (urllib + curl + PowerShell). Last error: {last!r}") from last


def install_vendor_gdal_windows() -> None:
    if _truthy_env("BIGDATA_SKIP_GDAL_DOWNLOAD"):
        print("Skip GDAL vendor download (BIGDATA_SKIP_GDAL_DOWNLOAD).", flush=True)
        return
    if sys.platform != "win32":
        print(
            "Skip GDAL auto-download (only implemented for Windows). "
            "On Linux/macOS install gdal-bin or set GIS_GDAL_ADDO.",
            flush=True,
        )
        return

    dest_bin = ROOT / "server" / "vendor" / "gdal" / "bin"
    gdaladdo = dest_bin / "gdaladdo.exe"
    if gdaladdo.is_file():
        print(f"GDAL already present, skip download: {gdaladdo}", flush=True)
        return

    mode = _get_gdal_vendor_mode()
    print(f"  [GDAL] 安装方式: {mode}（BIGDATA_GDAL_VENDOR）", flush=True)
    if mode == "osgeo4w":
        _install_gdal_via_osgeo4w()
    else:
        _install_gdal_via_gisinternals_zip()

    if not gdaladdo.is_file():
        raise RuntimeError("GDAL 安装流程结束但仍未找到 server/vendor/gdal/bin/gdaladdo.exe")

    # Smoke test (optional; missing VC++ runtime may still fail at runtime)
    try:
        r = subprocess.run(
            [str(gdaladdo), "--version"],
            cwd=str(dest_bin),
            capture_output=True,
            text=True,
            timeout=60,
        )
        if r.returncode == 0:
            print(f"gdaladdo --version: {r.stdout.strip() or r.stderr.strip()}", flush=True)
        else:
            print(
                f"Warning: gdaladdo --version exited {r.returncode}. "
                f"Install MSVC runtime if needed. stderr: {r.stderr[:500]!r}",
                flush=True,
            )
    except OSError as e:
        print(f"Warning: could not run gdaladdo --version: {e}", flush=True)


def main() -> int:
    npm = "npm.cmd" if sys.platform == "win32" else "npm"
    run([npm, "install"], ROOT / "server")
    run([npm, "install"], ROOT / "web")
    # After npm succeeds: large download only when needed (Windows, no bundled gdaladdo yet)
    install_vendor_gdal_windows()
    run([npm, "run", "build"], ROOT / "web")
    print("Build OK: web/dist and server/node_modules ready.", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
