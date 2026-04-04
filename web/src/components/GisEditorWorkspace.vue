<template>
  <div class="gis-wrap">
    <div class="gis-workspace">
    <aside class="gis-col gis-layers">
      <div class="col-head">图层</div>
      <div class="layer-tools">
        <button type="button" class="btn-add" @click="addLayerOpen = true">＋ 添加图层</button>
      </div>
      <ul class="layer-list">
        <li
          v-for="layer in layers"
          :key="layer.id"
          class="layer-item"
          :class="{ active: layer.id === selectedLayerId }"
          @click="selectedLayerId = layer.id"
        >
          <label class="vis" @click.stop>
            <input v-model="layer.visible" type="checkbox" />
          </label>
          <span class="layer-ico">{{ layerTypeIcon(layer.type) }}</span>
          <span class="layer-name">{{ layer.name }}</span>
          <button type="button" class="btn-rm" title="移除" @click.stop="removeLayer(layer.id)">×</button>
        </li>
      </ul>
      <p v-if="!layers.length" class="layer-hint">暂无图层，点击「添加图层」开始编辑。</p>
    </aside>

    <section class="gis-col gis-canvas">
      <div class="gis-service-panel" role="region" :aria-label="t('gis.servicePanel')">
        <div class="gis-service-head">{{ t('gis.servicePanel') }}</div>
        <div class="gis-service-body">
          <div class="tms-actions-row">
            <button type="button" class="btn-tms" :disabled="togglingTms" @click="toggleTms">
              {{ tmsEnabled ? t('gis.stopTms') : t('gis.startTms') }}
            </button>
            <button type="button" class="btn-tms-sec" @click="openTmsSettings">{{ t('gis.tmsSettings') }}</button>
            <button
              type="button"
              class="btn-tms-sec"
              :class="{ on: tmsForceCache }"
              :disabled="togglingTmsCache"
              @click="toggleTmsForceCache"
            >
              {{ tmsForceCache ? t('gis.tmsForceCacheOn') : t('gis.tmsForceCache') }}
            </button>
          </div>
          <div class="preview-url-block">
            <div class="preview-url-line">
              <span class="url-label">{{ t('gis.previewServiceUrl') }}</span>
              <code class="url-value">{{ previewXyzUrl }}</code>
            </div>
            <div class="preview-url-line">
              <span class="url-label">{{ t('gis.previewTmsUrl') }}</span>
              <code class="url-value">{{ previewTmsUrl }}</code>
            </div>
            <p class="preview-url-note">{{ t('gis.xyzNotFilesHint') }}</p>
          </div>
          <div v-if="tmsEnabled" class="tms-warm-panel">
            <div class="tms-warm-title">{{ t('gis.tileWarmTitle') }}</div>
            <p v-if="!tmsForceCache" class="tms-warm-hint">{{ t('gis.tileWarmNeedCache') }}</p>
            <template v-else>
              <div class="tms-warm-controls">
                <label class="tms-warm-label">
                  {{ t('gis.tileWarmMinZ') }}
                  <input v-model.number="warmMinZ" class="tms-warm-inp" type="number" min="0" max="22" />
                </label>
                <label class="tms-warm-label">
                  {{ t('gis.tileWarmMaxZ') }}
                  <input v-model.number="warmMaxZ" class="tms-warm-inp" type="number" min="0" max="22" />
                </label>
                <label class="tms-warm-label">
                  {{ t('gis.tileWarmConcurrency') }}
                  <input v-model.number="warmConcurrency" class="tms-warm-inp" type="number" min="1" max="64" />
                </label>
                <button
                  type="button"
                  class="btn-tms-warm"
                  :disabled="warmStarting || warmStatus?.active === true"
                  @click="startTileWarm"
                >
                  {{ t('gis.tileWarmStart') }}
                </button>
                <button
                  type="button"
                  class="btn-tms-warm-stop"
                  :disabled="warmStatus?.active !== true"
                  @click="stopTileWarm"
                >
                  {{ t('gis.tileWarmStop') }}
                </button>
              </div>
              <div v-if="warmStatus && (warmStatus.total > 0 || warmStatus.active)" class="tms-warm-progress-block">
                <div
                  class="tms-warm-progress-track"
                  role="progressbar"
                  :aria-valuenow="warmProgressPct"
                  aria-valuemin="0"
                  aria-valuemax="100"
                >
                  <div class="tms-warm-progress-bar" :style="{ width: warmProgressPct + '%' }" />
                </div>
                <span class="tms-warm-progress-label"
                  >{{ warmProgressPct }}% · {{ warmStatus.done }} / {{ warmStatus.total }}</span
                >
                <div v-if="warmStatus.startedAt != null || warmStatus.active" class="tms-warm-meta">
                  <div class="tms-warm-meta-row">
                    <span class="tms-warm-meta-k">{{ t('gis.tileWarmStartedAt') }}</span>
                    <span class="tms-warm-meta-v">{{ formatWarmDateTime(warmStatus.startedAt) }}</span>
                  </div>
                  <div class="tms-warm-meta-row">
                    <span class="tms-warm-meta-k">{{ t('gis.tileWarmElapsed') }}</span>
                    <span class="tms-warm-meta-v">{{ formatWarmDuration(warmStatus.elapsedMs) }}</span>
                  </div>
                  <div v-if="warmStatus.active && warmStatus.etaMs != null" class="tms-warm-meta-row">
                    <span class="tms-warm-meta-k">{{ t('gis.tileWarmEtaEnd') }}</span>
                    <span class="tms-warm-meta-v">{{ formatWarmDateTime(warmStatus.estimatedEndAt) }}</span>
                    <span class="tms-warm-meta-sub">({{ formatWarmDuration(warmStatus.etaMs) }})</span>
                  </div>
                  <div v-if="warmStatus.concurrency != null" class="tms-warm-meta-row">
                    <span class="tms-warm-meta-k">{{ t('gis.tileWarmConcurrency') }}</span>
                    <span class="tms-warm-meta-v">{{ warmStatus.concurrency }}</span>
                  </div>
                  <div v-if="warmStatus.bottleneck" class="tms-warm-meta-row tms-warm-meta-bn">
                    <span class="tms-warm-meta-k">{{ t('gis.tileWarmBottleneck') }}</span>
                    <span class="tms-warm-meta-v"
                      >{{ warmBottleneckLabel(warmStatus.bottleneck.key) }} · {{ warmStatus.bottleneck.avgMs }} ms</span
                    >
                  </div>
                </div>
                <span v-if="warmStatus.error" class="tms-warm-err">{{ warmStatus.error }}</span>
                <span v-else-if="warmStatus.cancelled && !warmStatus.active" class="tms-warm-muted">{{
                  t('gis.tileWarmCancelled')
                }}</span>
              </div>
            </template>
          </div>
        </div>
      </div>

      <div ref="previewHostRef" class="preview-host">
        <div class="canvas-toolbar">
          <span class="preview-label">{{ t('gis.preview') }}</span>
          <div class="canvas-toolbar-mid">
            <div class="mode-toggle" role="tablist" :aria-label="t('gis.viewMode')">
              <button
                type="button"
                role="tab"
                :aria-selected="viewMode === '2d'"
                :class="{ on: viewMode === '2d' }"
                @click="viewMode = '2d'"
              >
                2D
              </button>
              <button
                type="button"
                role="tab"
                :aria-selected="viewMode === '3d'"
                :class="{ on: viewMode === '3d' }"
                @click="viewMode = '3d'"
              >
                3D
              </button>
            </div>
          </div>
          <button
            type="button"
            class="btn-icon btn-fullscreen"
            :title="t('gis.fullscreen')"
            :aria-label="t('gis.fullscreen')"
            :aria-pressed="isPreviewFullscreen"
            @click="togglePreviewFullscreen"
          >
            <svg
              v-if="!isPreviewFullscreen"
              class="fs-ico"
              viewBox="0 0 24 24"
              width="20"
              height="20"
              aria-hidden="true"
            >
              <path
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"
              />
            </svg>
            <svg v-else class="fs-ico" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"
              />
            </svg>
          </button>
        </div>
        <div class="canvas-frame">
          <div v-if="!tmsEnabled" class="map-placeholder">
            <p>{{ t('gis.mapNeedTms') }}</p>
          </div>
          <div v-else ref="mapContainerRef" class="map-container" />
        </div>
      </div>
    </section>

    <aside class="gis-col gis-props">
      <div class="col-head">属性</div>
      <div v-if="!selectedLayer" class="props-placeholder">选择左侧图层以编辑属性。</div>
      <form v-else class="props-form" @submit.prevent="emitSave">
        <label>
          名称
          <input v-model="selectedLayer.name" type="text" />
        </label>
        <label>
          类型
          <select v-model="selectedLayer.type" :disabled="!!selectedLayer.source">
            <option value="vector">矢量</option>
            <option value="raster">栅格</option>
            <option value="terrain">地形</option>
          </select>
        </label>
        <div v-if="selectedLayer.source" class="props-upload">
          <span class="props-upload-label">{{ t('gis.uploadFile') }}</span>
          <p class="props-upload-limit">{{ t('gis.uploadLimitPrefix') }} {{ uploadLimitDisplay }}{{ t('gis.uploadLimitSuffix') }}</p>
          <div class="props-upload-row">
            <label class="btn-file" :class="{ disabled: uploadBusy }">
              <input
                type="file"
                class="sr-only"
                :disabled="uploadBusy"
                :accept="layerFileAccept(selectedLayer.source)"
                @change="onLayerFileChange($event, selectedLayer.id)"
              />
              {{ uploadBusy ? t('gis.uploading') : t('gis.chooseFile') }}
            </label>
            <span v-if="selectedLayer.uploadFileName" class="props-file-name" :title="selectedLayer.uploadFileName">{{
              selectedLayer.uploadFileName
            }}</span>
            <span v-else class="props-file-empty">{{ t('gis.uploadFileEmpty') }}</span>
          </div>
          <div
            v-if="uploadBusy && uploadingLayerId === selectedLayer.id"
            class="upload-progress-wrap"
            role="progressbar"
            :aria-valuenow="uploadProgress"
            aria-valuemin="0"
            aria-valuemax="100"
          >
            <div class="upload-progress-track">
              <div class="upload-progress-bar" :style="{ width: uploadProgress + '%' }" />
            </div>
            <span class="upload-progress-text">{{ uploadProgress }}%</span>
          </div>
          <p v-if="uploadError && uploadErrorLayerId === selectedLayer.id" class="upload-err">{{ uploadError }}</p>
          <p v-if="selectedLayer.uploadRelPath" class="props-server-path">
            <span class="props-server-label">{{ t('gis.storedOnServer') }}:</span>
            <code>{{ selectedLayer.uploadRelPath }}</code>
          </p>
          <div v-if="selectedLayer.uploadMeta" class="props-meta">
            <div class="props-meta-title">{{ t('gis.uploadDetails') }}</div>
            <dl class="props-meta-dl">
              <dt>{{ t('gis.fileSize') }}</dt>
              <dd>{{ formatBytes(selectedLayer.uploadMeta.sizeBytes) }}</dd>
              <template v-if="selectedLayer.uploadMeta.mtime">
                <dt>{{ t('gis.serverMtime') }}</dt>
                <dd>{{ selectedLayer.uploadMeta.mtime }}</dd>
              </template>
              <template v-if="selectedLayer.uploadMeta.gis?.parseError">
                <dt>{{ t('gis.gisInfo') }}</dt>
                <dd class="props-meta-warn">{{ selectedLayer.uploadMeta.gis.parseError }}</dd>
              </template>
              <template v-else-if="selectedLayer.uploadMeta.gis && selectedLayer.uploadMeta.gis.width != null">
                <dt>{{ t('gis.rasterSize') }}</dt>
                <dd>{{ selectedLayer.uploadMeta.gis.width }} × {{ selectedLayer.uploadMeta.gis.height }}</dd>
                <dt>{{ t('gis.bbox') }}</dt>
                <dd class="props-meta-mono">{{ formatBbox(selectedLayer.uploadMeta.gis.bbox) }}</dd>
                <template v-if="selectedLayer.uploadMeta.gis.epsg != null && selectedLayer.uploadMeta.gis.epsg !== 0">
                  <dt>{{ t('gis.epsg') }}</dt>
                  <dd>EPSG:{{ selectedLayer.uploadMeta.gis.epsg }}</dd>
                </template>
                <template v-if="selectedLayer.uploadMeta.gis.samples != null">
                  <dt>{{ t('gis.bands') }}</dt>
                  <dd>{{ selectedLayer.uploadMeta.gis.samples }}</dd>
                </template>
              </template>
            </dl>

            <div v-if="showPyramidSection" class="props-pyramid-section">
              <div class="props-meta-subtitle">{{ t('gis.pyramidSectionTitle') }}</div>
              <template v-if="selectedLayer.uploadMeta.gis?.parseError">
                <p class="props-meta-warn props-pyramid-body">{{ t('gis.pyramidParseBlocked') }}</p>
              </template>
              <template v-else-if="!selectedLayer.uploadMeta.gis || selectedLayer.uploadMeta.gis.width == null">
                <p class="props-meta-muted props-pyramid-body">{{ t('gis.pyramidMetaPending') }}</p>
              </template>
              <template v-else>
                <p v-if="(selectedLayer.uploadMeta.gis.pyramid?.imageCount ?? 0) <= 1" class="props-pyramid-body">
                  {{ t('gis.pyramidNone') }}
                </p>
                <ul v-else class="props-pyramid-levels props-pyramid-body">
                  <li v-for="lv in selectedLayer.uploadMeta.gis.pyramid?.levels || []" :key="lv.index">
                    IFD {{ lv.index }} — {{ lv.width }} × {{ lv.height }}
                  </li>
                </ul>
              </template>
              <div v-if="showPyramidActions" class="props-pyramid-actions">
                <button
                  type="button"
                  class="btn-pyramid"
                  :disabled="pyramidBusy || gisGdalAvailable === false"
                  @click="onGeneratePyramid"
                >
                  {{ t('gis.genPyramid') }}
                </button>
                <button
                  type="button"
                  class="btn-pyramid btn-pyramid-danger"
                  :disabled="pyramidBusy || gisGdalAvailable === false"
                  @click="onDeletePyramid"
                >
                  {{ t('gis.delPyramid') }}
                </button>
              </div>
              <p v-if="showPyramidActions && gisGdalAvailable === false" class="props-meta-warn">{{ t('gis.gdalMissing') }}</p>
              <div v-if="pyramidStreaming" class="props-pyramid-stream">
                <div
                  class="props-pyramid-stream-track"
                  role="progressbar"
                  aria-busy="true"
                  :aria-valuetext="t('gis.pyramidProgressRunning')"
                >
                  <div class="props-pyramid-stream-indeterminate" />
                </div>
                <pre class="props-pyramid-stream-log">{{ pyramidProgressLog || t('gis.pyramidProgressWaiting') }}</pre>
              </div>
            </div>
          </div>
        </div>
        <label class="chk">
          <input v-model="selectedLayer.visible" type="checkbox" />
          可见
        </label>
        <label>
          ID
          <input :value="selectedLayer.id" type="text" readonly class="readonly" />
        </label>
      </form>
    </aside>

    <div class="gis-footer">
      <button type="button" class="btn-save" :disabled="saving" @click="emitSave">
        {{ saving ? '保存中…' : '保存 GIS 数据' }}
      </button>
      <span v-if="footerMsg" class="footer-msg">{{ footerMsg }}</span>
    </div>
    </div>

    <Teleport to="body">
      <div
        v-if="addLayerOpen"
        class="gis-layer-modal-backdrop"
        role="presentation"
        @click.self="addLayerOpen = false"
      >
        <div
          class="gis-layer-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="gis-add-layer-title"
          @click.stop
        >
          <h3 id="gis-add-layer-title" class="gis-layer-modal-title">{{ t('gis.addLayerDialogTitle') }}</h3>
          <div class="gis-layer-modal-actions">
            <button type="button" class="gis-layer-type-btn" @click="addLayerFromSource('osm')">
              {{ t('gis.addOsm') }}
            </button>
            <button type="button" class="gis-layer-type-btn" @click="addLayerFromSource('geotiff')">
              {{ t('gis.addGeoTiff') }}
            </button>
            <button type="button" class="gis-layer-type-btn" @click="addLayerFromSource('shp')">
              {{ t('gis.addShp') }}
            </button>
          </div>
          <button type="button" class="gis-layer-modal-cancel" @click="addLayerOpen = false">
            {{ t('gis.addLayerCancel') }}
          </button>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <div
        v-if="tmsSettingsOpen"
        class="gis-layer-modal-backdrop"
        role="presentation"
        @click.self="tmsSettingsOpen = false"
      >
        <div class="gis-layer-modal gis-tms-modal" role="dialog" aria-modal="true" @click.stop>
          <h3 class="gis-layer-modal-title">{{ t('gis.tmsSettingsTitle') }}</h3>
          <label class="gis-tms-ext-field" for="gis-tms-ext-input">
            {{ t('gis.tmsTileExtLabel') }}
            <input
              id="gis-tms-ext-input"
              v-model="tmsExtDraft"
              type="text"
              class="gis-tms-ext-input"
              list="gis-tms-ext-datalist"
              maxlength="8"
              autocomplete="off"
              spellcheck="false"
              :placeholder="tmsTileExt"
            />
            <datalist id="gis-tms-ext-datalist">
              <option value="png" />
              <option value="jpg" />
              <option value="jpeg" />
              <option value="webp" />
            </datalist>
          </label>
          <p class="gis-tms-ext-hint">{{ t('gis.tmsTileExtHint') }}</p>
          <div class="gis-tms-modal-actions">
            <button type="button" class="gis-layer-modal-cancel" @click="tmsSettingsOpen = false">
              {{ t('gis.addLayerCancel') }}
            </button>
            <button type="button" class="btn-tms" :disabled="togglingTmsSettings" @click="applyTmsSettings">
              {{ togglingTmsSettings ? '…' : t('gis.applyTmsSettings') }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import {
  deleteGisPyramid,
  fetchServerInfo,
  getGisTileWarmStatus,
  patchProject,
  postGisPyramidGenerate,
  postGisPyramidGenerateStream,
  postGisTileWarm,
  postGisTileWarmStop,
  uploadGisLayerFile,
  type GisLayer,
  type GisLayerSource,
  type GisLayerType,
  type GisTileWarmStatus,
  type Project,
} from '../api';
import { useI18n } from '../i18n';

const { t } = useI18n();

const props = defineProps<{
  project: Project;
}>();

const emit = defineEmits<{
  saved: [p: Project];
}>();

const viewMode = ref<'2d' | '3d'>('2d');
const layers = ref<GisLayer[]>([]);
const selectedLayerId = ref<string | null>(null);
const saving = ref(false);
const footerMsg = ref<string | null>(null);

const addLayerOpen = ref(false);
const uploadProgress = ref(0);
const uploadingLayerId = ref<string | null>(null);
const uploadError = ref<string | null>(null);
const uploadErrorLayerId = ref<string | null>(null);
const gisUploadMaxBytes = ref<number | null>(null);
const previewHostRef = ref<HTMLElement | null>(null);
const mapContainerRef = ref<HTMLElement | null>(null);
const isPreviewFullscreen = ref(false);
const togglingTms = ref(false);
const togglingTmsCache = ref(false);
const togglingTmsSettings = ref(false);
const tmsSettingsOpen = ref(false);
const tmsExtDraft = ref('png');
const gisGdalAvailable = ref<boolean | null>(null);
const pyramidBusy = ref(false);
/** 生成金字塔 SSE 进行中：显示进度条与 gdaladdo 日志 */
const pyramidStreaming = ref(false);
const pyramidProgressLog = ref('');
const uploadBusy = ref(false);

const warmMinZ = ref(0);
const warmMaxZ = ref(4);
/** 预热并发（1–64）；与服务器 GIS_WARM_CONCURRENCY 默认一致时可留空由服务端决定 */
const warmConcurrency = ref<number | ''>(8);
const warmStatus = ref<GisTileWarmStatus | null>(null);
const warmStarting = ref(false);
let warmPollTimer: ReturnType<typeof setInterval> | null = null;

const warmProgressPct = computed(() => {
  const s = warmStatus.value;
  if (!s || !s.total) return 0;
  if (typeof s.percent === 'number' && Number.isFinite(s.percent)) {
    return Math.min(100, Math.round(s.percent));
  }
  return Math.min(100, Math.round((s.done / s.total) * 100));
});

function formatWarmDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return t('gis.tileWarmDash');
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) {
    return `${h}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }
  if (m > 0) {
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  }
  return `${s}s`;
}

function formatWarmDateTime(iso: string | null | undefined): string {
  if (!iso) return t('gis.tileWarmDash');
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

function warmBottleneckLabel(key: string | undefined): string {
  switch (key) {
    case 'osm':
      return t('gis.warmBnOsm');
    case 'geotiff':
      return t('gis.warmBnGeotiff');
    case 'pngEncode':
      return t('gis.warmBnPng');
    case 'disk':
      return t('gis.warmBnDisk');
    case 'cache':
      return t('gis.warmBnCache');
    default:
      return key || t('gis.tileWarmDash');
  }
}

let mapInstance: maplibregl.Map | null = null;
let mapResizeObserver: ResizeObserver | null = null;

const tmsEnabled = computed(() => props.project.settings?.gis?.tmsEnabled === true);

const TMS_EXT_ALLOWED = ['png', 'jpg', 'jpeg', 'webp'] as const;

function normalizeTmsExtInput(raw: string): string {
  const s = String(raw || 'png')
    .replace(/^\./, '')
    .toLowerCase()
    .trim();
  return (TMS_EXT_ALLOWED as readonly string[]).includes(s) ? s : 'png';
}

const tmsTileExt = computed(() => normalizeTmsExtInput(String(props.project.settings?.gis?.tmsTileExt ?? '')));

const tmsForceCache = computed(() => props.project.settings?.gis?.tmsForceCache === true);

const previewXyzUrl = computed(() => {
  const base = typeof window !== 'undefined' ? window.location.origin : '';
  const ext = tmsTileExt.value;
  return `${base}/api/projects/${props.project.id}/gis/xyz/{z}/{x}/{y}.${ext}`;
});

const previewTmsUrl = computed(() => {
  const base = typeof window !== 'undefined' ? window.location.origin : '';
  const ext = tmsTileExt.value;
  return `${base}/api/projects/${props.project.id}/gis/tms/{z}/{x}/{y}.${ext}`;
});

function syncFullscreenState() {
  isPreviewFullscreen.value = document.fullscreenElement === previewHostRef.value;
}

async function togglePreviewFullscreen() {
  const el = previewHostRef.value;
  if (!el) return;
  try {
    if (document.fullscreenElement === el) {
      await document.exitFullscreen();
    } else {
      await el.requestFullscreen();
    }
  } catch {
    /* ignore */
  }
}

const DEFAULT_GIS_MAX = 12 * 1024 * 1024 * 1024;

function clearWarmPoll() {
  if (warmPollTimer != null) {
    clearInterval(warmPollTimer);
    warmPollTimer = null;
  }
}

async function pollWarmOnce() {
  try {
    const s = await getGisTileWarmStatus(props.project.id);
    warmStatus.value = s;
    if (!s.active) clearWarmPoll();
  } catch {
    clearWarmPoll();
  }
}

function startWarmPoll() {
  clearWarmPoll();
  void pollWarmOnce();
  warmPollTimer = window.setInterval(() => void pollWarmOnce(), 450);
}

async function startTileWarm() {
  if (!tmsEnabled.value) {
    footerMsg.value = t('gis.warmErrTms');
    return;
  }
  if (!tmsForceCache.value) {
    footerMsg.value = t('gis.tileWarmNeedCache');
    return;
  }
  const reqMinZ = warmMinZ.value;
  const reqMaxZ = warmMaxZ.value;
  warmStarting.value = true;
  footerMsg.value = null;
  try {
    const conc =
      warmConcurrency.value === '' || warmConcurrency.value == null
        ? undefined
        : Math.max(1, Math.min(64, Math.floor(Number(warmConcurrency.value))));
    const out = await postGisTileWarm(props.project.id, {
      minZ: reqMinZ,
      maxZ: reqMaxZ,
      concurrency: conc,
    });
    if (out.concurrency != null) {
      warmConcurrency.value = out.concurrency;
    }
    if (out.maxZ < reqMaxZ || out.minZ > reqMinZ) {
      warmMinZ.value = out.minZ;
      warmMaxZ.value = out.maxZ;
      footerMsg.value = t('gis.warmRangeClamped')
        .replace('{minZ}', String(out.minZ))
        .replace('{maxZ}', String(out.maxZ))
        .replace('{total}', String(out.total));
    }
    startWarmPoll();
  } catch (e) {
    footerMsg.value = e instanceof Error ? e.message : 'warm';
  } finally {
    warmStarting.value = false;
  }
}

async function stopTileWarm() {
  footerMsg.value = null;
  try {
    await postGisTileWarmStop(props.project.id);
    await pollWarmOnce();
  } catch (e) {
    footerMsg.value = e instanceof Error ? e.message : 'stop';
  }
}

onMounted(() => {
  document.addEventListener('fullscreenchange', syncFullscreenState);
  void fetchServerInfo()
    .then((info) => {
      gisUploadMaxBytes.value =
        info.gisUploadMaxBytes != null && info.gisUploadMaxBytes > 0 ? info.gisUploadMaxBytes : DEFAULT_GIS_MAX;
      if (typeof info.gisGdalAvailable === 'boolean') gisGdalAvailable.value = info.gisGdalAvailable;
    })
    .catch(() => {
      gisUploadMaxBytes.value = DEFAULT_GIS_MAX;
    });
  void getGisTileWarmStatus(props.project.id)
    .then((s) => {
      if (s.active) {
        warmStatus.value = s;
        startWarmPoll();
      } else if (s.total > 0) {
        warmStatus.value = s;
      }
    })
    .catch(() => {});
});
onUnmounted(() => {
  clearWarmPoll();
  document.removeEventListener('fullscreenchange', syncFullscreenState);
  destroyMap();
});

function destroyMap() {
  mapResizeObserver?.disconnect();
  mapResizeObserver = null;
  if (mapInstance) {
    mapInstance.remove();
    mapInstance = null;
  }
}

function applyViewModeToMap() {
  if (!mapInstance) return;
  const is3d = viewMode.value === '3d';
  mapInstance.easeTo({
    pitch: is3d ? 62 : 0,
    bearing: is3d ? 28 : 0,
    duration: 420,
  });
}

function initMap() {
  destroyMap();
  if (!mapContainerRef.value || !tmsEnabled.value) return;
  const ext = tmsTileExt.value;
  const tiles = `${window.location.origin}/api/projects/${props.project.id}/gis/xyz/{z}/{x}/{y}.${ext}`;
  mapInstance = new maplibregl.Map({
    container: mapContainerRef.value,
    style: {
      version: 8,
      sources: {
        basemap: {
          type: 'raster',
          tiles: [tiles],
          tileSize: 256,
          attribution:
            '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> (project layers + server TMS)',
        },
      },
      layers: [{ id: 'basemap', type: 'raster', source: 'basemap' }],
    },
    center: [105, 36],
    zoom: 3,
    pitch: viewMode.value === '3d' ? 62 : 0,
    bearing: viewMode.value === '3d' ? 28 : 0,
  });
  mapInstance.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');

  const el = mapContainerRef.value;
  mapResizeObserver = new ResizeObserver(() => {
    mapInstance?.resize();
  });
  mapResizeObserver.observe(el);
  mapInstance.once('load', () => {
    mapInstance?.resize();
  });
  requestAnimationFrame(() => mapInstance?.resize());
}

watch(
  () => [tmsEnabled.value, props.project.id, tmsTileExt.value] as const,
  async () => {
    destroyMap();
    if (!tmsEnabled.value) return;
    await nextTick();
    await nextTick();
    if (mapContainerRef.value) {
      initMap();
      applyViewModeToMap();
    }
  },
  { immediate: true }
);

watch(viewMode, () => {
  applyViewModeToMap();
});

watch(isPreviewFullscreen, () => {
  nextTick(() => mapInstance?.resize());
});

watch(
  () => props.project.id,
  () => {
    clearWarmPoll();
    warmStatus.value = null;
  }
);

async function toggleTms() {
  togglingTms.value = true;
  footerMsg.value = null;
  try {
    const cur = props.project.settings?.gis?.tmsEnabled === true;
    const updated = await patchProject(props.project.id, {
      settings: { gis: { tmsEnabled: !cur } },
    });
    emit('saved', updated);
  } catch (e) {
    footerMsg.value = e instanceof Error ? e.message : 'TMS 切换失败';
  } finally {
    togglingTms.value = false;
  }
}

function openTmsSettings() {
  tmsExtDraft.value = tmsTileExt.value;
  tmsSettingsOpen.value = true;
}

async function applyTmsSettings() {
  togglingTmsSettings.value = true;
  footerMsg.value = null;
  try {
    const ext = normalizeTmsExtInput(tmsExtDraft.value);
    tmsExtDraft.value = ext;
    const updated = await patchProject(props.project.id, {
      settings: { gis: { tmsTileExt: ext } },
    });
    emit('saved', updated);
    tmsSettingsOpen.value = false;
  } catch (e) {
    footerMsg.value = e instanceof Error ? e.message : 'TMS';
  } finally {
    togglingTmsSettings.value = false;
  }
}

async function toggleTmsForceCache() {
  togglingTmsCache.value = true;
  footerMsg.value = null;
  try {
    const cur = props.project.settings?.gis?.tmsForceCache === true;
    const updated = await patchProject(props.project.id, {
      settings: { gis: { tmsForceCache: !cur } },
    });
    emit('saved', updated);
  } catch (e) {
    footerMsg.value = e instanceof Error ? e.message : 'TMS';
  } finally {
    togglingTmsCache.value = false;
  }
}

async function onGeneratePyramid() {
  const layer = layers.value.find((l) => l.id === selectedLayerId.value);
  if (!layer) return;
  pyramidBusy.value = true;
  pyramidStreaming.value = true;
  pyramidProgressLog.value = '';
  footerMsg.value = null;
  try {
    let updated: Project;
    try {
      updated = await postGisPyramidGenerateStream(props.project.id, layer.id, (ev) => {
        if (ev.type === 'log') {
          pyramidProgressLog.value = (pyramidProgressLog.value + ev.line + '\n').slice(-12000);
        }
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      if (msg.includes('stream ended without result') || msg.includes('no response body')) {
        updated = await postGisPyramidGenerate(props.project.id, layer.id);
      } else {
        throw e;
      }
    }
    emit('saved', updated);
    footerMsg.value = t('gis.pyramidGenOk');
  } catch (e) {
    footerMsg.value = e instanceof Error ? e.message : t('gis.pyramidFail');
  } finally {
    pyramidBusy.value = false;
    pyramidStreaming.value = false;
    pyramidProgressLog.value = '';
  }
}

async function onDeletePyramid() {
  const layer = layers.value.find((l) => l.id === selectedLayerId.value);
  if (!layer) return;
  if (!window.confirm(t('gis.pyramidDeleteConfirm'))) return;
  pyramidBusy.value = true;
  footerMsg.value = null;
  try {
    const updated = await deleteGisPyramid(props.project.id, layer.id);
    emit('saved', updated);
    footerMsg.value = t('gis.pyramidDelOk');
  } catch (e) {
    footerMsg.value = e instanceof Error ? e.message : t('gis.pyramidFail');
  } finally {
    pyramidBusy.value = false;
  }
}

const selectedLayer = computed(() => layers.value.find((l) => l.id === selectedLayerId.value) ?? null);

const showPyramidSection = computed(() => {
  const l = selectedLayer.value;
  if (!l || l.source !== 'geotiff') return false;
  const name = (l.uploadFileName || l.uploadRelPath || '').toLowerCase();
  return /\.(tif|tiff)$/.test(name);
});

/** 与「金字塔信息」同条件：GeoTIFF 已关联 .tif/.tiff 文件 */
const showPyramidActions = showPyramidSection;

watch(selectedLayerId, () => {
  uploadError.value = null;
  uploadErrorLayerId.value = null;
});

function uid(): string {
  return crypto.randomUUID?.() ?? `layer-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function layerTypeIcon(t: GisLayerType): string {
  if (t === 'vector') return '⬡';
  if (t === 'raster') return '▦';
  return '⛰';
}

function syncFromProject(p: Project) {
  const raw = p.settings?.gis?.layers;
  if (Array.isArray(raw) && raw.length) {
    layers.value = raw.map((l) => {
      const src = l.source;
      const source: GisLayerSource | undefined =
        src === 'osm' || src === 'geotiff' || src === 'shp' ? src : undefined;
      const row: GisLayer = {
        id: l.id || uid(),
        name: l.name || '图层',
        visible: l.visible !== false,
        type: (l.type as GisLayerType) || 'vector',
      };
      if (source) row.source = source;
      if (typeof l.uploadFileName === 'string' && l.uploadFileName) row.uploadFileName = l.uploadFileName;
      if (typeof l.uploadRelPath === 'string' && l.uploadRelPath) row.uploadRelPath = l.uploadRelPath;
      if (l.uploadMeta && typeof l.uploadMeta === 'object') row.uploadMeta = { ...l.uploadMeta };
      return row;
    });
  } else {
    layers.value = [];
  }
  selectedLayerId.value = layers.value[0]?.id ?? null;
}

watch(
  () => props.project,
  (p) => {
    if (p) syncFromProject(p);
  },
  { immediate: true }
);

const SOURCE_DEFAULT_NAMES: Record<GisLayerSource, string> = {
  osm: 'OSM 数据',
  geotiff: 'GeoTIFF 数据',
  shp: 'SHP 数据',
};

const SOURCE_TYPES: Record<GisLayerSource, GisLayerType> = {
  osm: 'vector',
  geotiff: 'raster',
  shp: 'vector',
};

function uniqueLayerName(base: string): string {
  if (!layers.value.some((l) => l.name === base)) return base;
  let n = 2;
  while (layers.value.some((l) => l.name === `${base} (${n})`)) n++;
  return `${base} (${n})`;
}

function layerFileAccept(source: GisLayerSource): string {
  if (source === 'osm') return '.osm,.pbf,application/xml,text/xml';
  if (source === 'geotiff') return '.tif,.tiff,image/tiff';
  return '.shp,.zip,application/zip,application/x-zip-compressed';
}

function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

const uploadLimitDisplay = computed(() => {
  const n = gisUploadMaxBytes.value ?? DEFAULT_GIS_MAX;
  return formatBytes(n);
});

function formatBbox(b: number[] | undefined): string {
  if (!b || b.length < 4) return '—';
  return b.map((x) => (Number.isFinite(x) ? x.toFixed(4) : String(x))).join(', ');
}

async function onLayerFileChange(ev: Event, layerId: string) {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  const layer = layers.value.find((l) => l.id === layerId);
  input.value = '';
  if (!layer) return;
  uploadError.value = null;
  uploadErrorLayerId.value = null;
  if (!file) {
    delete layer.uploadFileName;
    delete layer.uploadRelPath;
    delete layer.uploadMeta;
    return;
  }
  uploadBusy.value = true;
  uploadingLayerId.value = layerId;
  uploadProgress.value = 0;
  footerMsg.value = null;
  try {
    const result = await uploadGisLayerFile(props.project.id, layerId, file, (p) => {
      uploadProgress.value = p;
    });
    layer.uploadFileName = result.storedName;
    layer.uploadRelPath = result.relativePath;
    layer.uploadMeta = {
      sizeBytes: result.sizeBytes ?? file.size,
      mtime: result.mtime,
      gis: result.gis ?? null,
    };
    const updated = await patchProject(props.project.id, {
      settings: { gis: { layers: layers.value.map((x) => ({ ...x })) } },
    });
    emit('saved', updated);
    uploadError.value = null;
    uploadErrorLayerId.value = null;
    footerMsg.value = t('gis.uploadOk');
  } catch (e) {
    const msg = e instanceof Error ? e.message : t('gis.uploadFail');
    uploadError.value = msg;
    uploadErrorLayerId.value = layerId;
    footerMsg.value = `${t('gis.uploadFail')}: ${msg}`;
  } finally {
    uploadBusy.value = false;
    uploadingLayerId.value = null;
    uploadProgress.value = 0;
  }
}

function addLayerFromSource(kind: GisLayerSource) {
  addLayerOpen.value = false;
  const base = SOURCE_DEFAULT_NAMES[kind];
  const n: GisLayer = {
    id: uid(),
    name: uniqueLayerName(base),
    visible: true,
    type: SOURCE_TYPES[kind],
    source: kind,
  };
  layers.value.push(n);
  selectedLayerId.value = n.id;
}

function removeLayer(id: string) {
  const idx = layers.value.findIndex((l) => l.id === id);
  if (idx === -1) return;
  layers.value.splice(idx, 1);
  if (selectedLayerId.value === id) {
    selectedLayerId.value = layers.value[0]?.id ?? null;
  }
}

async function emitSave() {
  if (!props.project) return;
  footerMsg.value = null;
  saving.value = true;
  try {
    const updated = await patchProject(props.project.id, {
      settings: {
        gis: {
          layers: layers.value.map((l) => ({ ...l })),
        },
      },
    });
    emit('saved', updated);
    footerMsg.value = '已保存到 project.json。';
  } catch (e) {
    footerMsg.value = e instanceof Error ? e.message : '保存失败';
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.gis-wrap {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.gis-workspace {
  display: grid;
  grid-template-columns: 220px minmax(0, 1fr) 260px;
  grid-template-rows: 1fr auto;
  grid-template-areas:
    'layers canvas props'
    'footer footer footer';
  gap: 12px;
  margin-top: 16px;
  align-items: stretch;
}

.gis-col {
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background: #fff;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.gis-layers {
  grid-area: layers;
}

.gis-canvas {
  grid-area: canvas;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 0;
}

.gis-service-panel {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  border-radius: 8px 8px 0 0;
  overflow: hidden;
  border-bottom: 1px solid #cbd5e1;
  background: #f8fafc;
}

.gis-service-head {
  padding: 10px 12px;
  font-weight: 800;
  font-size: 12px;
  letter-spacing: 0.06em;
  color: #0f172a;
  background: linear-gradient(180deg, #e2e8f0, #f1f5f9);
  border-bottom: 1px solid #cbd5e1;
}

.gis-service-body {
  padding: 10px 12px 12px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 12px;
}

.preview-host {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-radius: 0 0 8px 8px;
  background: #fff;
}

.preview-host:fullscreen {
  background: #fff;
  border-radius: 0;
}

.preview-host:fullscreen .canvas-frame {
  flex: 1;
  min-height: 0;
}

.preview-host:fullscreen .map-container,
.preview-host:fullscreen .map-placeholder {
  max-width: none;
  aspect-ratio: auto;
  height: 100%;
  min-height: 0;
}

.gis-props {
  grid-area: props;
}

.col-head {
  padding: 10px 12px;
  font-weight: 800;
  font-size: 12px;
  letter-spacing: 0.06em;
  color: #334155;
  background: linear-gradient(180deg, #f1f5f9, #e2e8f0);
  border-bottom: 1px solid #cbd5e1;
  border-radius: 8px 8px 0 0;
}

.layer-tools {
  padding: 8px;
  border-bottom: 1px solid #e2e8f0;
}

.btn-add {
  width: 100%;
  font: inherit;
  font-weight: 700;
  padding: 8px 10px;
  border-radius: 6px;
  border: 2px solid #0284c7;
  background: #0ea5e9;
  color: #fff;
  cursor: pointer;
}
.btn-add:hover {
  background: #38bdf8;
  border-color: #0369a1;
}

.layer-list {
  list-style: none;
  margin: 0;
  padding: 6px;
  overflow: auto;
  flex: 1;
  max-height: 420px;
}

.layer-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 13px;
  border: 1px solid transparent;
}
.layer-item:hover {
  background: #f1f5f9;
}
.layer-item.active {
  background: #dbeafe;
  border-color: #3b82f6;
}
.vis {
  display: flex;
  align-items: center;
}
.layer-ico {
  opacity: 0.85;
}
.layer-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.btn-rm {
  border: none;
  background: #fee2e2;
  color: #b91c1c;
  width: 24px;
  height: 24px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 16px;
  line-height: 1;
  flex-shrink: 0;
}
.btn-rm:hover {
  background: #fecaca;
}

.layer-hint {
  padding: 12px;
  font-size: 12px;
  color: #64748b;
  margin: 0;
}

.canvas-toolbar {
  padding: 8px 10px;
  border-bottom: 1px solid #e2e8f0;
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 10px;
}

.tms-actions-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.btn-tms {
  font: inherit;
  font-weight: 700;
  font-size: 12px;
  padding: 0 12px;
  height: 40px;
  border-radius: 8px;
  border: 2px solid #15803d;
  background: #ecfdf5;
  color: #14532d;
  cursor: pointer;
  flex-shrink: 0;
  white-space: nowrap;
}
.btn-tms:hover:not(:disabled) {
  background: #d1fae5;
}
.btn-tms:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.btn-tms-sec {
  font: inherit;
  font-weight: 700;
  font-size: 12px;
  padding: 0 12px;
  height: 40px;
  border-radius: 8px;
  border: 2px solid #475569;
  background: #ffffff;
  color: #0f172a;
  cursor: pointer;
  flex-shrink: 0;
  white-space: nowrap;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
}
.btn-tms-sec:hover:not(:disabled) {
  background: #f1f5f9;
  border-color: #334155;
}
.btn-tms-sec:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.btn-tms-sec.on {
  border-color: #15803d;
  background: #dcfce7;
  color: #14532d;
}

.preview-url-block {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.preview-url-line {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px 10px;
  font-size: 11px;
}
.url-label {
  color: #334155;
  font-weight: 700;
  flex-shrink: 0;
}
.url-value {
  font-size: 11px;
  word-break: break-all;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  padding: 4px 8px;
  border-radius: 6px;
  color: #0f172a;
}
.preview-url-note {
  margin: 10px 0 0;
  font-size: 11px;
  line-height: 1.55;
  color: #475569;
  flex: 1 1 100%;
}
.tms-warm-panel {
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid #e2e8f0;
  background: #ffffff;
}
.tms-warm-title {
  font-size: 12px;
  font-weight: 800;
  color: #0f172a;
  margin-bottom: 8px;
}
.tms-warm-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
  color: #b45309;
}
.tms-warm-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
}
.tms-warm-label {
  font-size: 12px;
  font-weight: 600;
  color: #334155;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.tms-warm-inp {
  width: 4rem;
  font: inherit;
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid #94a3b8;
  color: #0f172a;
}
.btn-tms-warm {
  font: inherit;
  font-weight: 700;
  font-size: 12px;
  padding: 0 14px;
  height: 36px;
  border-radius: 8px;
  border: 2px solid #0369a1;
  background: #0ea5e9;
  color: #ffffff;
  cursor: pointer;
}
.btn-tms-warm:hover:not(:disabled) {
  background: #0284c7;
}
.btn-tms-warm:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.btn-tms-warm-stop {
  font: inherit;
  font-weight: 700;
  font-size: 12px;
  padding: 0 14px;
  height: 36px;
  border-radius: 8px;
  border: 2px solid #991b1b;
  background: #fef2f2;
  color: #991b1b;
  cursor: pointer;
}
.btn-tms-warm-stop:hover:not(:disabled) {
  background: #fee2e2;
}
.btn-tms-warm-stop:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.tms-warm-progress-block {
  margin-top: 10px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
.tms-warm-progress-track {
  flex: 1;
  min-width: 120px;
  height: 10px;
  border-radius: 999px;
  background: #e2e8f0;
  overflow: hidden;
}
.tms-warm-progress-bar {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #0ea5e9, #22c55e);
  transition: width 0.2s ease-out;
}
.tms-warm-progress-label {
  font-size: 12px;
  font-weight: 700;
  color: #0f172a;
  font-variant-numeric: tabular-nums;
}
.tms-warm-meta {
  flex: 1 1 100%;
  display: grid;
  gap: 4px 12px;
  font-size: 11px;
  line-height: 1.45;
  color: #475569;
  margin-top: 6px;
  padding-top: 8px;
  border-top: 1px solid #e2e8f0;
}
.tms-warm-meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px 10px;
}
.tms-warm-meta-k {
  font-weight: 700;
  color: #64748b;
  min-width: 5.5rem;
}
.tms-warm-meta-v {
  font-variant-numeric: tabular-nums;
  color: #0f172a;
}
.tms-warm-meta-sub {
  color: #94a3b8;
  font-size: 10px;
}
.tms-warm-meta-bn .tms-warm-meta-v {
  font-weight: 600;
}
.tms-warm-err {
  font-size: 12px;
  color: #b91c1c;
  flex: 1 1 100%;
}
.tms-warm-muted {
  font-size: 12px;
  color: #64748b;
}

.preview-label {
  font-size: 13px;
  font-weight: 800;
  color: #0f172a;
  letter-spacing: 0.04em;
}

.canvas-toolbar-mid {
  display: flex;
  justify-content: center;
  min-width: 0;
}

.btn-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background: #f8fafc;
  color: #334155;
  cursor: pointer;
  box-sizing: border-box;
}
.btn-icon:hover {
  background: #e2e8f0;
  color: #0f172a;
}
.fs-ico {
  display: block;
}

.mode-toggle {
  display: inline-flex;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  overflow: hidden;
  background: #f8fafc;
  box-sizing: border-box;
  height: 40px;
}
.mode-toggle button {
  font: inherit;
  font-weight: 800;
  font-size: 13px;
  min-width: 40px;
  width: 40px;
  height: 40px;
  padding: 0;
  box-sizing: border-box;
  border: none;
  cursor: pointer;
  background: #f8fafc;
  color: #334155;
  line-height: 1;
}
.mode-toggle button.on {
  background: #38bdf8;
  color: #0f172a;
}
.mode-toggle button:not(.on):hover {
  background: #e2e8f0;
}

.canvas-frame {
  flex: 1;
  display: flex;
  align-items: stretch;
  justify-content: stretch;
  padding: 12px;
  min-height: 0;
}

.map-container {
  position: relative;
  width: 100%;
  max-width: min(100%, 960px);
  margin: 0 auto;
  aspect-ratio: 4 / 3;
  min-height: 280px;
  border-radius: 8px;
  overflow: hidden;
  border: 2px solid #94a3b8;
  background: #e2e8f0;
}

.map-placeholder {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  margin: 0 auto;
  max-width: min(100%, 960px);
  width: 100%;
  aspect-ratio: 4 / 3;
  min-height: 280px;
  border-radius: 8px;
  border: 2px dashed #cbd5e1;
  background: #f8fafc;
  color: #64748b;
  font-size: 13px;
  text-align: center;
  line-height: 1.5;
}
.map-placeholder p {
  margin: 0;
  max-width: 360px;
}

.props-placeholder {
  padding: 16px;
  color: #64748b;
  font-size: 13px;
}

.props-form {
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow: auto;
}
.props-form label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  font-weight: 600;
  color: #475569;
}
.props-form input,
.props-form select {
  font: inherit;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
}
.props-form .readonly {
  background: #f1f5f9;
  color: #64748b;
}
.props-form .chk {
  flex-direction: row;
  align-items: center;
  gap: 8px;
}

.props-upload {
  padding: 10px 0;
  border-top: 1px solid #e2e8f0;
  border-bottom: 1px solid #e2e8f0;
  margin: 4px 0 8px;
}
.props-upload-label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  color: #475569;
  margin-bottom: 8px;
}
.props-upload-limit {
  margin: 0 0 8px;
  font-size: 11px;
  line-height: 1.45;
  color: #64748b;
}
.props-upload-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.btn-file {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 8px 12px;
  font: inherit;
  font-weight: 600;
  font-size: 12px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  background: #f8fafc;
  color: #334155;
  cursor: pointer;
}
.btn-file:hover {
  background: #e2e8f0;
}
.btn-file.disabled {
  opacity: 0.65;
  pointer-events: none;
}
.props-file-name {
  font-size: 12px;
  color: #0f172a;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
}
.props-file-empty {
  font-size: 12px;
  color: #94a3b8;
}
.props-server-path {
  margin: 8px 0 0;
  font-size: 11px;
  color: #64748b;
  line-height: 1.4;
  word-break: break-all;
}
.props-server-label {
  display: block;
  font-weight: 600;
  margin-bottom: 4px;
  color: #475569;
}
.props-server-path code {
  font-size: 10px;
  background: #f1f5f9;
  padding: 2px 6px;
  border-radius: 4px;
  color: #0f172a;
}

.upload-progress-wrap {
  margin-top: 10px;
  display: flex;
  align-items: center;
  gap: 10px;
}
.upload-progress-track {
  flex: 1;
  height: 8px;
  border-radius: 999px;
  background: #e2e8f0;
  overflow: hidden;
}
.upload-progress-bar {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #0ea5e9, #22c55e);
  transition: width 0.12s ease-out;
}
.upload-progress-text {
  font-size: 12px;
  font-weight: 700;
  color: #334155;
  min-width: 38px;
  text-align: right;
}
.upload-err {
  margin: 8px 0 0;
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.45;
  color: #991b1b;
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: 6px;
}
.props-meta {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid #e2e8f0;
}
.props-meta-title {
  font-size: 12px;
  font-weight: 800;
  color: #334155;
  margin-bottom: 8px;
}
.props-pyramid-section {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid #e2e8f0;
}
.props-meta-subtitle {
  font-size: 12px;
  font-weight: 800;
  color: #1e40af;
  margin-bottom: 8px;
}
.props-meta-muted {
  font-size: 12px;
  color: #64748b;
  margin: 0;
}
.props-pyramid-body {
  margin: 0 0 8px;
  font-size: 12px;
  line-height: 1.5;
  color: #0f172a;
}
.props-pyramid-levels {
  margin: 0;
  padding-left: 1.1em;
  font-size: 12px;
  line-height: 1.5;
}
.props-pyramid-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 10px;
}
.btn-pyramid {
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  padding: 6px 10px;
  border-radius: 6px;
  border: 2px solid #0369a1;
  background: #e0f2fe;
  color: #0c4a6e;
  cursor: pointer;
}
.btn-pyramid:hover:not(:disabled) {
  background: #bae6fd;
}
.btn-pyramid:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.btn-pyramid-danger {
  border-color: #b91c1c;
  background: #fee2e2;
  color: #991b1b;
}
.btn-pyramid-danger:hover:not(:disabled) {
  background: #fecaca;
}

