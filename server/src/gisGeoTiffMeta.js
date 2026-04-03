const path = require('path');

/**
 * 读取已落盘的 GeoTIFF 的宽高、范围、EPSG（若可解析）。非 .tif/.tiff 返回 null。
 * @param {string} absPath 绝对路径
 * @returns {Promise<null | { width: number; height: number; bbox: number[]; epsg: number | null; samples: number } | { parseError: string }>}
 */
async function extractGeoTiffMeta(absPath) {
  const ext = path.extname(absPath).toLowerCase();
  if (ext !== '.tif' && ext !== '.tiff') return null;
  let fromFile;
  try {
    ({ fromFile } = require('geotiff'));
  } catch (e) {
    return { parseError: `geotiff module: ${e.message || e}` };
  }
  try {
    const tiff = await fromFile(absPath);
    const imageCount = await tiff.getImageCount();
    const levels = [];
    for (let i = 0; i < imageCount; i += 1) {
      const img = await tiff.getImage(i);
      levels.push({
        index: i,
        width: img.getWidth(),
        height: img.getHeight(),
      });
    }
    const image = await tiff.getImage(0);
    const bbox = image.getBoundingBox();
    const geoKeys = image.getGeoKeys() || {};
    let epsg = null;
    if (geoKeys.ProjectedCSTypeGeoKey) epsg = geoKeys.ProjectedCSTypeGeoKey;
    else if (geoKeys.GeographicTypeGeoKey) epsg = geoKeys.GeographicTypeGeoKey;
    return {
      width: image.getWidth(),
      height: image.getHeight(),
      bbox,
      epsg,
      samples: image.getSamplesPerPixel(),
      pyramid:
        levels.length > 0
          ? {
              imageCount: levels.length,
              levels,
            }
          : undefined,
    };
  } catch (e) {
    return { parseError: String(e.message || e) };
  }
}

module.exports = { extractGeoTiffMeta };
