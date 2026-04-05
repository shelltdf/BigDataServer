const si = require('systeminformation');

let prevNetStats = null;
let prevNetTime = 0;

/** 仪表盘高频轮询时复用最近一次采集，避免每次请求都跑 systeminformation（尤其 networkStats 在部分系统上较耗 CPU） */
let snapshotCache = null;
let snapshotCacheTime = 0;
let snapshotInflight = null;

/**
 * 启动时 si.graphics() 一次后缓存；GPU 型号/显存等不热插拔，无需每次轮询。
 * 占用率等字段为启动时刻快照；设 SYS_METRICS_SKIP_GPU=1 则跳过探测（gpu 始终为 null）。
 */
let gpuStaticCache = null;

function snapshotCacheTtlMs() {
  const n = Number(process.env.SYS_METRICS_CACHE_MS);
  if (Number.isFinite(n) && n >= 0) return n;
  return 5000;
}

function graphicsToGpuList(graphics) {
  const gpus = [];
  if (graphics && Array.isArray(graphics.controllers)) {
    for (const c of graphics.controllers) {
      gpus.push({
        vendor: c.vendor || '',
        model: c.model || '',
        vram: c.vram || null,
        vramDynamic: c.vramDynamic || null,
        utilizationGpu: c.utilizationGpu != null ? c.utilizationGpu : null,
      });
    }
  }
  return gpus.length ? gpus : null;
}

/**
 * 服务启动时调用一次；应在 listen 之前 await，保证首屏仪表盘即有 GPU 信息。
 */
async function probeGpuAtStartup() {
  const v = process.env.SYS_METRICS_SKIP_GPU;
  if (v === '1' || v === 'true') {
    gpuStaticCache = null;
    return;
  }
  try {
    const graphics = await si.graphics();
    gpuStaticCache = graphicsToGpuList(graphics);
  } catch {
    gpuStaticCache = null;
  }
}

function formatBytes(n) {
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB/s`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB/s`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB/s`;
}

async function collectNetworkSpeed() {
  const now = Date.now();
  let stats;
  try {
    stats = await si.networkStats();
  } catch {
    return { rxBytesPerSec: 0, txBytesPerSec: 0, rxBytesTotal: 0, txBytesTotal: 0 };
  }

  let rxTotal = 0;
  let txTotal = 0;
  let rxBytesPerSec = 0;
  let txBytesPerSec = 0;

  for (const s of stats) {
    rxTotal += s.rx_bytes || 0;
    txTotal += s.tx_bytes || 0;
    if (typeof s.rx_sec === 'number' && typeof s.tx_sec === 'number') {
      rxBytesPerSec += s.rx_sec;
      txBytesPerSec += s.tx_sec;
    }
  }

  if (rxBytesPerSec === 0 && txBytesPerSec === 0 && prevNetStats && prevNetTime && stats.length) {
    const dt = (now - prevNetTime) / 1000;
    if (dt > 0.05) {
      for (const s of stats) {
        const p = prevNetStats.find((x) => x.iface === s.iface && x.ifaceName === s.ifaceName);
        if (p) {
          rxBytesPerSec += Math.max(0, (s.rx_bytes || 0) - (p.rx_bytes || 0)) / dt;
          txBytesPerSec += Math.max(0, (s.tx_bytes || 0) - (p.tx_bytes || 0)) / dt;
        }
      }
    }
  }

  prevNetStats = stats.map((s) => ({
    iface: s.iface,
    ifaceName: s.ifaceName,
    rx_bytes: s.rx_bytes,
    tx_bytes: s.tx_bytes,
  }));
  prevNetTime = now;

  return {
    rxBytesPerSec,
    txBytesPerSec,
    rxBytesTotal: rxTotal,
    txBytesTotal: txTotal,
  };
}

async function collectSnapshotUncached() {
  const [load, mem, fsSize, networkSpeed] = await Promise.all([
    si.currentLoad().catch(() => null),
    si.mem().catch(() => null),
    si.fsSize().catch(() => []),
    collectNetworkSpeed(),
  ]);

  let cpu = null;
  if (load && load.cpus?.length) {
    const perCore = load.cpus.map((c) => Math.round((c.load || 0) * 10) / 10);
    const sum = perCore.reduce((a, b) => a + b, 0);
    const loadPercent = Math.round((sum / perCore.length) * 10) / 10;
    cpu = {
      loadPercent,
      loadAvg: load.avgload,
      cores: load.cpus.length,
      perCore,
    };
  } else if (load) {
    cpu = {
      loadPercent: Math.round((load.currentload || 0) * 10) / 10,
      loadAvg: load.avgload,
      cores: load.cpus?.length || 0,
      perCore: (load.cpus || []).map((c) => Math.round((c.load || 0) * 10) / 10),
    };
  }

  const memory = mem
    ? {
        total: mem.total,
        used: mem.used,
        available: mem.available,
        usePercent: mem.total ? Math.round((mem.used / mem.total) * 1000) / 10 : 0,
      }
    : null;

  const rootFs = Array.isArray(fsSize) && fsSize.length ? fsSize[0] : null;
  const disk = rootFs
    ? {
        mount: rootFs.mount,
        usePercent: rootFs.use || 0,
        used: rootFs.used,
        size: rootFs.size,
      }
    : null;

  return {
    cpu,
    memory,
    disk,
    gpu: gpuStaticCache,
    network: networkSpeed,
  };
}

/**
 * 带短时缓存的系统指标；同一时刻多个并发请求会共用一次采集（见 snapshotInflight）。
 */
async function collectSnapshot() {
  const ttl = snapshotCacheTtlMs();
  const now = Date.now();
  if (ttl > 0 && snapshotCache && now - snapshotCacheTime < ttl) {
    return snapshotCache;
  }
  if (snapshotInflight) {
    return snapshotInflight;
  }
  snapshotInflight = (async () => {
    try {
      const snap = await collectSnapshotUncached();
      if (ttl > 0) {
        snapshotCache = snap;
        snapshotCacheTime = Date.now();
      }
      return snap;
    } finally {
      snapshotInflight = null;
    }
  })();
  return snapshotInflight;
}

module.exports = { collectSnapshot, formatBytes, probeGpuAtStartup };
