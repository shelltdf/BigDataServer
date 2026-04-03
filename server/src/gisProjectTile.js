/**
 * 将 GIS 项目当前图层列表合成为 WebMercator 256×256 PNG（XYZ 切片）。
 * - source=osm：拉取 OSM 同源瓦片作为该层内容
 * - source=geotiff：用 geotiff 按瓦片范围裁切并重采样（EPSG:4326 / EPSG:3857）
 * - source=shp：暂不渲染（跳过）
 */

const fs = require('fs/promises');
const { fromFile } = require('geotiff');
const { PNG } = require('pngjs');
const projectFs = require('./projectFs');
const { runWithGeotiffLzwWarnSuppressed } = require('./geotiffWarnSuppress');

const TILE = 256;

/** @type {Map<string, Promise<import('geotiff').GeoTIFF>>} */
const tiffOpen = new Map();

function getTiff(absPath) {
  if (!tiffOpen.has(absPath)) {
    tiffOpen.set(absPath, fromFile(absPath));
  }
  return tiffOpen.get(absPath);
}

/** XYZ 瓦片四角经纬度范围 [west, south, east, north]（WGS84 度） */
function tileBoundsLonLat(z, x, y) {
  const n = 2 ** z;
  const west = (x / n) * 360 - 180;
  const east = ((x + 1) / n) * 360 - 180;
  const north = tile2lat(y, z);
  const south = tile2lat(y + 1, z);
  return { west, south, east, north };
}

function tile2lat(y, z) {
  const n = 2 ** z;
  const pi = Math.PI;
  return Math.atan(Math.sinh(pi * (1 - (2 * y) / n))) * (180 / pi);
}

/** WebMercator EPSG:3857 瓦片范围 [minX, minY, maxX, maxY]（米） */
function tileBounds3857(z, x, y) {
  const n = 2 ** z;
  const world = 20037508.34;
  const size = (2 * world) / n;
  const minX = -world + x * size;
  const maxX = minX + size;
  const maxY = world - y * size;
  const minY = maxY - size;
  return [minX, minY, maxX, maxY];
}

/**
 * Porter-Duff source-over，直线 RGBA
 * @param {Uint8Array} dst 256×256×4
 * @param {Uint8Array} src 256×256×4
 */
function blendOver(dst, src) {
  for (let i = 0; i < dst.length; i += 4) {
    const sa = src[i + 3] / 255;
    if (sa <= 0) continue;
    const da = dst[i + 3] / 255;
    const outA = sa + da * (1 - sa);
    if (outA <= 0) {
      dst[i] = 0;
      dst[i + 1] = 0;
      dst[i + 2] = 0;
      dst[i + 3] = 0;
      continue;
    }
    const inv = 1 - sa;
    dst[i] = Math.round((src[i] * sa + dst[i] * da * inv) / outA);
    dst[i + 1] = Math.round((src[i + 1] * sa + dst[i + 1] * da * inv) / outA);
    dst[i + 2] = Math.round((src[i + 2] * sa + dst[i + 2] * da * inv) / outA);
    dst[i + 3] = Math.round(outA * 255);
  }
}

function clampByte(v) {
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return v | 0;
}

/**
 * @param {number} v
 * @param {ArrayConstructor} Ctor
 */
function sampleToByte(v, Ctor) {
  if (Ctor === Uint16Array) return clampByte(v >> 8);
  if (Ctor === Float32Array || Ctor === Float64Array) {
    const x = v <= 1 && v >= 0 ? v * 255 : v;
    return clampByte(Math.round(x));
  }
  return clampByte(v);
}

/**
 * @param {import('geotiff').TypedArray} data interleaved samples
 * @param {number} width
 * @param {number} height
 * @param {number} samplesPerPixel
 */
function interleavedToRgba(data, width, height, samplesPerPixel) {
  const out = new Uint8Array(width * height * 4);
  const px = width * height;
  const Ctor = data.constructor;
  if (samplesPerPixel === 4) {
    for (let p = 0; p < px; p += 1) {
      const j = p * 4;
      out[j] = sampleToByte(data[j], Ctor);
      out[j + 1] = sampleToByte(data[j + 1], Ctor);
      out[j + 2] = sampleToByte(data[j + 2], Ctor);
      out[j + 3] = sampleToByte(data[j + 3], Ctor);
    }
    return out;
  }
  if (samplesPerPixel === 3) {
    for (let p = 0; p < px; p += 1) {
      const j = p * 3;
      const o = p * 4;
      out[o] = sampleToByte(data[j], Ctor);
      out[o + 1] = sampleToByte(data[j + 1], Ctor);
      out[o + 2] = sampleToByte(data[j + 2], Ctor);
      out[o + 3] = 255;
    }
    return out;
  }
  if (samplesPerPixel === 1) {
    for (let p = 0; p < px; p += 1) {
      const v = sampleToByte(data[p], Ctor);
      const o = p * 4;
      out[o] = v;
      out[o + 1] = v;
      out[o + 2] = v;
      out[o + 3] = 255;
    }
    return out;
  }
  return null;
}

/**
 * @param {string} absPath
 * @param {{ uploadMeta?: { gis?: { epsg?: number | null } } }} layer
 * @param {number} z
 * @param {number} x
 * @param {number} y
 * @returns {Promise<Uint8Array | null>} RGBA 256×256
 */
