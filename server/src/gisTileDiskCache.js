const path = require('path');
const fs = require('fs/promises');
const projectFs = require('./projectFs');

/**
 * 统一 WebMercator XYZ 切片缓存（TMS 请求会先换算成 XYZ y，与此处一致）。
 * 相对项目根：gis/tile-cache/mercator/{z}/{x}/{y}.png
 */
function mercatorTileRelPath(z, x, y) {
  return path.posix.join('gis', 'tile-cache', 'mercator', String(z), String(x), `${y}.png`);
}

/**
 * @param {string} projectRootAbs
 * @param {number} z
 * @param {number} x
 * @param {number} y xyz y
 * @returns {string | null}
 */
function mercatorTileAbsPath(projectRootAbs, z, x, y) {
  return projectFs.safeResolveUnder(projectRootAbs, mercatorTileRelPath(z, x, y));
}

/**
 * @param {string} projectRootAbs
 * @param {number} z
 * @param {number} x
 * @param {number} y
 * @returns {Promise<Buffer | null>}
 */
async function readMercatorTile(projectRootAbs, z, x, y) {
  const abs = mercatorTileAbsPath(projectRootAbs, z, x, y);
  if (!abs) return null;
  try {
    return await fs.readFile(abs);
  } catch {
    return null;
  }
}

/**
 * @param {string} projectRootAbs
 * @param {number} z
 * @param {number} x
 * @param {number} y
 * @param {Buffer} buf
 */
async function writeMercatorTile(projectRootAbs, z, x, y, buf) {
  const abs = mercatorTileAbsPath(projectRootAbs, z, x, y);
  if (!abs) throw new Error('invalid tile path');
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, buf);
}

/**
 * z/x/y 合法性（与 HTTP 路由一致）
 */
function validateTileCoords(z, x, y) {
  const zu = Number(z);
  const xu = Number(x);
  const yu = Number(y);
  if (!Number.isInteger(zu) || zu < 0 || zu > 22) return null;
  const n = 2 ** zu;
  if (!Number.isInteger(xu) || xu < 0 || xu >= n || !Number.isInteger(yu) || yu < 0 || yu >= n) {
    return null;
  }
  return { z: zu, x: xu, y: yu, n };
}

/**
 * 枚举某 zoom 下所有 x,y（用于预热）
 * @param {number} z
 * @returns {Generator<[number, number]>}
 */
function* iterTilesAtZ(z) {
  const n = 2 ** z;
  for (let x = 0; x < n; x += 1) {
    for (let y = 0; y < n; y += 1) {
      yield [x, y];
    }
  }
}

/**
 * @param {number} minZ
 * @param {number} maxZ
 * @returns {number} 瓦片总数
 */
function countTilesInRange(minZ, maxZ) {
  let t = 0;
  for (let z = minZ; z <= maxZ; z += 1) {
    const n = 2 ** z;
    t += n * n;
  }
  return t;
}

module.exports = {
  mercatorTileRelPath,
  readMercatorTile,
  writeMercatorTile,
  validateTileCoords,
  iterTilesAtZ,
  countTilesInRange,
};
