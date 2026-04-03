const path = require('path');
const fs = require('fs/promises');

/**
 * @param {string} rel
 * @returns {string | null} normalized relative segments joined, or null if invalid
 */
function safeRelative(rel) {
  if (rel == null || rel === '' || rel === '.') return '';
  const parts = String(rel)
    .split(/[/\\]+/)
    .filter((p) => p && p !== '.');
  for (const p of parts) {
    if (p === '..') return null;
  }
  return parts.length ? path.join(...parts) : '';
}

/**
 * @param {string} root project absolute root
 * @param {string} rel relative path from project root
 * @returns {string | null} absolute path inside root
 */
function safeResolveUnder(root, rel) {
  const srel = safeRelative(rel);
  if (srel === null) return null;
  const resolved = path.resolve(path.join(root, srel));
  const rr = path.resolve(root);
  if (resolved === rr) return resolved;
  const prefix = rr.endsWith(path.sep) ? rr : rr + path.sep;
  if (!resolved.startsWith(prefix)) return null;
  return resolved;
}

function isProtectedRel(rel) {
  const srel = safeRelative(rel);
  if (srel === null) return true;
  const posix = srel.replace(/\\/g, '/');
  return posix === 'project.json' || posix.endsWith('/project.json');
}

async function listDir(projectRoot, rel) {
  const dir = safeResolveUnder(projectRoot, rel);
  if (!dir) {
    const err = new Error('invalid path');
    err.code = 'EINVAL';
    throw err;
  }
  const st = await fs.stat(dir);
  if (!st.isDirectory()) {
    const err = new Error('not a directory');
    err.code = 'ENOTDIR';
    throw err;
  }
  const names = await fs.readdir(dir);
  const entries = await Promise.all(
    names.map(async (name) => {
      const full = path.join(dir, name);
      const s = await fs.stat(full);
      return {
        name,
        kind: s.isDirectory() ? 'directory' : 'file',
        size: s.isDirectory() ? 0 : s.size,
        mtime: s.mtime.toISOString(),
      };
    })
  );
  entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
  return { dir, entries };
}

async function mkdirUnder(projectRoot, rel) {
  if (isProtectedRel(rel)) {
    const err = new Error('protected path');
    err.code = 'EPROTECT';
    throw err;
  }
  const target = safeResolveUnder(projectRoot, rel);
  if (!target) {
    const err = new Error('invalid path');
    err.code = 'EINVAL';
    throw err;
  }
  await fs.mkdir(target, { recursive: true });
  return target;
}

/**
 * 在同一父目录下重命名文件或文件夹（仅改最后一段名）。
 * @param {string} newName 不含路径分隔符
 */
async function renameEntry(projectRoot, fromRel, newName) {
  const trimmed = String(newName || '').trim();
  if (!trimmed || /[/\\]/.test(trimmed) || trimmed === '.' || trimmed === '..') {
    const err = new Error('invalid name');
    err.code = 'EINVAL';
    throw err;
  }
  const posixFrom = String(fromRel)
    .replace(/\\/g, '/')
    .replace(/^\/+/, '');
  const parts = posixFrom.split('/').filter((p) => p && p !== '.');
  if (!parts.length) {
    const err = new Error('cannot rename root');
    err.code = 'EINVAL';
    throw err;
  }
  parts.pop();
  const parentRel = parts.join('/');
  const toRel = parentRel ? `${parentRel}/${trimmed}` : trimmed;
  if (isProtectedRel(fromRel) || isProtectedRel(toRel)) {
    const err = new Error('protected path');
    err.code = 'EPROTECT';
    throw err;
  }
  const fromAbs = safeResolveUnder(projectRoot, fromRel);
  const toAbs = safeResolveUnder(projectRoot, toRel);
  if (!fromAbs || !toAbs) {
    const err = new Error('invalid path');
    err.code = 'EINVAL';
    throw err;
  }
  try {
    await fs.rename(fromAbs, toAbs);
  } catch (e) {
    if (e.code === 'ENOENT') {
      const err = new Error('source not found');
      err.code = 'ENOENT';
      throw err;
    }
    if (e.code === 'EEXIST') {
      const err = new Error('target already exists');
      err.code = 'EEXIST';
      throw err;
    }
    throw e;
  }
}

async function removeEntry(projectRoot, rel) {
  if (!rel || safeRelative(rel) === '') {
    const err = new Error('cannot delete root');
    err.code = 'EINVAL';
    throw err;
  }
  if (isProtectedRel(rel)) {
    const err = new Error('protected path');
    err.code = 'EPROTECT';
    throw err;
  }
  const target = safeResolveUnder(projectRoot, rel);
  if (!target) {
    const err = new Error('invalid path');
    err.code = 'EINVAL';
    throw err;
  }
  const st = await fs.stat(target);
  if (st.isDirectory()) {
    await fs.rm(target, { recursive: true, force: true });
  } else {
    await fs.unlink(target);
  }
}

module.exports = {
  safeRelative,
  safeResolveUnder,
  isProtectedRel,
  listDir,
  mkdirUnder,
  removeEntry,
  renameEntry,
};