async function renderGeoTiffLayerTile(absPath, layer, z, x, y) {
  const epsg = layer.uploadMeta?.gis?.epsg;
  const e = epsg != null ? Number(epsg) : NaN;
  if (!Number.isFinite(e) || (e !== 4326 && e !== 3857)) {
    return null;
  }

  let bbox;
  if (e === 4326) {
    const b = tileBoundsLonLat(z, x, y);
    bbox = [b.west, b.south, b.east, b.north];
  } else {
    bbox = tileBounds3857(z, x, y);
  }

  try {
    const tiff = await getTiff(absPath);
    const raster = await runWithGeotiffLzwWarnSuppressed(() =>
      tiff.readRasters({
        bbox,
        width: TILE,
        height: TILE,
        interleave: true,
        resampleMethod: 'bilinear',
      })
    );
    const data = raster;
    const w = raster.width || TILE;
    const h = raster.height || TILE;
    const spp = data.length / (w * h);
    if (!Number.isInteger(spp) || spp < 1 || spp > 4) {
      return null;
    }
    const rgba = interleavedToRgba(data, w, h, spp);
    if (!rgba || w !== TILE || h !== TILE) {
      return null;
    }
    return rgba;
  } catch {
    return null;
  }
}

/**
 * PNG 缓冲区 → RGBA 256×256（缩放则最近邻缩到 TILE）
 * @param {Buffer} pngBuf
 */
function pngBufferToRgba256(pngBuf) {
  const png = PNG.sync.read(pngBuf);
  const { width, height, data } = png;
  if (width === TILE && height === TILE) {
    return new Uint8Array(data);
  }
  const src = new Uint8Array(data);
  const out = new Uint8Array(TILE * TILE * 4);
  for (let ty = 0; ty < TILE; ty += 1) {
    for (let tx = 0; tx < TILE; tx += 1) {
      const sx = Math.min(width - 1, Math.floor((tx * width) / TILE));
      const sy = Math.min(height - 1, Math.floor((ty * height) / TILE));
      const si = (sy * width + sx) * 4;
      const oi = (ty * TILE + tx) * 4;
      out[oi] = src[si];
      out[oi + 1] = src[si + 1];
      out[oi + 2] = src[si + 2];
      out[oi + 3] = src[si + 3];
    }
  }
  return out;
}

/**
 * @param {object} project registry project
 * @param {string} projectRootAbs 项目根目录绝对路径
 * @param {number} z
 * @param {number} x
 * @param {number} y
 * @param {() => Promise<Buffer>} fetchOsmPng 返回 OSM 等 256 PNG
 * @returns {Promise<{ buffer: Buffer; timings: { osmMs: number; geotiffMs: number; pngEncodeMs: number } }>}
 */
async function renderProjectMapTileInstrumented(project, projectRootAbs, z, x, y, fetchOsmPng) {
  let osmMs = 0;
  let geotiffMs = 0;
  const layers = (project.settings?.gis?.layers || []).filter((l) => l.visible !== false);

  if (layers.length === 0) {
    const t0 = Date.now();
    const buf = await fetchOsmPng();
    osmMs += Date.now() - t0;
    return { buffer: buf, timings: { osmMs, geotiffMs, pngEncodeMs: 0 } };
  }

  const rgba = new Uint8Array(TILE * TILE * 4);

  for (const layer of layers) {
    if (layer.source === 'osm') {
      const t0 = Date.now();
      const buf = await fetchOsmPng();
      osmMs += Date.now() - t0;
      const top = pngBufferToRgba256(buf);
      blendOver(rgba, top);
    } else if (layer.source === 'geotiff' && layer.uploadRelPath) {
      const abs = projectFs.safeResolveUnder(projectRootAbs, layer.uploadRelPath);
      if (!abs) continue;
      try {
        await fs.access(abs);
      } catch {
        continue;
      }
      const t0 = Date.now();
      const overlay = await renderGeoTiffLayerTile(abs, layer, z, x, y);
      geotiffMs += Date.now() - t0;
      if (overlay) {
        blendOver(rgba, overlay);
      }
    }
  }

  const tPng = Date.now();
  const png = new PNG({ width: TILE, height: TILE });
  png.data.set(rgba);
  const buffer = PNG.sync.write(png);
  const pngEncodeMs = Date.now() - tPng;
  return { buffer, timings: { osmMs, geotiffMs, pngEncodeMs } };
}

/**
 * @param {object} project registry project
 * @param {string} projectRootAbs 项目根目录绝对路径
 * @param {number} z
 * @param {number} x
 * @param {number} y
 * @param {() => Promise<Buffer>} fetchOsmPng 返回 OSM 等 256 PNG
 * @returns {Promise<Buffer>} PNG 缓冲区
 */
async function renderProjectMapTile(project, projectRootAbs, z, x, y, fetchOsmPng) {
  const { buffer } = await renderProjectMapTileInstrumented(project, projectRootAbs, z, x, y, fetchOsmPng);
  return buffer;
}

module.exports = {
  renderProjectMapTile,
  renderProjectMapTileInstrumented,
  tileBoundsLonLat,
  tileBounds3857,
};
