<template>
  <div class="dash">
    <header class="dash-head">
      <div>
        <h1>{{ t('dashboard.title') }}</h1>
        <p class="muted">{{ t('dashboard.subtitle') }}</p>
      </div>
      <div class="dash-controls">
        <label class="poll-label">
          <span>{{ t('dashboard.pollInterval') }}</span>
          <select v-model.number="pollMs" @change="persistPoll">
            <option v-for="o in pollOptions" :key="o" :value="o">{{ formatPollLabel(o) }}</option>
          </select>
        </label>
        <button type="button" class="btn-refresh" :disabled="loading" @click="refreshNow">
          ⟳ {{ t('dashboard.refreshNow') }}
        </button>
        <DashboardPollCooldown
          v-if="data"
          :next-refresh-at="nextRefreshAt"
          :poll-ms="pollMs"
          :loading="loading"
        />
      </div>
    </header>

    <p v-if="loading && !data" class="muted">{{ t('dashboard.loading') }}</p>
    <p v-else-if="error" class="error">{{ error }}</p>

    <template v-else-if="data">
      <div v-if="data.degraded" class="degraded-banner" role="status">
        {{ t('dashboard.degraded') }}
      </div>
      <section class="cards">
        <article class="card card-accent">
          <div class="card-icon">◆</div>
          <div class="card-body">
            <div class="card-label">{{ t('dashboard.cpu') }}</div>
            <div class="card-value">{{ cpuMain }}%</div>
            <div class="card-sub">{{ data.cpu?.cores ?? '—' }} {{ t('dashboard.cores') }}</div>
            <div v-if="data.cpu?.perCore?.length" class="core-bars">
              <span
                v-for="(c, i) in data.cpu.perCore"
                :key="i"
                class="core-bar"
                :style="{ height: `${Math.min(100, c)}%` }"
                :title="coreTitle(i, c)"
              />
            </div>
          </div>
        </article>

        <article class="card card-mem">
          <div class="card-icon">▤</div>
          <div class="card-body">
            <div class="card-label">{{ t('dashboard.memory') }}</div>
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
            <div class="card-label">{{ t('dashboard.disk') }}</div>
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
            <div class="card-label">{{ t('dashboard.netThroughput') }}</div>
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
            <div class="card-label">{{ t('dashboard.httpService') }}</div>
            <div class="card-value">{{ data.http?.activeConnections ?? 0 }}</div>
            <div class="card-sub">{{ t('dashboard.activeConns') }}</div>
            <div class="mini-stat">
              <span>{{ t('dashboard.bytesIn') }} {{ formatBytes(data.http?.totalBytesIn) }}</span>
              <span>{{ t('dashboard.bytesOut') }} {{ formatBytes(data.http?.totalBytesOut) }}</span>
            </div>
          </div>
        </article>

        <article class="card card-gpu">
          <div class="card-icon">▣</div>
          <div class="card-body">
            <div class="card-label">{{ t('dashboard.gpu') }}</div>
            <template v-if="data.gpu?.length">
              <div v-for="(g, i) in data.gpu" :key="i" class="gpu-line">
                <div class="gpu-name">{{ g.model || g.vendor || 'GPU' }}</div>
                <div class="gpu-meta">
                  <span v-if="g.vram != null">{{ t('dashboard.vram').replace('{n}', String(g.vram)) }}</span>
                  <span v-if="g.utilizationGpu != null">{{ t('dashboard.gpuUtil').replace('{n}', String(g.utilizationGpu)) }}</span>
                  <span v-if="g.vram == null && g.utilizationGpu == null" class="muted">{{ t('dashboard.gpuNone') }}</span>
                </div>
              </div>
            </template>
            <div v-else class="card-sub muted">{{ t('dashboard.gpuNone') }}</div>
          </div>
        </article>

        <article class="card card-meta">
          <div class="card-icon">◇</div>
          <div class="card-body">
            <div class="card-label">{{ t('dashboard.runInfo') }}</div>
            <div class="meta-grid">
              <span>{{ t('dashboard.version') }}</span><strong>{{ data.version }}</strong>
              <span>{{ t('dashboard.projectCount') }}</span><strong>{{ data.projectCount }}</strong>
              <span>{{ t('dashboard.uptime') }}</span><strong>{{ formatUptime(data.uptimeSeconds) }}</strong>
              <span>{{ t('dashboard.time') }}</span><strong class="sm">{{ formattedTime }}</strong>
            </div>
          </div>
        </article>

        <article class="card card-total-net">
          <div class="card-icon">∑</div>
          <div class="card-body">
            <div class="card-label">{{ t('dashboard.sysNetTotal') }}</div>
            <div class="mini-stat col">
              <span>{{ t('dashboard.rx') }} {{ formatBytes(data.network?.rxBytesTotal) }}</span>
              <span>{{ t('dashboard.tx') }} {{ formatBytes(data.network?.txBytesTotal) }}</span>
            </div>
          </div>
        </article>
      </section>

      <section class="heat-section">
        <div class="heat-head">
          <h2>{{ t('dashboard.heatTitle') }}</h2>
          <p class="muted sm">{{ t('dashboard.heatHint') }}</p>
        </div>
        <div class="heat-wrap">
          <div class="heat-y-labels">
            <div v-for="(lab, i) in heatRowLabels" :key="i" class="y-lab">{{ lab }}</div>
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
                  :title="heatCellTitle(ri, ci, cell)"
                />
              </div>
            </div>
          </div>
        </div>
        <div class="heat-legend">
          <span>{{ t('dashboard.heatLegendLow') }}</span>
          <div class="legend-gradient" />
          <span>{{ t('dashboard.heatLegendHigh') }}</span>
        </div>
      </section>

      <section v-if="data.geoHeatmap" class="geo-section">
        <div class="heat-head">
          <h2>{{ t('dashboard.geoTitle') }}</h2>
          <p class="muted sm">
            {{ t('dashboard.geoHint') }}
            <template v-if="geoTotal">{{ t('dashboard.geoTotal').replace('{n}', String(geoTotal)) }}</template>
          </p>
        </div>
        <div v-if="!data.geoHeatmap.rows.length" class="geo-empty muted">{{ t('dashboard.geoEmpty') }}</div>
        <template v-else>
          <GeoWorldHeatmap
            :rows="data.geoHeatmap.rows"
            :max="data.geoHeatmap.max"
            :hint="t('dashboard.geoMapHint')"
          />
          <ul class="geo-bars">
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
        </template>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { fetchDashboardMetrics, type DashboardMetrics } from '../api';
