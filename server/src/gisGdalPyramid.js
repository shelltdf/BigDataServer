const { spawn } = require('child_process');

/**
 * gdaladdo 可执行文件：优先环境变量 GIS_GDAL_ADDO / GDALADDO（绝对路径，适合 Windows 未加入 PATH 时），否则在 PATH 中查找 `gdaladdo`。
 * 例：`C:\\OSGeo4W\\bin\\gdaladdo.exe`
 */
function getGdalAddoCmd() {
  const p = process.env.GIS_GDAL_ADDO || process.env.GDALADDO;
  if (p && String(p).trim()) return String(p).trim();
  return 'gdaladdo';
}

/**
 * @param {string} cmd
 * @param {string[]} args
 * @returns {Promise<{ stdout: string; stderr: string }>}
 */
function runCmd(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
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
      'gdaladdo not found: install GDAL (e.g. OSGeo4W on Windows), add to PATH, or set GIS_GDAL_ADDO to the full path of gdaladdo(.exe)'
    );
    err.code = 'GDAL_MISSING';
    throw err;
  }
  await runCmd(getGdalAddoCmd(), ['-r', 'average', absPath, '2', '4', '8', '16', '32', '64']);
}

/**
 * 删除 GeoTIFF 内部金字塔。
 * @param {string} absPath
 */
async function deletePyramid(absPath) {
  const ok = await isGdalAddoAvailable();
  if (!ok) {
    const err = new Error(
      'gdaladdo not found: install GDAL (e.g. OSGeo4W on Windows), add to PATH, or set GIS_GDAL_ADDO to the full path of gdaladdo(.exe)'
    );
    err.code = 'GDAL_MISSING';
    throw err;
  }
  await runCmd(getGdalAddoCmd(), ['-clean', absPath]);
}

module.exports = {
  getGdalAddoCmd,
  isGdalAddoAvailable,
  generatePyramid,
  deletePyramid,
  runCmd,
};
