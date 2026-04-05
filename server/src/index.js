const path = require('path');
const os = require('os');
const https = require('https');
const crypto = require('crypto');
const fs = require('fs/promises');
const fssync = require('fs');
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const archiver = require('archiver');

const registry = require('./registry');
const projectFs = require('./projectFs');
const { extractGeoTiffMeta } = require('./gisGeoTiffMeta');
const { renderProjectMapTile, renderProjectMapTileInstrumented } = require('./gisProjectTile');
const {
  readMercatorTile,
  writeMercatorTile,
  validateTileCoords,
  countTilesInRange,
} = require('./gisTileDiskCache');
const { isGdalAddoAvailable, generatePyramid, generatePyramidWithProgress, deletePyramid } = require('./gisGdalPyramid');
const httpCounters = require('./httpCounters');
const visitHeatmap = require('./visitHeatmap');
const visitGeo = require('./visitGeo');
const sysMetrics = require('./sysMetrics');

const REPO_ROOT = path.join(__dirname, '..', '..');
const DATA_DIR = path.join(__dirname, '..', 'data');
/** Multipart 先落盘到此目录再移到项目路径，避免 memoryStorage 大文件拖垮进程 */
const UPLOAD_TMP_DIR = path.join(DATA_DIR, 'tmp', 'upload-tmp');
const CHUNK_UPLOAD_DIR = path.join(DATA_DIR, 'tmp', 'chunk-upload');
const { addPathsToArchive } = require('./projectZip');
const WEB_DIST = path.join(REPO_ROOT, 'web', 'dist');

/** GIS 单文件上传上限（字节），默认 12GiB；环境变量 GIS_UPLOAD_MAX_BYTES */
const GIS_UPLOAD_MAX_BYTES =
  Number(process.env.GIS_UPLOAD_MAX_BYTES) > 0
    ? Number(process.env.GIS_UPLOAD_MAX_BYTES)
    : 12 * 1024 * 1024 * 1024;

const app = express();

const startTime = Date.now();
const VERSION = require('../package.json').version;

/** 仪表盘整页缓存：命中时不再跑 listProjects/sysMetrics，显著降 CPU；HTTP 计数仍每次刷新 */
let dashboardMetricsCache = null;
let dashboardMetricsCacheTime = 0;

function dashboardMetricsCacheTtlMs() {
  const n = Number(process.env.DASHBOARD_METRICS_CACHE_MS);
  if (Number.isFinite(n) && n >= 0) return n;
  return 5000;
}

app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(httpCounters.middleware);
app.use((req, res, next) => {
  const p = req.path;
  if (req.method !== 'GET' || p.startsWith('/api')) return next();
  if (p.startsWith('/static/')) return next();
  if (p.startsWith('/assets/')) return next();
  if (/\.(js|mjs|css|map|woff2?|ttf|ico|png|jpe?g|gif|svg|webp)$/i.test(p)) return next();
  visitHeatmap.incrementVisit();
  visitGeo.incrementVisit(req);
  next();
});

function jsonError(res, status, message, code) {
  return res.status(status).json({ error: message, code: code || String(status) });
}

