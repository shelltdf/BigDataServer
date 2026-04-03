const path = require('path');
const os = require('os');
const crypto = require('crypto');
const fs = require('fs/promises');
const fssync = require('fs');
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const archiver = require('archiver');

const registry = require('./registry');
const projectFs = require('./projectFs');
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

const app = express();

const startTime = Date.now();
const VERSION = require('../package.json').version;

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
    const projects = await registry.listProjects(DATA_DIR);
    const http = httpCounters.snapshot();
    const heatmap = visitHeatmap.getHeatmap();
    const geoHeatmap = visitGeo.getGeoHeatmap();
    const sys = await sysMetrics.collectSnapshot();
    res.json({
      version: VERSION,
      uptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
      projectCount: projects.length,
      timestamp: new Date().toISOString(),
      http,
      heatmap,
      geoHeatmap,
      ...sys,
    });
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