import DashboardPollCooldown from '../components/DashboardPollCooldown.vue';
import GeoWorldHeatmap from '../components/GeoWorldHeatmap.vue';
import { useI18n } from '../i18n';

const { t, isZh, locale } = useI18n();

const POLL_KEY = 'bigdata_dashboard_poll_ms';
const pollOptions = [2000, 5000, 8000, 10000, 30000, 60000];

const loading = ref(true);
const error = ref<string | null>(null);
const data = ref<DashboardMetrics | null>(null);

/** 默认 2s（可在下拉框调整；过短间隔会加重服务端采集与 CPU） */
const pollMs = ref(2000);

const nextRefreshAt = ref(0);
let pollTimer: ReturnType<typeof setTimeout> | undefined;

function bumpNextRefresh(): void {
  nextRefreshAt.value = Date.now() + pollMs.value;
}

function clearPollTimer(): void {
  if (pollTimer !== undefined) {
    window.clearTimeout(pollTimer);
    pollTimer = undefined;
  }
}

function scheduleNextPoll(): void {
  clearPollTimer();
  pollTimer = window.setTimeout(async () => {
    await load();
    bumpNextRefresh();
    scheduleNextPoll();
  }, pollMs.value);
}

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

/** 按界面语言生成本周日期标签（不依赖服务端中文星期） */
const heatRowLabels = computed(() => {
  const matrix = data.value?.heatmap?.matrix;
  const rows = matrix?.length ?? 7;
  const loc = locale.value === 'zh' ? 'zh-CN' : 'en-US';
  const labels: string[] = [];
  for (let row = 0; row < rows; row++) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (rows - 1 - row));
    labels.push(
      d.toLocaleDateString(loc, { month: 'numeric', day: 'numeric', weekday: 'short' })
    );
  }
  return labels;
});

function coreTitle(i: number, c: number) {
  return t('dashboard.coreTitle').replace('{n}', String(i + 1)).replace('{p}', String(c));
}

function heatCellTitle(ri: number, ci: number, n: number) {
  return t('dashboard.heatCellTitle')
    .replace('{day}', String(ri + 1))
    .replace('{hour}', String(ci))
    .replace('{n}', String(n));
}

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
  if (isZh.value) {
    if (d > 0) return `${d}天 ${h}时 ${m}分`;
    if (h > 0) return `${h}时 ${m}分 ${s}秒`;
    if (m > 0) return `${m}分 ${s}秒`;
    return `${s}秒`;
  }
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function formatPollLabel(ms: number): string {
  if (ms < 1000) return `${ms} ${t('dashboard.ms')}`;
  if (ms % 1000 === 0) return `${ms / 1000} ${t('dashboard.sec')}`;
  return `${ms / 1000} ${t('dashboard.sec')}`;
}

async function load() {
  error.value = null;
  const first = !data.value;
  if (first) loading.value = true;
  try {
    data.value = await fetchDashboardMetrics();
  } catch (e) {
    error.value = e instanceof Error ? e.message : t('dashboard.loadError');
  } finally {
    loading.value = false;
  }
}

async function refreshNow() {
  clearPollTimer();
  await load();
  bumpNextRefresh();
  scheduleNextPoll();
}

function restartPoll() {
  clearPollTimer();
  bumpNextRefresh();
  scheduleNextPoll();
}

watch(pollMs, () => {
  restartPoll();
});

onMounted(async () => {
  readStoredPoll();
  await load();
  bumpNextRefresh();
  scheduleNextPoll();
});

onUnmounted(() => {
  clearPollTimer();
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
  /* 避免仅在溢出时出现滚动条导致整段热力宽度跳变 */
  scrollbar-gutter: stable;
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
  transition: box-shadow 0.15s ease;
}
/* 不用 scale，避免右下角格子放大撑出容器、突然出现滚动条造成 UI 跳变 */
.heat-cell:hover {
  z-index: 1;
  box-shadow: inset 0 0 0 2px rgba(14, 165, 233, 0.9);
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