.props-pyramid-stream {
  margin-top: 10px;
}
.props-pyramid-stream-track {
  height: 6px;
  border-radius: 999px;
  background: #e2e8f0;
  overflow: hidden;
}
.props-pyramid-stream-indeterminate {
  height: 100%;
  width: 35%;
  border-radius: 999px;
  background: linear-gradient(90deg, #0ea5e9, #22c55e);
  animation: gis-pyramid-indet 1.1s ease-in-out infinite;
}
@keyframes gis-pyramid-indet {
  0% {
    transform: translateX(-120%);
  }
  100% {
    transform: translateX(380%);
  }
}
.props-pyramid-stream-log {
  margin: 8px 0 0;
  max-height: 140px;
  overflow: auto;
  padding: 8px 10px;
  font-size: 11px;
  line-height: 1.45;
  color: #0f172a;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  white-space: pre-wrap;
  word-break: break-word;
}

.gis-tms-modal {
  max-width: 420px;
}
.gis-tms-ext-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  font-weight: 600;
  color: #334155;
  margin-top: 8px;
}
.gis-tms-ext-input {
  font: inherit;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  max-width: 220px;
  box-sizing: border-box;
}
.gis-tms-ext-hint {
  margin: 8px 0 0;
  font-size: 11px;
  line-height: 1.45;
  color: #64748b;
}
.gis-tms-modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 16px;
}

