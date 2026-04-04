const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

/**
 * 与仓库一同发布的 GDAL：server/vendor/gdal/bin/gdaladdo(.exe)。
 * 将 gdaladdo 与同目录依赖 DLL（Windows）放入该目录即可，无需系统 PATH。
 * 优先级：GIS_GDAL_ADDO / GDALADDO → 自带目录存在则用之 → PATH 中的 gdaladdo
 */
function getBundledGdalAddoPath() {
  const binDir = path.join(__dirname, '..', 'vendor', 'gdal', 'bin');
  const name = process.platform === 'win32' ? 'gdaladdo.exe' : 'gdaladdo';
  const full = path.join(binDir, name);
  try {
    if (fs.existsSync(full)) return full;
  } catch {
    /* ignore */
  }
  return null;
}

/**
 * gdaladdo 可执行文件路径。
 * 例：`C:\\OSGeo4W\\bin\\gdaladdo.exe` 或自带 `…/server/vendor/gdal/bin/gdaladdo.exe`
 */
function getGdalAddoCmd() {
  const p = process.env.GIS_GDAL_ADDO || process.env.GDALADDO;
  if (p && String(p).trim()) return String(p).trim();
  const bundled = getBundledGdalAddoPath();
  if (bundled) return bundled;
  return 'gdaladdo';
}

/**
 * @param {string} cmd
 * @returns {import('child_process').SpawnOptions}
 */
function getSpawnOptionsForGdal(cmd) {
  const opts = { stdio: ['ignore', 'pipe', 'pipe'] };
  if (!cmd || cmd === 'gdaladdo') return opts;
  if (!path.isAbsolute(cmd)) return opts;
  const dir = path.dirname(cmd);
  try {
    if (fs.existsSync(dir)) opts.cwd = dir;
  } catch {
    /* ignore */
  }
  const env = { ...process.env };
  let changed = false;
  if (process.platform === 'win32') {
    const projData = path.join(dir, '..', 'share', 'proj');
    try {
      if (fs.existsSync(projData)) {
        env.PROJ_LIB = projData;
        changed = true;
      }
    } catch {
      /* ignore */
    }
    const plugins = path.join(dir, 'gdalplugins');
    try {
      if (fs.existsSync(plugins)) {
        env.GDAL_DRIVER_PATH = plugins;
        changed = true;
      }
    } catch {
      /* ignore */
    }
  } else {
    const libDir = path.join(dir, '..', 'lib');
    try {
      if (fs.existsSync(libDir)) {
        const lp = process.env.LD_LIBRARY_PATH || '';
        env.LD_LIBRARY_PATH = lp ? `${libDir}:${lp}` : libDir;
        changed = true;
      }
    } catch {
      /* ignore */
    }
  }
  if (changed) opts.env = env;
  return opts;
}

/** gdaladdo 生成 overview 的采样级别 */
const PYRAMID_LEVELS = ['2', '4', '8', '16', '32', '64'];

/**
 * @param {string} absPath
 * @returns {string[]}
 */
function gdaladdoPyramidArgs(absPath) {
  const core = ['-r', 'average', absPath, ...PYRAMID_LEVELS];
  // 默认不加 -progress（与历史行为一致）；部分 GDAL 会因未知参数直接失败。
  // 需要更多日志时可设 GIS_GDALADDO_PROGRESS=1
  const want =
    process.env.GIS_GDALADDO_PROGRESS === '1' || process.env.GIS_GDALADDO_PROGRESS === 'true';
  if (want) {
    return ['-progress', ...core];
  }
  return core;
}

/**
 * @param {string} cmd
 * @param {string[]} args
 * @returns {Promise<{ stdout: string; stderr: string }>}
 */
function runCmd(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, getSpawnOptionsForGdal(cmd));
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d;
    });
    child.stderr.on('data', (d) => {
      stderr += d;
    });
    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else {
        const err = new Error((stderr || stdout || `exit ${code}`).trim() || `gdaladdo failed (${code})`);
        err.code = 'GDAL_FAILED';
        err.stderr = stderr;
        reject(err);
      }
    });
  });
}

/** @type {{ cmd: string; ok: boolean } | null} */
let gdalAddoChecked = null;

