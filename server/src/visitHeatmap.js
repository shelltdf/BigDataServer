const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const FILE_NAME = 'visit-heatmap.json';

function hourKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  return `${y}-${m}-${day}T${h}`;
}

async function load(dataDir) {
  const f = path.join(dataDir, FILE_NAME);
  try {
    const raw = await fs.readFile(f, 'utf8');
    const j = JSON.parse(raw);
    return j && typeof j.hourly === 'object' ? j.hourly : {};
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw e;
  }
}

async function save(dataDir, hourly) {
  const f = path.join(dataDir, FILE_NAME);
  const tmp = `${f}.${crypto.randomUUID()}.tmp`;
  const body = JSON.stringify({ hourly, updatedAt: new Date().toISOString() }, null, 2);
  await fs.writeFile(tmp, body, 'utf8');
  await fs.rename(tmp, f);
}

function parseHourKey(k) {
  const m = String(k).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2})$/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), 0, 0, 0);
}

function trimOld(hourly, keepDays = 10) {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - keepDays);
  const out = {};
  for (const k of Object.keys(hourly)) {
    const d = parseHourKey(k);
    if (d && d.getTime() >= cutoff.getTime()) {
      out[k] = hourly[k];
    }
  }
  return out;
}

function buildMatrix(hourly) {
  const matrix = [];
  let max = 0;
  for (let row = 0; row < 7; row++) {
    const rowData = [];
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (6 - row));
    for (let h = 0; h < 24; h++) {
      const dd = new Date(d);
      dd.setHours(h, 0, 0, 0);
      const k = hourKey(dd);
      const v = hourly[k] || 0;
      if (v > max) max = v;
      rowData.push(v);
    }
    matrix.push(rowData);
  }
  return { matrix, max };
}

let hourlyCache = {};
let saveTimer = null;
let dataDirRef = null;

async function init(dataDir) {
  dataDirRef = dataDir;
  hourlyCache = await load(dataDir);
}

function scheduleSave() {
  if (!dataDirRef) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    try {
      hourlyCache = trimOld(hourlyCache);
      await save(dataDirRef, hourlyCache);
    } catch (e) {
      console.error('visitHeatmap save failed', e.message);
    }
  }, 800);
}

function incrementVisit() {
  const k = hourKey(new Date());
  hourlyCache[k] = (hourlyCache[k] || 0) + 1;
  scheduleSave();
}

function getHeatmap() {
  const { matrix, max } = buildMatrix(hourlyCache);
  const rowLabels = [];
  for (let row = 0; row < 7; row++) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (6 - row));
    rowLabels.push(
      `${d.getMonth() + 1}/${d.getDate()} ${['日', '一', '二', '三', '四', '五', '六'][d.getDay()]}`
    );
  }
  return {
    matrix,
    max,
    rowLabels,
    columnLabels: Array.from({ length: 24 }, (_, i) => `${i}`),
  };
}

module.exports = {
  init,
  incrementVisit,
  getHeatmap,
};