.props-meta-dl {
  margin: 0;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 4px 10px;
  font-size: 11px;
}
.props-meta-dl dt {
  margin: 0;
  color: #64748b;
  font-weight: 600;
}
.props-meta-dl dd {
  margin: 0;
  color: #0f172a;
  word-break: break-word;
}
.props-meta-mono {
  font-family: ui-monospace, monospace;
  font-size: 10px;
}
.props-meta-warn {
  color: #b45309;
}
.gis-footer {
  grid-area: footer;
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding-top: 4px;
}

.btn-save {
  font: inherit;
  font-weight: 800;
  padding: 10px 20px;
  border-radius: 8px;
  border: 2px solid #15803d;
  background: #22c55e;
  color: #052e16;
  cursor: pointer;
}
.btn-save:hover:not(:disabled) {
  background: #4ade80;
}
.btn-save:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.footer-msg {
  font-size: 13px;
  color: #475569;
}

.gis-layer-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 10040;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.gis-layer-modal {
  width: min(100%, 400px);
  background: #fff;
  border-radius: 12px;
  border: 1px solid #e2e8f0;
  box-shadow: 0 20px 50px rgba(15, 23, 42, 0.2);
  padding: 20px 20px 16px;
}

.gis-layer-modal-title {
  margin: 0 0 14px;
  font-size: 16px;
  font-weight: 800;
  color: #0f172a;
}

.gis-layer-modal-actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.gis-layer-type-btn {
  font: inherit;
  font-weight: 700;
  text-align: left;
  padding: 12px 14px;
  border-radius: 8px;
  border: 2px solid #0284c7;
  background: #f0f9ff;
  color: #0369a1;
  cursor: pointer;
}
.gis-layer-type-btn:hover {
  background: #e0f2fe;
  border-color: #0369a1;
}

.gis-layer-modal-cancel {
  margin-top: 14px;
  width: 100%;
  font: inherit;
  padding: 8px 12px;
  border: none;
  background: transparent;
  color: #64748b;
  cursor: pointer;
  border-radius: 6px;
}
.gis-layer-modal-cancel:hover {
  background: #f1f5f9;
  color: #334155;
}

@media (max-width: 960px) {
  .gis-workspace {
    grid-template-columns: 1fr;
    grid-template-areas:
      'layers'
      'canvas'
      'props'
      'footer';
  }
  .layer-list {
    max-height: 200px;
  }
}
</style>
