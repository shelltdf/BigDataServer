const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs/promises');
const registry = require('../src/registry');

test('registry create list update delete', async () => {
  const dir = path.join(__dirname, 'fixture-data');
  await fs.rm(dir, { recursive: true, force: true });
  await registry.ensureServerConfigFile(dir);

  const p = await registry.createProject(dir, { name: 'demo', type: 'static' });
  assert.ok(p.id);
  assert.equal(p.type, 'static');
  assert.ok(path.isAbsolute(p.storagePath));
  assert.ok(path.isAbsolute(p.configPath));
  assert.ok(p.storagePathRelative);
  assert.ok(p.configPathRelative);
  const cfgRaw = await fs.readFile(
    path.join(dir, 'projects', p.id, 'project.json'),
    'utf8'
  );
  const cfg = JSON.parse(cfgRaw);
  assert.equal(cfg.schemaVersion, 1);
  assert.ok(cfg.settings && cfg.settings.static);

  const list = await registry.listProjects(dir);
  assert.equal(list.length, 1);

  const u = await registry.updateProject(dir, p.id, { name: 'renamed' });
  assert.equal(u.name, 'renamed');

  const ok = await registry.deleteProject(dir, p.id);
  assert.equal(ok, true);
  const after = await registry.listProjects(dir);
  assert.equal(after.length, 0);

  await fs.rm(dir, { recursive: true, force: true });
});
