const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const VALID_TYPES = new Set(['static', 'gis']);

function getRegistryPath(dataDir) {
  return path.join(dataDir, 'projects.json');
}

function getServerConfigPath(dataDir) {
  return path.join(dataDir, 'server.json');
}

function projectRoot(dataDir, id) {
  return path.resolve(dataDir, 'projects', id);
}

function projectConfigPath(dataDir, id) {
  return path.resolve(projectRoot(dataDir, id), 'project.json');
}

async function ensureDataDir(dataDir) {
  await fs.mkdir(dataDir, { recursive: true });
  await fs.mkdir(path.join(dataDir, 'projects'), { recursive: true });
}

async function ensureServerConfigFile(dataDir) {
  await ensureDataDir(dataDir);
  const sc = getServerConfigPath(dataDir);
  try {
    await fs.access(sc);
  } catch (e) {
    if (e.code === 'ENOENT') {
      const cfg = defaultServerConfig();
      const tmp = `${sc}.${crypto.randomUUID()}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(cfg, null, 2), 'utf8');
      await fs.rename(tmp, sc);
    } else {
      throw e;
    }
  }
}

function defaultServerConfig() {
  return {
    schemaVersion: 1,
    updatedAt: nowIso(),
    meta: {
      description: '',
    },
  };
}

async function loadServerConfig(dataDir) {
  const file = getServerConfigPath(dataDir);
  try {
    const raw = await fs.readFile(file, 'utf8');
    return JSON.parse(raw);
  } catch (e) {
    if (e.code === 'ENOENT') return defaultServerConfig();
    throw e;
  }
}

async function saveServerConfig(dataDir, config) {
  await ensureDataDir(dataDir);
  const file = getServerConfigPath(dataDir);
  const tmp = `${file}.${crypto.randomUUID()}.tmp`;
  config.updatedAt = nowIso();
  await fs.writeFile(tmp, JSON.stringify(config, null, 2), 'utf8');
  await fs.rename(tmp, file);
  return config;
}

async function loadProjects(dataDir) {
  const file = getRegistryPath(dataDir);
  try {
    const raw = await fs.readFile(file, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
}

async function saveProjects(dataDir, projects) {
  await ensureDataDir(dataDir);
  const file = getRegistryPath(dataDir);
  const tmp = `${file}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(projects, null, 2), 'utf8');
  await fs.rename(tmp, file);
}

function nowIso() {
  return new Date().toISOString();
}

function validateType(type) {
  return VALID_TYPES.has(type);
}

function defaultSettings(type) {
  if (type === 'static') {
    return {
      static: {
        defaultDocument: 'index.html',
      },
    };
  }
  if (type === 'gis') {
    return {
      gis: {
        notes: '',
        layers: [],
        tmsEnabled: false,
        /** 瓦片 URL 后缀（不含点），如 png、jpg */
        tmsTileExt: 'png',
        /** 为 true 时按需将瓦片写入 gis/tile-cache/mercator/…（优先读盘） */
        tmsForceCache: false,
      },
    };
  }
  return {};
}

async function writeProjectConfigFile(dataDir, id, doc) {
  const root = path.join(dataDir, 'projects', id);
  await fs.mkdir(root, { recursive: true });
  const file = path.join(root, 'project.json');
  const tmp = `${file}.${crypto.randomUUID()}.tmp`;
  doc.updatedAt = nowIso();
  await fs.writeFile(tmp, JSON.stringify(doc, null, 2), 'utf8');
  await fs.rename(tmp, file);
  return doc;
}

async function readProjectConfigFile(dataDir, id) {
  const file = path.join(dataDir, 'projects', id, 'project.json');
  try {
    const raw = await fs.readFile(file, 'utf8');
    return JSON.parse(raw);
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

function deepMerge(a, b) {
  if (!b || typeof b !== 'object') return a;
  const out = Array.isArray(a) ? [...a] : { ...a };
  for (const k of Object.keys(b)) {
    const bv = b[k];
    const av = out[k];
    if (
      bv &&
      typeof bv === 'object' &&
      !Array.isArray(bv) &&
      av &&
      typeof av === 'object' &&
      !Array.isArray(av)
    ) {
      out[k] = deepMerge(av, bv);
    } else {
      out[k] = bv;
    }
  }
  return out;
}

async function migrateLegacyProject(dataDir, row) {
  const doc = {
    schemaVersion: 1,
    id: row.id,
    name: row.name,
    type: row.type,
    createdAt: row.createdAt || nowIso(),
    updatedAt: row.updatedAt || nowIso(),
    settings: defaultSettings(row.type),
  };
  await writeProjectConfigFile(dataDir, row.id, doc);
  return doc;
}

function repoRootFromDataDir(dataDir) {
  return path.resolve(dataDir, '..', '..');
}

function toPosixRel(fromBase, absolutePath) {
  const r = path.relative(fromBase, absolutePath);
  return r.replace(/\\/g, '/') || '.';
}

async function enrichProject(dataDir, row) {
  const root = projectRoot(dataDir, row.id);
  const cfgPath = projectConfigPath(dataDir, row.id);
  let file = await readProjectConfigFile(dataDir, row.id);
  if (!file) {
    file = await migrateLegacyProject(dataDir, row);
  }
  const settings = file.settings && typeof file.settings === 'object' ? file.settings : {};
  const rr = repoRootFromDataDir(dataDir);
  return {
    id: row.id,
    name: file.name ?? row.name,
    type: row.type,
    createdAt: file.createdAt ?? row.createdAt,
    updatedAt: file.updatedAt ?? row.updatedAt,
    storagePath: root,
    configPath: cfgPath,
    storagePathRelative: toPosixRel(rr, root),
    configPathRelative: toPosixRel(rr, cfgPath),
    settings,
  };
}

async function createProject(dataDir, { name, type }) {
  const trimmed = String(name || '').trim();
  if (!trimmed) {
    const err = new Error('name is required');
    err.code = 'VALIDATION';
    throw err;
  }
  if (!validateType(type)) {
    const err = new Error('invalid type');
    err.code = 'VALIDATION';
    throw err;
  }
  const projects = await loadProjects(dataDir);
  const id = crypto.randomUUID();
  const projectRootDir = path.join(dataDir, 'projects', id);
  await fs.mkdir(projectRootDir, { recursive: true });
  await fs.mkdir(path.join(projectRootDir, 'uploads'), { recursive: true });
  if (type === 'gis') {
    await fs.mkdir(path.join(projectRootDir, 'gis', 'uploads'), { recursive: true });
  }
  const t = nowIso();
  const doc = {
    schemaVersion: 1,
    id,
    name: trimmed,
    type,
    createdAt: t,
    updatedAt: t,
    settings: defaultSettings(type),
  };
  await writeProjectConfigFile(dataDir, id, doc);
  const record = {
    id,
    name: trimmed,
    type,
    createdAt: t,
    updatedAt: t,
  };
  projects.push(record);
  await saveProjects(dataDir, projects);
  return enrichProject(dataDir, record);
}

async function listProjects(dataDir) {
  const rows = await loadProjects(dataDir);
  const out = [];
  for (const row of rows) {
    out.push(await enrichProject(dataDir, row));
  }
  return out;
}

/** 仅项目数量（读 registry，不做 enrich），供仪表盘等高频接口使用 */
async function countProjects(dataDir) {
  const rows = await loadProjects(dataDir);
  return rows.length;
}

async function getProject(dataDir, id) {
  const projects = await loadProjects(dataDir);
  const row = projects.find((p) => p.id === id);
  if (!row) return null;
  return enrichProject(dataDir, row);
}

async function updateProject(dataDir, id, { name, settings }) {
  const projects = await loadProjects(dataDir);
  const idx = projects.findIndex((p) => p.id === id);
  if (idx === -1) return null;
  const row = projects[idx];
  let file = await readProjectConfigFile(dataDir, id);
  if (!file) {
    file = await migrateLegacyProject(dataDir, row);
  }
  if (name !== undefined) {
    const trimmed = String(name).trim();
    if (!trimmed) {
      const err = new Error('name is empty');
      err.code = 'VALIDATION';
      throw err;
    }
    file.name = trimmed;
    projects[idx].name = trimmed;
  }
  if (settings !== undefined) {
    if (typeof settings !== 'object' || settings === null) {
      const err = new Error('settings must be an object');
      err.code = 'VALIDATION';
      throw err;
    }
    file.settings = deepMerge(file.settings || {}, settings);
  }
  file.updatedAt = nowIso();
  projects[idx].updatedAt = file.updatedAt;
  await writeProjectConfigFile(dataDir, id, file);
  await saveProjects(dataDir, projects);
  return enrichProject(dataDir, projects[idx]);
}

async function deleteProject(dataDir, id) {
  const projects = await loadProjects(dataDir);
  const idx = projects.findIndex((p) => p.id === id);
  if (idx === -1) return false;
  const [removed] = projects.splice(idx, 1);
  await saveProjects(dataDir, projects);
  const root = path.join(dataDir, 'projects', removed.id);
  await fs.rm(root, { recursive: true, force: true });
  return true;
}

function getPathsInfo(dataDir) {
  const resolvedData = path.resolve(dataDir);
  return {
    dataDirectory: resolvedData,
    serverConfigPath: path.resolve(getServerConfigPath(dataDir)),
    registryPath: path.resolve(getRegistryPath(dataDir)),
  };
}

module.exports = {
  ensureDataDir,
  ensureServerConfigFile,
  loadProjects,
  loadServerConfig,
  saveServerConfig,
  createProject,
  listProjects,
  countProjects,
  getProject,
  updateProject,
  deleteProject,
  validateType,
  VALID_TYPES,
  getPathsInfo,
  defaultServerConfig,
  projectRoot,
};
