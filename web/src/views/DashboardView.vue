<template>
  <div class="dash">
    <header class="dash-head">
      <div>
        <h1>服务器仪表盘</h1>
        <p class="muted">实时监控与访问热力。右上角进入项目管理。</p>
      </div>
      <div class="dash-controls">
        <label class="poll-label">
          <span>刷新间隔</span>
          <select v-model.number="pollMs" @change="persistPoll">
            <option v-for="o in pollOptions" :key="o" :value="o">{{ formatPollLabel(o) }}</option>
          </select>
        </label>
        <button type="button" class="btn-refresh" :disabled="loading" @click="load">⟳ 立即刷新</button>
      </div>
    </header>

    <p v-if="loading && !data" class="muted">加载中…</p>
    <p v-else-if="error" class="error">{{ error }}</p>

    <template v-else-if="data">
      <div v-if="data.degraded" class="degraded-banner" role="status">
        当前 Node 进程<strong>未提供</strong> <code>/api/metrics/dashboard</code>（多为<strong>未重启服务</strong>或旧代码）。已用基础状态代替完整监控。请在仓库根目录重启：
        <code>python run.py</code> 或 <code>cd server &amp;&amp; npm start</code>。
      </div>
      <section class="cards">
        <article class="card card-accent">
          <div class="card-icon">◆</div>
          <div class="card-body">
            <div class="card-label">CPU 使用率</div>
            <div class="card-value">{{ cpuMain }}%</div>
            <div class="card-sub">{{ data.cpu?.cores ?? '—' }} 核</div>
            <div v-if="data.cpu?.perCore?.length" class="core-bars">
              <span
                v-for="(c, i) in data.cpu.perCore"
                :key="i"
                class="core-bar"
                :style="{ height: `${Math.min(100, c)}%` }"
                :title="`核心 ${i + 1}: ${c}%`"
              />
            </div>
          </div>
        </article>

        <article class="card card-mem">
          <div class="card-icon">▤</div>
          <div class="card-body">
            <div class="card-label">内存</div>
            <div class="card-value">{{ memPct }}%</div>
            <div class="card-sub">{{ formatBytes(data.memory?.used) }} / {{ formatBytes(data.memory?.total) }}</div>
            <div class="mem-bar">
              <div class="mem-fill" :style="{ width: `${memPct}%` }" />
            </div>
          </div>
        </article>

        <article class="card card-disk">
          <div class="card-icon">◉</div>
          <div class="card-body">
            <div class="card-label">磁盘（主卷）</div>
            <div class="card-value">{{ diskPct }}%</div>
            <div class="card-sub">{{ data.disk?.mount || '—' }}</div>
            <div class="mem-bar disk">
              <div class="mem-fill disk-fill" :style="{ width: `${diskPct}%` }" />
            </div>
          </div>
        </article>

        <article class="card card-net">
          <div class="card-icon">⇅</div>
          <div class="card-body">
            <div class="card-label">网络吞吐</div>
            <div class="net-row">
              <span class="net-tag down">↓</span>
              <span>{{ formatRate(data.network?.rxBytesPerSec) }}</span>
            </div>
            <div class="net-row">
              <span class="net-tag up">↑</span>
              <span>{{ formatRate(data.network?.txBytesPerSec) }}</span>
            </div>
          </div>
        </article>

        <article class="card card-http">
          <div class="card-icon">◎</div>
          <div class="card-body">
            <div class="card-label">本服务 HTTP</div>
            <div class="card-value">{{ data.http?.activeConnections ?? 0 }}</div>
            <div class="card-sub">活跃连接</div>
            <div class="mini-stat">
              <span>累计下行 {{ formatBytes(data.http?.totalBytesIn) }}</span>
              <span>累计上行 {{ formatBytes(data.http?.totalBytesOut) }}</span>
            </div>
          </div>
        </article>

        <article class="card card-gpu">
          <div class="card-icon">▣</div>
          <div class="card-body">
            <div class="card-label">GPU</div>
            <template v-if="data.gpu?.length">
              <div v-for="(g, i) in data.gpu" :key="i" class="gpu-line">
                <div class="gpu-name">{{ g.model || g.vendor || 'GPU' }}</div>
                <div class="gpu-meta">
                  <span v-if="g.vram != null">显存 {{ g.vram }} MB</span>
                  <span v-if="g.utilizationGpu != null">占用 {{ g.utilizationGpu }}%</span>
                  <span v-if="g.vram == null && g.utilizationGpu == null" class="muted">无利用率数据</span>
                </div>
              </div>
            </template>
            <div v-else class="card-sub muted">未检测到或未暴露 GPU 信息</div>
          </div>
        </article>

        <article class="card card-meta">
          <div class="card-icon">◇</div>
          <div class="card-body">
            <div class="card-label">运行信息</div>
            <div class="meta-grid">
              <span>版本</span><strong>{{ data.version }}</strong>
              <span>项目数</span><strong>{{ data.projectCount }}</strong>
              <span>运行时间</span><strong>{{ formatUptime(data.uptimeSeconds) }}</strong>
              <span>时间</span><strong class="sm">{{ formattedTime }}</strong>
            </div>
          </div>
        </article>

        <article class="card card-total-net">
          <div class="card-icon">∑</div>
          <div class="card-body">
            <div class="card-label">系统网络累计</div>
            <div class="mini-stat col">
              <span>接收 {{ formatBytes(data.network?.rxBytesTotal) }}</span>
              <span>发送 {{ formatBytes(data.network?.txBytesTotal) }}</span>
            </div>
          </div>
        </article>
      </section>

      <section class="heat-section">
        <div class="heat-head">
          <h2>页面访问热力</h2>
          <p class="muted sm">按小时统计近 7 天页面 GET 请求（不含 <code>/api/*</code> 轮询）。颜色越深访问越多。</p>
        </div>
        <div class="heat-wrap">
          <div class="heat-y-labels">
            <div v-for="(lab, i) in data.heatmap.rowLabels" :key="i" class="y-lab">{{ lab }}</div>
          </div>
          <div class="heat-main">
            <div class="heat-x-labels">
              <span v-for="h in 24" :key="h" class="x-lab">{{ h - 1 }}</span>
            </div>
            <div class="heat-grid">
              <div v-for="(row, ri) in data.heatmap.matrix" :key="ri" class="heat-row">
                <div
                  v-for="(cell, ci) in row"
                  :key="ci"
                  class="heat-cell"
                  :style="cellStyle(cell, data.heatmap.max)"
                  :title="`第 ${ri + 1} 天 ${ci} 时：${cell} 次`"
                />
              </div>
            </div>
          </div>
        </div>
        <div class="heat-legend">
          <span>少</span>
          <div class="legend-gradient" />
          <span>多</span>
        </div>
      </section>

      <section v-if="data.geoHeatmap" class="geo-section">
        <div class="heat-head">
          <h2>访问地区分布</h2>
          <p class="muted sm">
            按访客 IP 推断的国家/地区聚合（近累计）。需服务端启用 geoip；内网或未知 IP 可能记为「未知」。
            <template v-if="geoTotal">共 {{ geoTotal }} 次可解析访问。</template>
          </p>
        </div>
        <div v-if="!data.geoHeatmap.rows.length" class="geo-empty muted">暂无地区数据</div>
        <ul v-else class="geo-bars">
          <li v-for="(row, i) in data.geoHeatmap.rows" :key="row.code + i" class="geo-row">
            <span class="geo-label" :title="row.code">{{ row.label }}</span>
            <div class="geo-track">
              <div
                class="geo-fill"
                :style="{ width: geoBarWidth(row.count, data.geoHeatmap.max) }"
              />
            </div>
            <span class="geo-count">{{ row.count }}</span>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { fetchDashboardMetrics, type DashboardMetrics } from '../api';

const POLL_KEY = 'bigdata_dashboard_poll_ms';
const pollOptions = [1000, 2000, 5000, 10000, 30000, 60000];

const loading = ref(true);
const error = ref<string | null>(null);
const data = ref<DashboardMetrics | null>(null);

const pollMs = ref(2000);

function readStoredPoll() {
  try {
    const v = Number(localStorage.getItem(POLL_KEY));
    if (pollOptions.includes(v)) pollMs.value = v;
  } catch {
    /* ignore */
  }
}

