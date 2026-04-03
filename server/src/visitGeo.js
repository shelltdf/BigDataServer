const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

let geoipLite = null;
try {
  geoipLite = require('geoip-lite');
} catch {
  console.warn('visitGeo: geoip-lite not installed; geographic heatmap disabled');
}

const FILE_NAME = 'visit-geo.json';

/** @type {Record<string, number>} */
let countryCounts = {};
let saveTimer = null;
let dataDirRef = null;

function getClientIp(req) {
  const xf = req.headers['x-forwarded-for'];
  if (typeof xf === 'string' && xf.trim()) {
    return xf.split(',')[0].trim();
  }
  const ra = req.socket?.remoteAddress || '';
  if (typeof ra === 'string' && ra.startsWith('::ffff:')) {
    return ra.slice(7);
  }
  return ra || '';
}

function isProbablyPrivateIp(ip) {
  if (!ip || ip === '::1' || ip === '127.0.0.1') return true;
  if (ip.startsWith('10.')) return true;
  if (ip.startsWith('192.168.')) return true;
  const m = /^172\.(\d+)\./.exec(ip);
  if (m) {
    const n = Number(m[1]);
    if (n >= 16 && n <= 31) return true;
  }
  return false;
}

async function load(dataDir) {
  const f = path.join(dataDir, FILE_NAME);
  try {
    const raw = await fs.readFile(f, 'utf8');
    const j = JSON.parse(raw);
    return j && typeof j.countries === 'object' ? j.countries : {};
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw e;
  }
}

async function save(dataDir, countries) {
  const f = path.join(dataDir, FILE_NAME);
  const tmp = `${f}.${crypto.randomUUID()}.tmp`;
  const body = JSON.stringify({ countries, updatedAt: new Date().toISOString() }, null, 2);
  await fs.writeFile(tmp, body, 'utf8');
  await fs.rename(tmp, f);
}

function scheduleSave() {
  if (!dataDirRef) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    try {
      await save(dataDirRef, countryCounts);
    } catch (e) {
      console.error('visitGeo save failed', e.message);
    }
  }, 800);
}

async function init(dataDir) {
  dataDirRef = dataDir;
  countryCounts = await load(dataDir);
}

function incrementVisit(req) {
  if (!geoipLite) return;
  const ip = getClientIp(req);
  let code = 'LAN';
  if (ip && !isProbablyPrivateIp(ip)) {
    const g = geoipLite.lookup(ip);
    code = g && g.country ? g.country : 'ZZ';
  }
  countryCounts[code] = (countryCounts[code] || 0) + 1;
  scheduleSave();
}

/** ISO 3166-1 alpha-2 → 英文简称（展示用） */
const REGION_EN = {
  CN: 'China',
  US: 'United States',
  JP: 'Japan',
  DE: 'Germany',
  GB: 'United Kingdom',
  FR: 'France',
  KR: 'Korea',
  RU: 'Russia',
  BR: 'Brazil',
  IN: 'India',
  AU: 'Australia',
  CA: 'Canada',
  ZZ: 'Unknown',
  LAN: 'Local / private',
};

function getGeoHeatmap() {
  const entries = Object.entries(countryCounts).map(([code, count]) => ({
    code,
    count,
    label: REGION_EN[code] || code,
  }));
  entries.sort((a, b) => b.count - a.count);
  const max = entries.length ? Math.max(...entries.map((e) => e.count)) : 0;
  return {
    rows: entries.slice(0, 40),
    max,
    total: entries.reduce((s, e) => s + e.count, 0),
  };
}

module.exports = {
  init,
  incrementVisit,
  getGeoHeatmap,
};