app.get('/api/status', async (req, res) => {
  try {
    const projects = await registry.listProjects(DATA_DIR);
    res.json({
      version: VERSION,
      uptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
      projectCount: projects.length,
      timestamp: new Date().toISOString(),
    });
  } catch (e) {
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

app.get('/api/metrics/dashboard', async (req, res) => {
  try {
    const ttl = dashboardMetricsCacheTtlMs();
    const now = Date.now();
    if (ttl > 0 && dashboardMetricsCache && now - dashboardMetricsCacheTime < ttl) {
      const c = dashboardMetricsCache;
      return res.json({
        ...c,
        http: httpCounters.snapshot(),
        uptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
        timestamp: new Date().toISOString(),
      });
    }
    const projectCount = await registry.countProjects(DATA_DIR);
    const http = httpCounters.snapshot();
    const heatmap = visitHeatmap.getHeatmap();
    const geoHeatmap = visitGeo.getGeoHeatmap();
    const sys = await sysMetrics.collectSnapshot();
    const payload = {
      version: VERSION,
      uptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
      projectCount,
      timestamp: new Date().toISOString(),
      http,
      heatmap,
      geoHeatmap,
      ...sys,
    };
    if (ttl > 0) {
      dashboardMetricsCache = {
        version: payload.version,
        projectCount: payload.projectCount,
        heatmap: payload.heatmap,
        geoHeatmap: payload.geoHeatmap,
        cpu: payload.cpu,
        memory: payload.memory,
        disk: payload.disk,
        gpu: payload.gpu,
        network: payload.network,
      };
      dashboardMetricsCacheTime = Date.now();
    }
    res.json(payload);
  } catch (e) {
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

function posixRelFromRepo(absolutePath) {
  const r = path.relative(REPO_ROOT, absolutePath);
  return r.replace(/\\/g, '/') || '.';
}

app.get('/api/server/info', async (req, res) => {
  try {
    const paths = registry.getPathsInfo(DATA_DIR);
    const serverConfig = await registry.loadServerConfig(DATA_DIR);
    res.json({
      version: VERSION,
      dataDirectory: paths.dataDirectory,
      serverConfigPath: paths.serverConfigPath,
      registryPath: paths.registryPath,
      dataDirectoryRelative: posixRelFromRepo(paths.dataDirectory),
      serverConfigPathRelative: posixRelFromRepo(paths.serverConfigPath),
      registryPathRelative: posixRelFromRepo(paths.registryPath),
      serverConfig,
      gisUploadMaxBytes: GIS_UPLOAD_MAX_BYTES,
      gisGdalAvailable: await isGdalAddoAvailable(),
    });
  } catch (e) {
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

function getListenPort() {
  return Number(process.env.PORT) || 3000;
}

/** 选取非回环 IPv4，优先常见私网段，用于局域网链接基址 */
function pickLanIPv4Address() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      const fam = net.family;
      const isV4 = fam === 'IPv4' || fam === 4;
      if (!isV4 || net.internal) continue;
      if (typeof net.address === 'string') candidates.push(net.address);
    }
  }
  const score = (ip) => {
    if (ip.startsWith('192.168.')) return 300;
    if (ip.startsWith('10.')) return 200;
    const m = /^172\.(\d+)\./.exec(ip);
    if (m) {
      const n = Number(m[1]);
      if (n >= 16 && n <= 31) return 100;
    }
    return 50;
  };
  candidates.sort((a, b) => score(b) - score(a));
  return candidates[0] || null;
}

/** 三种访问基址均由服务端计算：本机 loopback、局域网网卡 IP、公网（环境变量或 Host） */
function computeLinkTriple(req) {
  const port = getListenPort();
  const localhostOrigin = `http://127.0.0.1:${port}`;
  const lanIp = pickLanIPv4Address();
  const lanOrigin = lanIp ? `http://${lanIp}:${port}` : localhostOrigin;

  let publicOrigin = null;
  const envPub = (process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  if (envPub) {
    publicOrigin = /^https?:\/\//i.test(envPub) ? envPub : `https://${envPub}`;
  } else {
    const host = (req.get('x-forwarded-host') || req.get('host') || '').trim();
    const rawProto = (req.get('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
    const proto = rawProto === 'https' ? 'https' : 'http';
    if (host && !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host)) {
      publicOrigin = `${proto}://${host}`;
    }
  }

  return { port, localhostOrigin, lanOrigin, publicOrigin };
}

/**
 * 静态文件「完整 URL」生成用（兼容旧前端）：基址列表
 */
app.get('/api/server/link-bases', (req, res) => {
  try {
    const triple = computeLinkTriple(req);
    res.json({
      port: triple.port,
      localhostOrigin: triple.localhostOrigin,
      lanOrigin: triple.lanOrigin,
      publicOrigin: triple.publicOrigin,
    });
  } catch (e) {
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

/** 与前端 static URL 规则一致：/static/:projectId/... 目录带尾部 / */
function staticAssetPath(projectId, rel, isDirectory) {
  const id = String(projectId || '').trim();
  if (!id) throw new Error('projectId required');
  const raw = String(rel || '').replace(/\\/g, '/');
  if (raw.includes('..') || raw.split('/').some((p) => p === '..')) {
    throw new Error('invalid rel');
  }
  const parts = raw.split('/').filter(Boolean);
  const enc = parts.map((p) => encodeURIComponent(p)).join('/');
  let suffix = `/static/${encodeURIComponent(id)}`;
  if (enc) suffix += `/${enc}`;
  if (isDirectory && !suffix.endsWith('/')) suffix += '/';
  return suffix;
}

/**
 * 生成三种完整 URL（本机 / 局域网 / 公网），全部由服务端拼接，前端只展示
 */
app.get('/api/server/static-link-urls', (req, res) => {
  try {
    const projectId = String(req.query.projectId || '').trim();
    const rel = String(req.query.rel || '').replace(/\\/g, '/');
    const kind = req.query.kind === 'directory' ? 'directory' : 'file';
    if (!projectId) return jsonError(res, 400, 'projectId required', 'VALIDATION');
    const pathSuffix = staticAssetPath(projectId, rel, kind === 'directory');
    const { localhostOrigin, lanOrigin, publicOrigin } = computeLinkTriple(req);
    res.json({
      localhostUrl: `${localhostOrigin}${pathSuffix}`,
      lanUrl: `${lanOrigin}${pathSuffix}`,
      publicUrl: publicOrigin ? `${publicOrigin}${pathSuffix}` : null,
    });
  } catch (e) {
    if (e.message === 'projectId required' || e.message === 'invalid rel') {
      return jsonError(res, 400, e.message, 'VALIDATION');
    }
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

app.patch('/api/server/config', async (req, res) => {
  try {
    const current = await registry.loadServerConfig(DATA_DIR);
    const body = req.body || {};
    if (body.meta && typeof body.meta === 'object') {
      current.meta = { ...(current.meta || {}), ...body.meta };
    }
    const saved = await registry.saveServerConfig(DATA_DIR, current);
    res.json({ serverConfig: saved });
  } catch (e) {
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

app.get('/api/projects', async (req, res) => {
  try {
    const projects = await registry.listProjects(DATA_DIR);
    res.json({ projects });
  } catch (e) {
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

app.post('/api/projects', async (req, res) => {
  try {
    const { name, type } = req.body || {};
    const project = await registry.createProject(DATA_DIR, { name, type });
    res.status(201).json({ project });
  } catch (e) {
    if (e.code === 'VALIDATION') return jsonError(res, 400, e.message, 'VALIDATION');
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

app.get('/api/projects/:id', async (req, res) => {
  try {
    const project = await registry.getProject(DATA_DIR, req.params.id);
    if (!project) return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    res.json({ project });
  } catch (e) {
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

app.patch('/api/projects/:id', async (req, res) => {
  try {
    const updated = await registry.updateProject(DATA_DIR, req.params.id, {
      name: req.body?.name,
      settings: req.body?.settings,
    });
    if (!updated) return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    res.json({ project: updated });
  } catch (e) {
    if (e.code === 'VALIDATION') return jsonError(res, 400, e.message, 'VALIDATION');
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

const gisUpload = multer({
  storage: multer.diskStorage({
    destination(req, file, cb) {
      try {
        fssync.mkdirSync(UPLOAD_TMP_DIR, { recursive: true });
      } catch (e) {
        return cb(e);
      }
      cb(null, UPLOAD_TMP_DIR);
    },
    filename(req, file, cb) {
      const safe = String(file.originalname || 'f').replace(/[/\\?*|<>:"]/g, '_');
      cb(null, `gis-${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${safe.slice(0, 120)}`);
    },
  }),
  limits: { fileSize: GIS_UPLOAD_MAX_BYTES },
});

/** 标准 8-4-4-4-12 十六进制 UUID（不强制 RFC 版本/变体位，兼容各运行时生成的 id） */
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readLayerId(req) {
  const q = req.query?.layerId;
  const fromQuery = Array.isArray(q) ? q[0] : q;
  const fromBody = req.body?.layerId;
  const fromHeader = req.headers['x-layer-id'];
  return String(fromQuery ?? fromBody ?? fromHeader ?? '').trim();
}

/** GIS 图层文件 → 项目目录 gis/uploads/<layerId>/ */
app.post('/api/projects/:id/gis/upload', gisUpload.single('file'), async (req, res) => {
  try {
    const project = await registry.getProject(DATA_DIR, req.params.id);
    if (!project) {
      if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
      return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    }
    if (project.type !== 'gis') {
      if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
      return jsonError(res, 400, 'not a gis project', 'VALIDATION');
    }
    const layerId = readLayerId(req);
    if (!layerId) {
      if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
      return jsonError(res, 400, 'layerId required (use ?layerId= or X-Layer-Id)', 'VALIDATION');
    }
    if (!UUID_RE.test(layerId)) {
      if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
      return jsonError(res, 400, 'invalid layerId', 'VALIDATION');
    }
    const file = req.file;
    if (!file) return jsonError(res, 400, 'file required (multipart field name: file)', 'VALIDATION');
    const projectRoot = path.join(DATA_DIR, 'projects', project.id);
    const safeOriginal = path.basename(String(file.originalname || 'file').replace(/[/\\?*|<>:"]/g, '_')).slice(0, 220);
    const relSeg = path.posix.join('gis', 'uploads', layerId);
    const destDir = projectFs.safeResolveUnder(projectRoot, relSeg);
    if (!destDir) {
      await fs.unlink(file.path).catch(() => {});
      return jsonError(res, 400, 'invalid path', 'VALIDATION');
    }
    await fs.mkdir(destDir, { recursive: true });
    const destPath = path.join(destDir, safeOriginal);
    await moveTempToProject(file.path, destPath);
    const relativePath = path.posix.join('gis', 'uploads', layerId, safeOriginal);
    const st = await fs.stat(destPath);
    let gis = null;
    if (['.tif', '.tiff'].includes(path.extname(safeOriginal).toLowerCase())) {
      gis = await extractGeoTiffMeta(destPath);
    }
    res.json({
      relativePath,
      storedName: safeOriginal,
      sizeBytes: st.size,
      mtime: st.mtime.toISOString(),
      gis,
    });
  } catch (e) {
    if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

/** GeoTIFF 金字塔：gdaladdo 生成内部 overview（?stream=1 时为 SSE，推送 gdaladdo 日志） */
app.post('/api/projects/:id/gis/layers/:layerId/pyramid/generate', async (req, res) => {
  try {
    const project = await registry.getProject(DATA_DIR, req.params.id);
    if (!project) return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    if (project.type !== 'gis') return jsonError(res, 400, 'not a gis project', 'VALIDATION');
    const layerId = String(req.params.layerId || '').trim();
    if (!UUID_RE.test(layerId)) return jsonError(res, 400, 'invalid layerId', 'VALIDATION');
    const layer = (project.settings?.gis?.layers || []).find((l) => l.id === layerId);
    if (!layer?.uploadRelPath) return jsonError(res, 404, 'layer not found', 'NOT_FOUND');
    const root = path.join(DATA_DIR, 'projects', project.id);
    const abs = projectFs.safeResolveUnder(root, layer.uploadRelPath);
    if (!abs) return jsonError(res, 400, 'invalid path', 'VALIDATION');
    const ext = path.extname(abs).toLowerCase();
    if (ext !== '.tif' && ext !== '.tiff') {
      return jsonError(res, 400, 'only GeoTIFF supports pyramid', 'VALIDATION');
    }

    const wantStream =
      req.query.stream === '1' || String(req.headers.accept || '').includes('text/event-stream');

    if (wantStream) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      const send = (obj) => {
        res.write(`data: ${JSON.stringify(obj)}\n\n`);
      };
      try {
        await generatePyramidWithProgress(abs, send, req);
        const updated = await refreshGisLayerUploadMeta(project.id, layerId);
        send({ type: 'done', project: updated });
      } catch (e) {
        send({
          type: 'error',
          message: e.message || String(e),
          code: e.code || undefined,
        });
      }
      res.end();
      return;
    }

    await generatePyramid(abs);
    const updated = await refreshGisLayerUploadMeta(project.id, layerId);
    res.json({ project: updated });
  } catch (e) {
    if (e.code === 'GDAL_MISSING' || e.code === 'GDAL_FAILED') {
      return jsonError(res, 501, e.message || 'gdaladdo failed', e.code);
    }
    if (e.code === 'NOT_FOUND') return jsonError(res, 404, e.message, 'NOT_FOUND');
    if (e.code === 'VALIDATION') return jsonError(res, 400, e.message, 'VALIDATION');
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

/** 删除 GeoTIFF 内部金字塔 */
app.delete('/api/projects/:id/gis/layers/:layerId/pyramid', async (req, res) => {
  try {
    const project = await registry.getProject(DATA_DIR, req.params.id);
    if (!project) return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    if (project.type !== 'gis') return jsonError(res, 400, 'not a gis project', 'VALIDATION');
    const layerId = String(req.params.layerId || '').trim();
    if (!UUID_RE.test(layerId)) return jsonError(res, 400, 'invalid layerId', 'VALIDATION');
    const layer = (project.settings?.gis?.layers || []).find((l) => l.id === layerId);
    if (!layer?.uploadRelPath) return jsonError(res, 404, 'layer not found', 'NOT_FOUND');
    const root = path.join(DATA_DIR, 'projects', project.id);
    const abs = projectFs.safeResolveUnder(root, layer.uploadRelPath);
    if (!abs) return jsonError(res, 400, 'invalid path', 'VALIDATION');
    const ext = path.extname(abs).toLowerCase();
    if (ext !== '.tif' && ext !== '.tiff') {
      return jsonError(res, 400, 'only GeoTIFF supports pyramid', 'VALIDATION');
    }
    await deletePyramid(abs);
    const updated = await refreshGisLayerUploadMeta(project.id, layerId);
    res.json({ project: updated });
  } catch (e) {
    if (e.code === 'GDAL_MISSING' || e.code === 'GDAL_FAILED') {
      return jsonError(res, 501, e.message || 'gdaladdo failed', e.code);
    }
    if (e.code === 'NOT_FOUND') return jsonError(res, 404, e.message, 'NOT_FOUND');
    if (e.code === 'VALIDATION') return jsonError(res, 400, e.message, 'VALIDATION');
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

/**
 * 拉取 XYZ 栅格瓦片（多源回退：部分网络无法访问 tile.openstreetmap.org）
 */
function httpsGetTileBuffer(hostname, pathStr, timeoutMs = 12000) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname,
        path: pathStr,
        method: 'GET',
        headers: {
          'User-Agent': `BigDataServer/${VERSION} (GIS TMS preview)`,
          Accept: 'image/png,image/webp,image/jpeg,*/*',
        },
        timeout: timeoutMs,
      },
      (r) => {
        if (r.statusCode !== 200) {
          r.resume();
          reject(new Error(`${hostname} HTTP ${r.statusCode}`));
          return;
        }
        const chunks = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => resolve(Buffer.concat(chunks)));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
    req.end();
  });
}

async function fetchRasterTileWithFallback(zu, xu, yu) {
  const attempts = [
    () => httpsGetTileBuffer('tile.openstreetmap.org', `/${zu}/${xu}/${yu}.png`),
    () => httpsGetTileBuffer('tile.openstreetmap.de', `/${zu}/${xu}/${yu}.png`),
    () => httpsGetTileBuffer('a.tile.opentopomap.org', `/${zu}/${xu}/${yu}.png`),
    () => httpsGetTileBuffer('a.basemaps.cartocdn.com', `/light_all/${zu}/${xu}/${yu}.png`),
    () =>
      httpsGetTileBuffer(
        'server.arcgisonline.com',
        `/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${zu}/${yu}/${xu}`
      ),
  ];
  const errs = [];
  for (const run of attempts) {
    try {
      return await run();
    } catch (e) {
      errs.push(e.message || String(e));
    }
  }
  throw new Error(`all tile sources failed (${errs.length}): ${errs.join(' | ')}`);
}

/**
 * @typedef {object} TileWarmStats
 * @property {number} cacheHits
 * @property {number} cacheReadMs
 * @property {number} renderedCount
 * @property {number} osmMs
 * @property {number} geotiffMs
 * @property {number} pngEncodeMs
 * @property {number} diskWriteMs
 */

/** @type {Map<string, { running: boolean; cancelled: boolean; done: number; total: number; minZ: number; maxZ: number; error: string | null; startedAt: number; concurrency: number; stats: TileWarmStats }>} */
const tileWarmJobs = new Map();

const TMS_TILE_WARM_MAX = 8000;

function defaultTileWarmConcurrency() {
  const env = Number(process.env.GIS_WARM_CONCURRENCY);
  if (Number.isFinite(env) && env >= 1 && env <= 64) return Math.floor(env);
  const cpus = os.cpus().length;
  return Math.max(1, Math.min(8, cpus));
}

/**
 * @param {TileWarmStats} s
 * @param {number} renderedCount
 */
function warmBottleneckFromStats(s, renderedCount) {
  if (renderedCount <= 0) {
    return { key: 'cache', avgMs: 0, breakdown: { osm: 0, geotiff: 0, pngEncode: 0, disk: 0 } };
  }
  const breakdown = {
    osm: s.osmMs / renderedCount,
    geotiff: s.geotiffMs / renderedCount,
    pngEncode: s.pngEncodeMs / renderedCount,
    disk: s.diskWriteMs / renderedCount,
  };
  /** @type {Array<keyof typeof breakdown>} */
  const keys = ['osm', 'geotiff', 'pngEncode', 'disk'];
  let best = keys[0];
  let bestV = breakdown[best];
  for (let i = 1; i < keys.length; i += 1) {
    const k = keys[i];
    if (breakdown[k] > bestV) {
      best = k;
      bestV = breakdown[k];
    }
  }
  return { key: best, avgMs: bestV, breakdown };
}

/**
 * @param {Array<{ z: number; x: number; y: number }>} items
 * @param {number} concurrency
 * @param {(tile: { z: number; x: number; y: number }) => Promise<void>} fn
 * @param {() => boolean} [shouldStop] 为 true 时 worker 不再领取新任务
 */
async function runTileWarmPool(items, concurrency, fn, shouldStop) {
  let next = 0;
  const nWorkers = Math.max(1, Math.min(concurrency, items.length));
  async function worker() {
    while (true) {
      if (shouldStop && shouldStop()) break;
      const i = next;
      next += 1;
      if (i >= items.length) break;
      await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: nWorkers }, () => worker()));
}

/**
 * @param {number} minZ
 * @param {number} maxZ
 * @returns {Array<{ z: number; x: number; y: number }>}
 */
function buildWarmTileList(minZ, maxZ) {
  /** @type {Array<{ z: number; x: number; y: number }>} */
  const tiles = [];
  for (let z = minZ; z <= maxZ; z += 1) {
    const n = 2 ** z;
    for (let x = 0; x < n; x += 1) {
      for (let y = 0; y < n; y += 1) {
        tiles.push({ z, x, y });
      }
    }
  }
  return tiles;
}

const TMS_EXT_WHITELIST = new Set(['png', 'jpg', 'jpeg', 'webp']);

function normalizeTmsTileExt(raw) {
  const s = String(raw || 'png')
    .replace(/^\./, '')
    .toLowerCase()
    .trim();
  if (!s || !/^[a-z0-9]{2,5}$/.test(s)) return 'png';
  return TMS_EXT_WHITELIST.has(s) ? s : 'png';
}

function tmsExtMatchesProject(project, reqExt) {
  const want = normalizeTmsTileExt(project.settings?.gis?.tmsTileExt);
  const got = normalizeTmsTileExt(reqExt);
  return want === got;
}

/**
 * 重新读取图层 GeoTIFF 元数据并写回 project.json（金字塔生成/删除后调用）
 */
async function refreshGisLayerUploadMeta(projectId, layerId) {
  const project = await registry.getProject(DATA_DIR, projectId);
  if (!project || project.type !== 'gis') {
    const e = new Error('project not found');
    e.code = 'NOT_FOUND';
    throw e;
  }
  const layers = project.settings?.gis?.layers || [];
  const layer = layers.find((l) => l.id === layerId);
  if (!layer?.uploadRelPath) {
    const e = new Error('layer not found');
    e.code = 'NOT_FOUND';
    throw e;
  }
  const root = path.join(DATA_DIR, 'projects', projectId);
  const abs = projectFs.safeResolveUnder(root, layer.uploadRelPath);
  if (!abs) {
    const e = new Error('invalid path');
    e.code = 'VALIDATION';
    throw e;
  }
  await fs.access(abs);
  const st = await fs.stat(abs);
  const ext = path.extname(abs).toLowerCase();
  if (ext !== '.tif' && ext !== '.tiff') {
    const e = new Error('not a GeoTIFF');
    e.code = 'VALIDATION';
    throw e;
  }
  const gis = await extractGeoTiffMeta(abs);
  const newLayers = layers.map((l) =>
    l.id === layerId
      ? {
          ...l,
          uploadMeta: {
            ...l.uploadMeta,
            sizeBytes: st.size,
            mtime: st.mtime.toISOString(),
            gis,
          },
        }
      : l
  );
  return registry.updateProject(DATA_DIR, projectId, { settings: { gis: { layers: newLayers } } });
}

/**
 * 后台预热：按 z 范围写入 gis/tile-cache/mercator/...（已存在则跳过）。
 * 固定并发异步池，单进程内并行 I/O/解码；按阶段累计耗时用于瓶颈分析。
 */
async function runTileWarmJob(projectId, project, projectRootAbs, minZ, maxZ, concurrency) {
  const state = tileWarmJobs.get(projectId);
  if (!state) return;
  const tiles = buildWarmTileList(minZ, maxZ);
  try {
    await runTileWarmPool(
      tiles,
      concurrency,
      async ({ z, x, y }) => {
      if (state.cancelled) return;
      const tCache0 = Date.now();
      const hit = await readMercatorTile(projectRootAbs, z, x, y);
      if (hit) {
        state.stats.cacheHits += 1;
        state.stats.cacheReadMs += Date.now() - tCache0;
        state.done += 1;
        return;
      }
      const { buffer, timings } = await renderProjectMapTileInstrumented(project, projectRootAbs, z, x, y, () =>
        fetchRasterTileWithFallback(z, x, y)
      );
      state.stats.osmMs += timings.osmMs;
      state.stats.geotiffMs += timings.geotiffMs;
      state.stats.pngEncodeMs += timings.pngEncodeMs;
      state.stats.renderedCount += 1;
      const tDisk0 = Date.now();
      await writeMercatorTile(projectRootAbs, z, x, y, buffer);
      state.stats.diskWriteMs += Date.now() - tDisk0;
      state.done += 1;
    },
      () => state.cancelled
    );
  } catch (e) {
    state.error = e.message || String(e);
  } finally {
    state.running = false;
  }
}

/**
 * @param {import('express').Response} res
 * @param {{ project?: object; projectRootAbs?: string; diskCache?: boolean }} [opts]
 */
async function proxyOsmTile(z, x, y, res, opts = {}) {
  const { project, projectRootAbs, diskCache } = opts;
  const coords = validateTileCoords(z, x, y);
  if (!coords) {
    return jsonError(res, 400, 'invalid tile', 'VALIDATION');
  }
  const { z: zu, x: xu, y: yu } = coords;

  if (diskCache && project && projectRootAbs) {
    const hit = await readMercatorTile(projectRootAbs, zu, xu, yu);
    if (hit) {
      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.send(hit);
      return;
    }
  }

  let buf;
  try {
    if (project && projectRootAbs) {
      buf = await renderProjectMapTile(project, projectRootAbs, zu, xu, yu, () =>
        fetchRasterTileWithFallback(zu, xu, yu)
      );
    } else {
      buf = await fetchRasterTileWithFallback(zu, xu, yu);
    }
  } catch (e) {
    return jsonError(res, 502, e.message || 'tile upstream error', 'BAD_GATEWAY');
  }

  if (diskCache && project && projectRootAbs) {
    try {
      await writeMercatorTile(projectRootAbs, zu, xu, yu, buf);
    } catch {
      /* 仍返回已渲染瓦片 */
    }
  }

  res.setHeader('Content-Type', 'image/png');
  res.setHeader(
    'Cache-Control',
    diskCache ? 'public, max-age=31536000, immutable' : 'public, max-age=86400'
  );
  res.send(buf);
}

/**
 * XYZ 栅格瓦片（与 MapLibre 默认 {z}/{x}/{y} 一致）。
 * 启用 TMS 后：按项目可见图层即时合成 PNG（OSM + GeoTIFF 等，见 gisProjectTile.js）。
 * 后缀由项目设置 `settings.gis.tmsTileExt` 决定（默认 png），响应体恒为 PNG。
 */
app.get('/api/projects/:projectId/gis/xyz/:z/:x/:y.:ext', async (req, res) => {
  try {
    const project = await registry.getProject(DATA_DIR, req.params.projectId);
    if (!project) return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    if (project.type !== 'gis') return jsonError(res, 400, 'not a gis project', 'VALIDATION');
    if (!project.settings?.gis?.tmsEnabled) {
      return jsonError(res, 403, 'TMS service not started', 'FORBIDDEN');
    }
    if (!tmsExtMatchesProject(project, req.params.ext)) {
      return jsonError(res, 404, 'tile extension mismatch', 'NOT_FOUND');
    }
    const diskCache = project.settings?.gis?.tmsForceCache === true;
    const projectRootAbs = path.join(DATA_DIR, 'projects', project.id);
    await proxyOsmTile(req.params.z, req.params.x, req.params.y, res, {
      project,
      projectRootAbs,
      diskCache,
    });
  } catch (e) {
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

/** TMS：y 为底端原点（与 XYZ 的 y 相反） */
app.get('/api/projects/:projectId/gis/tms/:z/:x/:y.:ext', async (req, res) => {
  try {
    const project = await registry.getProject(DATA_DIR, req.params.projectId);
    if (!project) return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    if (project.type !== 'gis') return jsonError(res, 400, 'not a gis project', 'VALIDATION');
    if (!project.settings?.gis?.tmsEnabled) {
      return jsonError(res, 403, 'TMS service not started', 'FORBIDDEN');
    }
    if (!tmsExtMatchesProject(project, req.params.ext)) {
      return jsonError(res, 404, 'tile extension mismatch', 'NOT_FOUND');
    }
    const z = Number(req.params.z);
    const x = Number(req.params.x);
    const yTms = Number(req.params.y);
    if (!Number.isInteger(z) || z < 0 || z > 22) {
      return jsonError(res, 400, 'invalid z', 'VALIDATION');
    }
    const n = 2 ** z;
    if (!Number.isInteger(x) || x < 0 || x >= n || !Number.isInteger(yTms) || yTms < 0 || yTms >= n) {
      return jsonError(res, 400, 'invalid tile', 'VALIDATION');
    }
    const yXyz = n - 1 - yTms;
    const diskCache = project.settings?.gis?.tmsForceCache === true;
    const projectRootAbs = path.join(DATA_DIR, 'projects', project.id);
    await proxyOsmTile(String(z), String(x), String(yXyz), res, {
      project,
      projectRootAbs,
      diskCache,
    });
  } catch (e) {
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

/** 按需磁盘缓存：预热任务（后台写入 gis/tile-cache/mercator/…） */
app.post('/api/projects/:projectId/gis/tile-cache/warm', async (req, res) => {
  try {
    const project = await registry.getProject(DATA_DIR, req.params.projectId);
    if (!project) return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    if (project.type !== 'gis') return jsonError(res, 400, 'not a gis project', 'VALIDATION');
    if (!project.settings?.gis?.tmsEnabled) {
      return jsonError(res, 400, '请先启动 TMS（服务面板中打开「启动 TMS 服务」）', 'WARM_TMS_OFF');
    }
    if (!project.settings?.gis?.tmsForceCache) {
      return jsonError(res, 400, '请先开启「磁盘按需缓存瓦片」', 'WARM_DISK_OFF');
    }
    const prev = tileWarmJobs.get(project.id);
    if (prev?.running) {
      return jsonError(res, 409, 'warm job already running', 'CONFLICT');
    }
    let minZ = Math.max(0, Math.min(22, Number(req.body?.minZ ?? 0)));
    let maxZ = Math.max(minZ, Math.min(22, Number(req.body?.maxZ ?? 4)));
    if (Number.isNaN(minZ)) minZ = 0;
    if (Number.isNaN(maxZ)) maxZ = 4;
    maxZ = Math.max(minZ, maxZ);
    while (maxZ >= minZ && countTilesInRange(minZ, maxZ) > TMS_TILE_WARM_MAX) {
      maxZ -= 1;
    }
    if (maxZ < minZ) {
      return jsonError(
        res,
        400,
        `当前 z 范围下单层瓦片过多，请缩小范围（单次最多 ${TMS_TILE_WARM_MAX} 片）`,
        'WARM_RANGE'
      );
    }
    const total = countTilesInRange(minZ, maxZ);
    let conc = Number(req.body?.concurrency);
    if (!Number.isFinite(conc)) conc = defaultTileWarmConcurrency();
    conc = Math.max(1, Math.min(64, Math.floor(conc)));
    const state = {
      running: true,
      cancelled: false,
      done: 0,
      total,
      minZ,
      maxZ,
      error: null,
      startedAt: Date.now(),
      concurrency: conc,
      stats: {
        cacheHits: 0,
        cacheReadMs: 0,
        renderedCount: 0,
        osmMs: 0,
        geotiffMs: 0,
        pngEncodeMs: 0,
        diskWriteMs: 0,
      },
    };
    tileWarmJobs.set(project.id, state);
    const projectRootAbs = path.join(DATA_DIR, 'projects', project.id);
    const p = { ...project };
    setImmediate(() => runTileWarmJob(project.id, p, projectRootAbs, minZ, maxZ, conc));
    res.json({ ok: true, total, minZ, maxZ, concurrency: conc });
  } catch (e) {
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

app.get('/api/projects/:projectId/gis/tile-cache/warm/status', async (req, res) => {
  try {
    const project = await registry.getProject(DATA_DIR, req.params.projectId);
    if (!project) return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    const st = tileWarmJobs.get(project.id);
    if (!st) {
      return res.json({
        active: false,
        done: 0,
        total: 0,
        error: null,
        percent: 0,
        startedAt: null,
        elapsedMs: null,
        etaMs: null,
        estimatedEndAt: null,
        concurrency: null,
        bottleneck: null,
        stats: null,
      });
    }
    const now = Date.now();
    const startedAtMs = typeof st.startedAt === 'number' ? st.startedAt : now;
    const elapsedMs = now - startedAtMs;
    const total = st.total || 0;
    const done = st.done;
    const percent = total > 0 ? Math.round((done / total) * 10000) / 100 : 0;
    let etaMs = null;
    let estimatedEndAt = null;
    if (st.running && done > 0 && done < total) {
      etaMs = Math.round((elapsedMs / done) * (total - done));
      estimatedEndAt = new Date(now + etaMs).toISOString();
    } else if (st.running && done === 0 && total > 0) {
      etaMs = null;
      estimatedEndAt = null;
    } else if (!st.running && total > 0) {
      etaMs = 0;
      estimatedEndAt = new Date(st.startedAt + elapsedMs).toISOString();
    }
    const stats = st.stats || {
      cacheHits: 0,
      cacheReadMs: 0,
      renderedCount: 0,
      osmMs: 0,
      geotiffMs: 0,
      pngEncodeMs: 0,
      diskWriteMs: 0,
    };
    const bn = warmBottleneckFromStats(stats, stats.renderedCount);
    const bottleneck =
      stats.renderedCount > 0
        ? { key: bn.key, avgMs: Math.round(bn.avgMs * 100) / 100, breakdown: bn.breakdown }
        : stats.cacheHits > 0
          ? {
              key: 'cache',
              avgMs: Math.round((stats.cacheReadMs / stats.cacheHits) * 100) / 100,
              breakdown: null,
            }
          : null;
    res.json({
      active: st.running,
      cancelled: st.cancelled,
      done: st.done,
      total: st.total,
      minZ: st.minZ,
      maxZ: st.maxZ,
      error: st.error,
      percent,
      startedAt: new Date(startedAtMs).toISOString(),
      elapsedMs,
      etaMs,
      estimatedEndAt,
      concurrency: st.concurrency,
      bottleneck,
      stats: {
        cacheHits: stats.cacheHits,
        cacheReadMs: stats.cacheReadMs,
        renderedCount: stats.renderedCount,
        osmMs: stats.osmMs,
        geotiffMs: stats.geotiffMs,
        pngEncodeMs: stats.pngEncodeMs,
        diskWriteMs: stats.diskWriteMs,
      },
    });
  } catch (e) {
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

app.post('/api/projects/:projectId/gis/tile-cache/warm/stop', async (req, res) => {
  try {
    const project = await registry.getProject(DATA_DIR, req.params.projectId);
    if (!project) return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    const st = tileWarmJobs.get(project.id);
    if (st) st.cancelled = true;
    res.json({ ok: true });
  } catch (e) {
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

app.delete('/api/projects/:id', async (req, res) => {
  try {
    const ok = await registry.deleteProject(DATA_DIR, req.params.id);
    if (!ok) return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    res.status(204).end();
  } catch (e) {
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

app.get('/api/projects/:id/fs', async (req, res) => {
  try {
    const project = await registry.getProject(DATA_DIR, req.params.id);
    if (!project) return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    if (project.type !== 'static') {
      return jsonError(res, 400, 'not a static project', 'VALIDATION');
    }
    const projectRoot = path.join(DATA_DIR, 'projects', project.id);
    const rel = typeof req.query.path === 'string' ? req.query.path : '';
    const { dir, entries } = await projectFs.listDir(projectRoot, rel);
    const relDisplay = path.relative(projectRoot, dir).replace(/\\/g, '/') || '';
    res.json({
      path: relDisplay,
      absolutePath: dir,
      entries,
    });
  } catch (e) {
    if (e.code === 'EINVAL' || e.code === 'ENOTDIR') {
      return jsonError(res, 400, e.message, 'VALIDATION');
    }
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

app.delete('/api/projects/:id/fs', async (req, res) => {
  try {
    const project = await registry.getProject(DATA_DIR, req.params.id);
    if (!project) return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    if (project.type !== 'static') {
      return jsonError(res, 400, 'not a static project', 'VALIDATION');
    }
    const projectRoot = path.join(DATA_DIR, 'projects', project.id);
    const rel = req.body?.path;
    if (typeof rel !== 'string') {
      return jsonError(res, 400, 'path required', 'VALIDATION');
    }
    await projectFs.removeEntry(projectRoot, rel);
    res.status(204).end();
  } catch (e) {
    if (e.code === 'EINVAL' || e.code === 'EPROTECT') {
      return jsonError(res, 400, e.message, 'VALIDATION');
    }
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

app.post('/api/projects/:id/fs/rename', async (req, res) => {
  try {
    const project = await registry.getProject(DATA_DIR, req.params.id);
    if (!project) return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    if (project.type !== 'static') {
      return jsonError(res, 400, 'not a static project', 'VALIDATION');
    }
    const projectRoot = path.join(DATA_DIR, 'projects', project.id);
    const fromPath = req.body?.path;
    const newName = req.body?.newName;
    if (typeof fromPath !== 'string' || !fromPath.trim()) {
      return jsonError(res, 400, 'path required', 'VALIDATION');
    }
    if (typeof newName !== 'string') {
      return jsonError(res, 400, 'newName required', 'VALIDATION');
    }
    await projectFs.renameEntry(projectRoot, fromPath.trim(), newName);
    res.json({ ok: true });
  } catch (e) {
    if (e.code === 'EINVAL' || e.code === 'EPROTECT' || e.code === 'ENOENT' || e.code === 'EEXIST') {
      return jsonError(res, 400, e.message, 'VALIDATION');
    }
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

app.post('/api/projects/:id/fs/mkdir', async (req, res) => {
  try {
    const project = await registry.getProject(DATA_DIR, req.params.id);
    if (!project) return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    if (project.type !== 'static') {
      return jsonError(res, 400, 'not a static project', 'VALIDATION');
    }
    const projectRoot = path.join(DATA_DIR, 'projects', project.id);
    const rel = req.body?.path;
    if (typeof rel !== 'string' || !rel.trim()) {
      return jsonError(res, 400, 'path required', 'VALIDATION');
    }
    const abs = await projectFs.mkdirUnder(projectRoot, rel.trim());
    res.status(201).json({ absolutePath: abs });
  } catch (e) {
    if (e.code === 'EINVAL' || e.code === 'EPROTECT') {
      return jsonError(res, 400, e.message, 'VALIDATION');
    }
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

const uploadMany = multer({
  storage: multer.diskStorage({
    destination(req, file, cb) {
      try {
        fssync.mkdirSync(UPLOAD_TMP_DIR, { recursive: true });
      } catch (e) {
        return cb(e);
      }
      cb(null, UPLOAD_TMP_DIR);
    },
    filename(req, file, cb) {
      const safe = String(file.originalname || 'f').replace(/[/\\?*|<>:"]/g, '_');
      cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${safe.slice(0, 96)}`);
    },
  }),
  limits: { fileSize: 80 * 1024 * 1024, files: 500 },
});

async function moveTempToProject(tmpPath, destPath) {
  await fs.mkdir(path.dirname(destPath), { recursive: true });
  try {
    await fs.rename(tmpPath, destPath);
  } catch (e) {
    if (e.code !== 'EXDEV' && e.code !== 'EPERM') throw e;
    await fs.copyFile(tmpPath, destPath);
    await fs.unlink(tmpPath).catch(() => {});
  }
}

function splitSafeUploadRel(originalname) {
  const parts = String(originalname || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter((p) => p && p !== '.');
  for (const p of parts) {
    if (p === '..') return null;
  }
  if (parts.some((p) => p.toLowerCase() === 'project.json')) return null;
  return parts;
}

async function unlinkUploadTemps(files) {
  if (!files || !files.length) return;
  for (const f of files) {
    const p = f.path;
    if (p) await fs.unlink(p).catch(() => {});
  }
}

app.post('/api/projects/:id/upload', uploadMany.array('files', 500), async (req, res) => {
  try {
    const project = await registry.getProject(DATA_DIR, req.params.id);
    if (!project) return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    if (project.type !== 'static') {
      await unlinkUploadTemps(req.files);
      return jsonError(res, 400, 'not a static project', 'VALIDATION');
    }
    const files = req.files;
    if (!files || !files.length) {
      return jsonError(res, 400, 'files required', 'VALIDATION');
    }
    const relativeDirRaw = (req.body?.relativeDir && String(req.body.relativeDir)) || '';
    const projectRoot = path.join(DATA_DIR, 'projects', project.id);
    const destDir = projectFs.safeResolveUnder(projectRoot, relativeDirRaw);
    if (!destDir) {
      return jsonError(res, 400, 'invalid path', 'VALIDATION');
    }
    let st;
    try {
      st = await fs.stat(destDir);
    } catch {
      return jsonError(res, 400, 'target not found', 'VALIDATION');
    }
    if (!st.isDirectory()) {
      return jsonError(res, 400, 'not a directory', 'VALIDATION');
    }
    const destDirResolved = path.resolve(destDir);
    /** 与 files 顺序一一对应，由前端显式传入，避免部分环境丢失 multipart 文件名中的路径分隔符 */
    let pathList = null;
    try {
      const raw = req.body?.pathList;
      if (raw != null && String(raw).trim() !== '') {
        pathList = JSON.parse(String(raw));
      }
    } catch {
      await unlinkUploadTemps(files);
      return jsonError(res, 400, 'invalid pathList JSON', 'VALIDATION');
    }
    if (pathList != null) {
      if (!Array.isArray(pathList) || pathList.length !== files.length) {
        await unlinkUploadTemps(files);
        return jsonError(res, 400, 'pathList length must match files', 'VALIDATION');
      }
    }
    const uploaded = [];
    let totalSize = 0;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const tmpPath = file.path;
      const relSource =
        pathList != null ? String(pathList[i] || '') : String(file.originalname || '');
      const parts = splitSafeUploadRel(relSource);
      if (!parts || !parts.length) {
        if (tmpPath) await fs.unlink(tmpPath).catch(() => {});
        return jsonError(res, 400, 'invalid file path', 'VALIDATION');
      }
      const dest = path.resolve(path.join(destDir, ...parts));
      const relUnder = path.relative(destDirResolved, dest);
      if (relUnder.startsWith('..') || path.isAbsolute(relUnder)) {
        if (tmpPath) await fs.unlink(tmpPath).catch(() => {});
        return jsonError(res, 400, 'path escapes target folder', 'VALIDATION');
      }
      try {
        await moveTempToProject(tmpPath, dest);
      } catch (e) {
        if (tmpPath) await fs.unlink(tmpPath).catch(() => {});
        throw e;
      }
      const abs = path.resolve(dest);
      totalSize += file.size;
      uploaded.push({
        path: abs,
        relative: path.relative(projectRoot, dest).replace(/\\/g, '/'),
        size: file.size,
      });
    }
    if (!uploaded.length) {
      return jsonError(res, 400, 'no files processed', 'VALIDATION');
    }
    res.json({
      uploaded,
      count: uploaded.length,
      totalSize,
    });
  } catch (e) {
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

/** 分片上传会话：uploadId -> { sessionPath, lastIndex, totalChunks, fileName, relativeDir, projectId } */
const chunkSessions = new Map();

const chunkMulter = multer({
  storage: multer.diskStorage({
    destination(req, file, cb) {
      try {
        fssync.mkdirSync(CHUNK_UPLOAD_DIR, { recursive: true });
      } catch (e) {
        return cb(e);
      }
      cb(null, CHUNK_UPLOAD_DIR);
    },
    filename(req, file, cb) {
      cb(null, `chunk-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`);
    },
  }),
  limits: { fileSize: 16 * 1024 * 1024 },
});

app.post('/api/projects/:id/fs/zip', async (req, res) => {
  try {
    const project = await registry.getProject(DATA_DIR, req.params.id);
    if (!project) return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    if (project.type !== 'static') {
      return jsonError(res, 400, 'not a static project', 'VALIDATION');
    }
    const paths = req.body?.paths;
    if (!Array.isArray(paths) || paths.length === 0) {
      return jsonError(res, 400, 'paths required', 'VALIDATION');
    }
    const projectRoot = path.join(DATA_DIR, 'projects', project.id);
    const archive = archiver('zip', { zlib: { level: 6 } });
    archive.on('error', (err) => {
      if (!res.headersSent) jsonError(res, 500, err.message || 'zip error', 'INTERNAL');
    });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="download.zip"');
    archive.pipe(res);
    await addPathsToArchive(archive, projectRoot, paths);
    await archive.finalize();
  } catch (e) {
    if (!res.headersSent) jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

app.post('/api/projects/:id/fs/upload-chunk', chunkMulter.single('chunk'), async (req, res) => {
  try {
    const project = await registry.getProject(DATA_DIR, req.params.id);
    if (!project) {
      if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
      return jsonError(res, 404, 'project not found', 'NOT_FOUND');
    }
    if (project.type !== 'static') {
      if (req.file?.path) await fs.unlink(req.file.path).catch(() => {});
      return jsonError(res, 400, 'not a static project', 'VALIDATION');
    }
    const file = req.file;
    if (!file) return jsonError(res, 400, 'chunk required', 'VALIDATION');
    const chunkIndex = Number(req.body.chunkIndex);
    const totalChunks = Number(req.body.totalChunks);
    const fileNameRaw = String(req.body.relativePath || req.body.fileName || '')
      .trim()
      .replace(/\\/g, '/');
    const relativeDirRaw = String(req.body.relativeDir || '');
    let uploadId = String(req.body.uploadId || '').trim();

    const pathParts = splitSafeUploadRel(fileNameRaw);
    if (!pathParts || !pathParts.length) {
      await fs.unlink(file.path).catch(() => {});
      return jsonError(res, 400, 'invalid fileName', 'VALIDATION');
    }
    if (!Number.isFinite(chunkIndex) || chunkIndex < 0 || !Number.isFinite(totalChunks) || totalChunks < 1) {
      await fs.unlink(file.path).catch(() => {});
      return jsonError(res, 400, 'invalid chunk range', 'VALIDATION');
    }
    if (chunkIndex >= totalChunks) {
      await fs.unlink(file.path).catch(() => {});
      return jsonError(res, 400, 'chunkIndex out of range', 'VALIDATION');
    }

    const projectRoot = path.join(DATA_DIR, 'projects', project.id);
    const destDir = projectFs.safeResolveUnder(projectRoot, relativeDirRaw);
    if (!destDir) {
      await fs.unlink(file.path).catch(() => {});
      return jsonError(res, 400, 'invalid path', 'VALIDATION');
    }
    const destDirResolved = path.resolve(destDir);
    let st;
    try {
      st = await fs.stat(destDir);
    } catch {
      await fs.unlink(file.path).catch(() => {});
      return jsonError(res, 400, 'target not found', 'VALIDATION');
    }
    if (!st.isDirectory()) {
      await fs.unlink(file.path).catch(() => {});
      return jsonError(res, 400, 'not a directory', 'VALIDATION');
    }

    const chunkBuf = await fs.readFile(file.path);
    await fs.unlink(file.path).catch(() => {});

    if (chunkIndex === 0) {
      uploadId = crypto.randomUUID();
      fssync.mkdirSync(CHUNK_UPLOAD_DIR, { recursive: true });
      const sessionPath = path.join(CHUNK_UPLOAD_DIR, `${uploadId}.part`);
      await fs.writeFile(sessionPath, chunkBuf);
      chunkSessions.set(uploadId, {
        sessionPath,
        lastIndex: 0,
        totalChunks,
        fileName: fileNameRaw,
        relativeDir: relativeDirRaw,
        projectId: project.id,
      });
      if (totalChunks === 1) {
        const dest = path.resolve(path.join(destDirResolved, ...pathParts));
        const relUnder = path.relative(destDirResolved, dest);
        if (relUnder.startsWith('..') || path.isAbsolute(relUnder)) {
          await fs.unlink(sessionPath).catch(() => {});
          chunkSessions.delete(uploadId);
          return jsonError(res, 400, 'path escapes', 'VALIDATION');
        }
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.rename(sessionPath, dest);
        chunkSessions.delete(uploadId);
        return res.json({
          done: true,
          uploadId,
          relative: path.relative(projectRoot, dest).replace(/\\/g, '/'),
        });
      }
      return res.json({ uploadId, done: false, received: 1, total: totalChunks });
    }

    const sess = chunkSessions.get(uploadId);
    if (!sess || sess.projectId !== project.id) {
      return jsonError(res, 400, 'invalid uploadId', 'VALIDATION');
    }
    if (fileNameRaw !== sess.fileName || relativeDirRaw !== sess.relativeDir) {
      return jsonError(res, 400, 'metadata mismatch', 'VALIDATION');
    }
    if (chunkIndex !== sess.lastIndex + 1) {
      return jsonError(res, 400, 'chunk out of order', 'VALIDATION');
    }
    await fs.appendFile(sess.sessionPath, chunkBuf);
    sess.lastIndex = chunkIndex;

    if (chunkIndex === totalChunks - 1) {
      const destDirResolved = path.resolve(destDir);
      const finalParts = splitSafeUploadRel(sess.fileName);
      if (!finalParts || !finalParts.length) {
        await fs.unlink(sess.sessionPath).catch(() => {});
        chunkSessions.delete(uploadId);
        return jsonError(res, 400, 'invalid session path', 'VALIDATION');
      }
      const dest = path.resolve(path.join(destDirResolved, ...finalParts));
      const relUnder = path.relative(destDirResolved, dest);
      if (relUnder.startsWith('..') || path.isAbsolute(relUnder)) {
        await fs.unlink(sess.sessionPath).catch(() => {});
        chunkSessions.delete(uploadId);
        return jsonError(res, 400, 'path escapes', 'VALIDATION');
      }
      try {
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.rename(sess.sessionPath, dest);
      } catch (e) {
        await fs.unlink(sess.sessionPath).catch(() => {});
        chunkSessions.delete(uploadId);
        throw e;
      }
      chunkSessions.delete(uploadId);
      return res.json({
        done: true,
        uploadId,
        relative: path.relative(projectRoot, dest).replace(/\\/g, '/'),
      });
    }
    return res.json({ uploadId, done: false, received: chunkIndex + 1, total: totalChunks });
  } catch (e) {
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return jsonError(
        res,
        400,
        `file too large (GIS max ${GIS_UPLOAD_MAX_BYTES} bytes; set env GIS_UPLOAD_MAX_BYTES to increase)`,
        'MULTER'
      );
    }
    return jsonError(res, 400, err.message || 'upload error', 'MULTER');
  }
  next(err);
});

app.get(/^\/static\/([^/]+)\/(.*)$/, async (req, res) => {
  try {
    const m = req.path.match(/^\/static\/([^/]+)\/(.*)$/);
    if (!m) return jsonError(res, 404, 'not found', 'NOT_FOUND');
    const projectId = m[1];
    const project = await registry.getProject(DATA_DIR, projectId);
    if (!project || project.type !== 'static') {
      return jsonError(res, 404, 'not found', 'NOT_FOUND');
    }
    const rest = m[2] || 'index.html';
    const projectRoot = path.join(DATA_DIR, 'projects', project.id);
    const target = await projectFs.resolveStaticFilePath(projectRoot, rest);
    if (!target) return jsonError(res, 404, 'not found', 'NOT_FOUND');
    const mimeByExt = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.jfif': 'image/jpeg',
      '.pjpeg': 'image/jpeg',
      '.png': 'image/png',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.svg': 'image/svg+xml',
      '.bmp': 'image/bmp',
      '.ico': 'image/x-icon',
    };
    res.sendFile(
      target,
      {
        acceptRanges: true,
        maxAge: 0,
        setHeaders: (r, filePath) => {
          const ext = path.extname(filePath).toLowerCase();
          if (mimeByExt[ext]) r.setHeader('Content-Type', mimeByExt[ext]);
        },
      },
      async (err) => {
        if (err) {
          if (!res.headersSent) jsonError(res, 404, 'not found', 'NOT_FOUND');
        }
      }
    );
  } catch (e) {
    jsonError(res, 500, e.message || 'internal error', 'INTERNAL');
  }
});

function spaFallback(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (req.path.startsWith('/api') || req.path.startsWith('/static')) return next();
  res.sendFile(path.join(WEB_DIST, 'index.html'), (err) => {
    if (err) next(err);
  });
}

async function setupSpa() {
  try {
    await fs.access(path.join(WEB_DIST, 'index.html'));
    app.use(express.static(WEB_DIST));
    app.use(spaFallback);
  } catch {
    app.use((req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res
        .status(503)
        .type('html')
        .send(
          '<p>Web UI not built. Run <code>python build.py</code> from the repository root.</p>'
        );
    });
  }
}

const port = Number(process.env.PORT) || 3000;

(async () => {
  await registry.ensureServerConfigFile(DATA_DIR);
  await fs.mkdir(UPLOAD_TMP_DIR, { recursive: true });
  await visitHeatmap.init(DATA_DIR);
  await visitGeo.init(DATA_DIR);
  await sysMetrics.probeGpuAtStartup();
  await setupSpa();
  const server = app.listen(port, () => {
    console.log(`BigDataServer listening on http://localhost:${port}`);
  });
  server.timeout = 0;
  server.requestTimeout = 0;
  server.headersTimeout = 0;
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