function persistPoll() {
  try {
    localStorage.setItem(POLL_KEY, String(pollMs.value));
  } catch {
    /* ignore */
  }
  restartPoll();
}

const formattedTime = computed(() => {
  if (!data.value?.timestamp) return '—';
  try {
    return new Date(data.value.timestamp).toLocaleString();
  } catch {
    return data.value.timestamp;
  }
});

const cpuMain = computed(() => {
  const p = data.value?.cpu?.loadPercent;
  return p != null ? Math.min(100, Math.round(p * 10) / 10) : '—';
});

const memPct = computed(() => {
  const m = data.value?.memory;
  if (!m || !m.total) return 0;
  return Math.min(100, Math.round(m.usePercent * 10) / 10);
});

const diskPct = computed(() => {
  const d = data.value?.disk;
  if (!d) return 0;
  return Math.min(100, Math.round((d.usePercent || 0) * 10) / 10);
});

const geoTotal = computed(() => data.value?.geoHeatmap?.total ?? 0);

function geoBarWidth(count: number, max: number) {
  const m = max > 0 ? max : 1;
  return `${Math.min(100, Math.round((count / m) * 1000) / 10)}%`;
}

function cellStyle(count: number, max: number) {
  const m = max > 0 ? max : 1;
  const t = Math.min(1, count / m);
  const light = 88 - t * 52;
  const alpha = 0.15 + t * 0.85;
  return {
    background: `hsla(215, 95%, ${light}%, ${alpha})`,
    borderColor: `hsla(215, 80%, ${light - 15}%, 0.35)`,
  };
}

