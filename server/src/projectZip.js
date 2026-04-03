const fs = require('fs/promises');
const path = require('path');
const projectFs = require('./projectFs');

/**
 * 将若干相对路径（文件或目录）加入 archiver 实例（勿在 finalize 之后调用）。
 * @param {import('archiver').Archiver} archive
 * @param {string} projectRoot
 * @param {string[]} relPaths
 */
async function addPathsToArchive(archive, projectRoot, relPaths) {
  for (const relRaw of relPaths) {
    if (typeof relRaw !== 'string') continue;
    const rel = projectFs.safeRelative(relRaw);
    if (rel === null) continue;
    const abs = projectFs.safeResolveUnder(projectRoot, rel);
    if (!abs) continue;
    const st = await fs.stat(abs);
    const zipPath = rel.replace(/\\/g, '/');
    if (st.isFile()) {
      if (zipPath === 'project.json' || zipPath.endsWith('/project.json')) continue;
      archive.file(abs, { name: zipPath });
    } else if (st.isDirectory()) {
      archive.directory(abs, zipPath);
    }
  }
}

module.exports = { addPathsToArchive };
