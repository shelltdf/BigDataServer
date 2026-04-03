const path = require('path');
const fs = require('fs/promises');
const fssync = require('fs');
const express = require('express');
const cors = require('cors');
const multer = require('multer');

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
    const uploaded = [];
    let totalSize = 0;
    for (const file of files) {
      const tmpPath = file.path;
      const parts = splitSafeUploadRel(file.originalname);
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

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return jsonError(res, 400, err.message || 'upload error', 'MULTER');
  }
  next(err);
});

function safeResolveUnder(root, rel) {
  const resolved = path.resolve(path.join(root, rel));
  const rootResolved = path.resolve(root);
  if (!resolved.startsWith(rootResolved)) return null;
  return resolved;
}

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
    const target = safeResolveUnder(projectRoot, rest);
    if (!target) return jsonError(res, 403, 'forbidden', 'FORBIDDEN');
    res.sendFile(target, async (err) => {
      if (err) {
        if (!res.headersSent) jsonError(res, 404, 'not found', 'NOT_FOUND');
      }
    });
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