function formatBytes(n: number | undefined) {
  if (n == null || Number.isNaN(n)) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function formatRate(bps: number | undefined) {
  if (bps == null || Number.isNaN(bps)) return '—';
  if (bps < 1024) return `${bps.toFixed(0)} B/s`;
  if (bps < 1024 * 1024) return `${(bps / 1024).toFixed(1)} KB/s`;
  return `${(bps / 1024 / 1024).toFixed(2)} MB/s`;
}

function formatUptime(sec: number | undefined) {
  if (sec == null) return '—';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (d > 0) return `${d}天 ${h}时 ${m}分`;
  if (h > 0) return `${h}时 ${m}分 ${s}秒`;
  if (m > 0) return `${m}分 ${s}秒`;
  return `${s}秒`;
}

function formatPollLabel(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  if (ms % 1000 === 0) return `${ms / 1000} 秒`;
  return `${ms / 1000} 秒`;
}

async function load() {
  error.value = null;
  const first = !data.value;
  if (first) loading.value = true;
  try {
    data.value = await fetchDashboardMetrics();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

let poll: ReturnType<typeof setInterval> | undefined;

function restartPoll() {
  if (poll !== undefined) {
    window.clearInterval(poll);
    poll = undefined;
  }
  poll = window.setInterval(load, pollMs.value);
}

watch(pollMs, () => {
  restartPoll();
});

onMounted(() => {
  readStoredPoll();
  load();
  restartPoll();
});

onUnmounted(() => {
  if (poll !== undefined) window.clearInterval(poll);
});
</script>

<style scoped>
.dash {
  max-width: 1400px;
  margin: 0 auto;
}
.degraded-banner {
  margin-bottom: 16px;
  padding: 12px 14px;
  border-radius: 10px;
  border: 1px solid #fbbf24;
  background: linear-gradient(180deg, #fffbeb, #fef3c7);
  color: #78350f;
  font-size: 13px;
  line-height: 1.55;
}
.degraded-banner code {
  background: rgba(255, 255, 255, 0.7);
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 12px;
}
.dash-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 20px;
}
.dash-head h1 {
  margin: 0 0 6px;
  font-size: 26px;
  background: linear-gradient(120deg, #0f172a, #0369a1);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.muted {
  color: #64748b;
  margin: 0;
}
.muted.sm {
  font-size: 13px;
  margin-top: 6px;
}
.dash-controls {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.poll-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  color: #334155;
}
.poll-label select {
  font: inherit;
  padding: 8px 12px;
  border-radius: 8px;
  border: 2px solid #cbd5e1;
  background: #fff;
  cursor: pointer;
}
.btn-refresh {
  font: inherit;
  font-weight: 700;
  padding: 8px 16px;
  border-radius: 8px;
  border: 2px solid #0284c7;
  background: linear-gradient(180deg, #38bdf8, #0ea5e9);
  color: #0f172a;
  cursor: pointer;
}
.btn-refresh:hover:not(:disabled) {
  filter: brightness(1.05);
}
.btn-refresh:disabled {
  opacity: 0.5;
  cursor: wait;
}
.error {
  color: #b91c1c;
}

.cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 14px;
  margin-bottom: 28px;
}
.card {
  position: relative;
  border-radius: 14px;
  padding: 16px 16px 16px 18px;
  min-height: 120px;
  border: 1px solid rgba(148, 163, 184, 0.35);
  background: linear-gradient(145deg, #ffffff 0%, #f1f5f9 100%);
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.06);
  overflow: hidden;
}
.card::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 3px;
  background: linear-gradient(90deg, #38bdf8, #6366f1);
  opacity: 0.85;
}
.card-mem::before {
  background: linear-gradient(90deg, #34d399, #059669);
}
.card-disk::before {
  background: linear-gradient(90deg, #fbbf24, #d97706);
}
.card-net::before {
  background: linear-gradient(90deg, #a78bfa, #7c3aed);
}
.card-http::before {
  background: linear-gradient(90deg, #f472b6, #db2777);
}
.card-gpu::before {
  background: linear-gradient(90deg, #2dd4bf, #0d9488);
}
.card-meta::before {
  background: linear-gradient(90deg, #94a3b8, #475569);
}
.card-total-net::before {
  background: linear-gradient(90deg, #818cf8, #4338ca);
}
.card-icon {
  position: absolute;
  top: 12px;
  right: 14px;
  font-size: 22px;
  opacity: 0.35;
  color: #0f172a;
}
.card-label {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #64748b;
  margin-bottom: 6px;
}
.card-value {
  font-size: 28px;
  font-weight: 800;
  color: #0f172a;
  line-height: 1.1;
}
.card-sub {
  font-size: 12px;
  color: #475569;
  margin-top: 4px;
  word-break: break-all;
}
.core-bars {
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 36px;
  margin-top: 10px;
}
.core-bar {
  flex: 1;
  min-width: 4px;
  max-width: 14px;
  background: linear-gradient(180deg, #38bdf8, #0284c7);
  border-radius: 2px 2px 0 0;
  align-self: flex-end;
}
.mem-bar {
  height: 8px;
  background: #e2e8f0;
  border-radius: 999px;
  margin-top: 10px;
  overflow: hidden;
}
.mem-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #34d399, #059669);
  transition: width 0.35s ease;
}
.disk-fill {
  background: linear-gradient(90deg, #fbbf24, #ea580c);
}
.net-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 15px;
  font-weight: 700;
  color: #1e293b;
  margin-top: 6px;
}
.net-tag {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  font-size: 14px;
}
.net-tag.down {
  background: #dbeafe;
  color: #1d4ed8;
}
.net-tag.up {
  background: #fce7f3;
  color: #be185d;
}
.mini-stat {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 8px;
  font-size: 11px;
  color: #475569;
}
.mini-stat.col {
  font-size: 12px;
}
.gpu-line {
  margin-top: 8px;
}
.gpu-name {
  font-size: 13px;
  font-weight: 700;
  color: #0f172a;
}
.gpu-meta {
  font-size: 11px;
  color: #64748b;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 2px;
}
.meta-grid {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 6px 12px;
  font-size: 12px;
  margin-top: 8px;
  align-items: baseline;
}
.meta-grid span {
  color: #64748b;
}
.meta-grid strong {
  color: #0f172a;
}
.meta-grid strong.sm {
  font-size: 11px;
  font-weight: 600;
}

.heat-section {
  background: linear-gradient(180deg, #ffffff, #f8fafc);
  border: 1px solid #e2e8f0;
  border-radius: 16px;
  padding: 18px 20px 22px;
  box-shadow: 0 12px 40px rgba(15, 23, 42, 0.06);
}
.heat-head h2 {
  margin: 0 0 4px;
  font-size: 18px;
  color: #0f172a;
}
.heat-wrap {
  display: flex;
  gap: 8px;
  margin-top: 14px;
  overflow-x: auto;
}
.heat-y-labels {
  display: flex;
  flex-direction: column;
  justify-content: space-around;
  padding-top: 22px;
  flex-shrink: 0;
}
.y-lab {
  font-size: 10px;
  color: #64748b;
  height: 14px;
  line-height: 14px;
  text-align: right;
  width: 52px;
}
.heat-main {
  flex: 1;
  min-width: 0;
}
.heat-x-labels {
  display: grid;
  grid-template-columns: repeat(24, 1fr);
  gap: 1px;
  margin-bottom: 4px;
  padding-left: 2px;
}
.x-lab {
  font-size: 9px;
  color: #94a3b8;
  text-align: center;
}
.heat-grid {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.heat-row {
  display: grid;
  grid-template-columns: repeat(24, 1fr);
  gap: 2px;
}
.heat-cell {
  aspect-ratio: 1;
  min-width: 0;
  border-radius: 3px;
  border: 1px solid rgba(148, 163, 184, 0.25);
  transition: transform 0.15s ease;
}
.heat-cell:hover {
  transform: scale(1.15);
  z-index: 1;
}
.geo-section {
  margin-top: 24px;
  background: linear-gradient(180deg, #ffffff, #f0fdf4);
  border: 1px solid #d1fae5;
  border-radius: 16px;
  padding: 18px 20px 22px;
  box-shadow: 0 12px 40px rgba(15, 23, 42, 0.06);
}
.geo-empty {
  margin-top: 12px;
  font-size: 13px;
}
.geo-bars {
  list-style: none;
  margin: 14px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 320px;
  overflow-y: auto;
}
.geo-row {
  display: grid;
  grid-template-columns: minmax(72px, 120px) 1fr minmax(40px, 56px);
  align-items: center;
  gap: 10px;
  font-size: 13px;
}
.geo-label {
  font-weight: 600;
  color: #0f172a;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.geo-track {
  height: 10px;
  background: #e2e8f0;
  border-radius: 999px;
  overflow: hidden;
}
.geo-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #34d399, #059669);
  transition: width 0.35s ease;
}
.geo-count {
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: #475569;
  font-size: 12px;
}
.heat-legend {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
  font-size: 11px;
  color: #64748b;
}
.legend-gradient {
  flex: 1;
  height: 8px;
  border-radius: 999px;
  background: linear-gradient(90deg, hsla(215, 95%, 88%, 0.2), hsla(215, 95%, 36%, 0.95));
  max-width: 200px;
}
code {
  font-size: 0.9em;
  background: #e2e8f0;
  padding: 1px 5px;
  border-radius: 4px;
}
</style>