async function isGdalAddoAvailable() {
  const cmd = getGdalAddoCmd();
  if (gdalAddoChecked && gdalAddoChecked.cmd === cmd) return gdalAddoChecked.ok;
  try {
    await runCmd(cmd, ['--version']);
    gdalAddoChecked = { cmd, ok: true };
  } catch {
    gdalAddoChecked = { cmd, ok: false };
  }
  return gdalAddoChecked.ok;
}

/**
 * 为 GeoTIFF 生成内部金字塔（overview），需本机 PATH 中有 gdaladdo。
 * @param {string} absPath
 */
async function generatePyramid(absPath) {
  const ok = await isGdalAddoAvailable();
  if (!ok) {
    const err = new Error(
      'gdaladdo not found: install GDAL (e.g. OSGeo4W on Windows), copy gdaladdo(.exe)+DLLs into server/vendor/gdal/bin/, add OSGeo bin to PATH, or set GIS_GDAL_ADDO'
    );
    err.code = 'GDAL_MISSING';
    throw err;
  }
  await runCmd(getGdalAddoCmd(), gdaladdoPyramidArgs(absPath));
}

/**
 * 流式生成金字塔：将 gdaladdo 的 stdout/stderr 按行回调（用于 SSE）。
 * @param {string} absPath
 * @param {(ev: { type: 'log'; channel: 'stdout' | 'stderr'; line: string }) => void} onEvent
 * @param {import('http').IncomingMessage} [httpReq] 若传入，在客户端断开时终止子进程
 * @returns {Promise<void>}
 */
async function generatePyramidWithProgress(absPath, onEvent, httpReq) {
  const ok = await isGdalAddoAvailable();
  if (!ok) {
    const err = new Error(
      'gdaladdo not found: install GDAL (e.g. OSGeo4W on Windows), copy gdaladdo(.exe)+DLLs into server/vendor/gdal/bin/, add OSGeo bin to PATH, or set GIS_GDAL_ADDO'
    );
    err.code = 'GDAL_MISSING';
    throw err;
  }
  const cmd = getGdalAddoCmd();
  const args = gdaladdoPyramidArgs(absPath);
  await new Promise((resolve, reject) => {
    const child = spawn(cmd, args, getSpawnOptionsForGdal(cmd));
    let outBuf = '';
    let errBuf = '';
    const onCloseReq = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        /* ignore */
      }
    };
    if (httpReq) {
      httpReq.once('close', onCloseReq);
    }
    /** @param {string} buf @param {'stdout'|'stderr'} channel @param {string} chunk */
    function pushChunk(buf, channel, chunk) {
      let s = buf + chunk;
      for (;;) {
        const i = s.indexOf('\n');
        if (i < 0) return s;
        let line = s.slice(0, i);
        s = s.slice(i + 1);
        if (line.endsWith('\r')) line = line.slice(0, -1);
        onEvent({ type: 'log', channel, line });
      }
    }
    child.stdout.on('data', (d) => {
      outBuf = pushChunk(outBuf, 'stdout', d.toString());
    });
    child.stderr.on('data', (d) => {
      errBuf = pushChunk(errBuf, 'stderr', d.toString());
    });
    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (httpReq) httpReq.removeListener('close', onCloseReq);
      if (outBuf.length) {
        let line = outBuf.replace(/\r$/, '');
        onEvent({ type: 'log', channel: 'stdout', line });
      }
      if (errBuf.length) {
        let line = errBuf.replace(/\r$/, '');
        onEvent({ type: 'log', channel: 'stderr', line });
      }
      if (code === 0) resolve();
      else {
        const err = new Error(`gdaladdo exited with ${code}`);
        err.code = 'GDAL_FAILED';
        reject(err);
      }
    });
  });
}

/**
 * 删除 GeoTIFF 内部金字塔。
 * @param {string} absPath
 */
async function deletePyramid(absPath) {
  const ok = await isGdalAddoAvailable();
  if (!ok) {
    const err = new Error(
      'gdaladdo not found: install GDAL (e.g. OSGeo4W on Windows), copy gdaladdo(.exe)+DLLs into server/vendor/gdal/bin/, add OSGeo bin to PATH, or set GIS_GDAL_ADDO'
    );
    err.code = 'GDAL_MISSING';
    throw err;
  }
  await runCmd(getGdalAddoCmd(), ['-clean', absPath]);
}

module.exports = {
  getGdalAddoCmd,
  getBundledGdalAddoPath,
  isGdalAddoAvailable,
  generatePyramid,
  generatePyramidWithProgress,
  deletePyramid,
  runCmd,
};
