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
            class="btn-fullscreen"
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
          <div v-if="viewMode === '2d'" class="canvas-inner canvas-2d">
            <div class="grid-bg" />
            <p class="canvas-caption">2D 画布（占位）</p>
          </div>
          <div v-else class="canvas-inner canvas-3d">
            <div class="sky" />
            <div class="ground" />
            <p class="canvas-caption">3D 画布（占位）</p>
          </div>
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
          <select v-model="selectedLayer.type">
            <option value="vector">矢量</option>
            <option value="raster">栅格</option>
            <option value="terrain">地形</option>
          </select>
        </label>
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
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { patchProject, type GisLayer, type GisLayerType, type Project } from '../api';
import { useI18n } from '../i18n';

const { t } = useI18n();

type LayerSourceKind = 'osm' | 'geotiff' | 'shp';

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
const previewHostRef = ref<HTMLElement | null>(null);
const isPreviewFullscreen = ref(false);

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

onMounted(() => {
  document.addEventListener('fullscreenchange', syncFullscreenState);
});
onUnmounted(() => {
  document.removeEventListener('fullscreenchange', syncFullscreenState);
});

const selectedLayer = computed(() => layers.value.find((l) => l.id === selectedLayerId.value) ?? null);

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
    layers.value = raw.map((l) => ({
      id: l.id || uid(),
      name: l.name || '图层',
      visible: l.visible !== false,
      type: (l.type as GisLayerType) || 'vector',
    }));
  } else {
    layers.value = [
      {
        id: uid(),
        name: '示例图层',
        visible: true,
        type: 'vector',
      },
    ];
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

const SOURCE_DEFAULT_NAMES: Record<LayerSourceKind, string> = {
  osm: 'OSM 数据',
  geotiff: 'GeoTIFF 数据',
  shp: 'SHP 数据',
};

const SOURCE_TYPES: Record<LayerSourceKind, GisLayerType> = {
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

function addLayerFromSource(kind: LayerSourceKind) {
  addLayerOpen.value = false;
  const base = SOURCE_DEFAULT_NAMES[kind];
  const n: GisLayer = {
    id: uid(),
    name: uniqueLayerName(base),
    visible: true,
    type: SOURCE_TYPES[kind],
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
}

.preview-host {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-radius: 0 0 8px 8px;
}

.preview-host:fullscreen {
  background: #fff;
  border-radius: 0;
}

.preview-host:fullscreen .canvas-frame {
  flex: 1;
  min-height: 0;
}

.preview-host:fullscreen .canvas-inner {
  max-width: none;
  max-height: none;
  height: 100%;
  aspect-ratio: auto;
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

.preview-label {
  font-size: 13px;
  font-weight: 800;
  color: #334155;
  letter-spacing: 0.04em;
}

.canvas-toolbar-mid {
  display: flex;
  justify-content: center;
  min-width: 0;
}

.btn-fullscreen {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 36px;
  padding: 0;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background: #f8fafc;
  color: #334155;
  cursor: pointer;
}
.btn-fullscreen:hover {
  background: #e2e8f0;
  color: #0f172a;
}
.fs-ico {
  display: block;
}

.mode-toggle {
  display: inline-flex;
  border: 2px solid #334155;
  border-radius: 8px;
  overflow: hidden;
  background: #1e293b;
}
.mode-toggle button {
  font: inherit;
  font-weight: 800;
  padding: 8px 28px;
  border: none;
  cursor: pointer;
  background: #f8fafc;
  color: #334155;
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
  align-items: center;
  justify-content: center;
  padding: 12px;
  min-height: 0;
}

.canvas-inner {
  position: relative;
  width: 100%;
  max-width: min(100%, 960px);
  aspect-ratio: 4 / 3;
  border-radius: 8px;
  overflow: hidden;
  border: 2px solid #94a3b8;
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.2);
}

.canvas-2d {
  background: #e2e8f0;
}
.grid-bg {
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(rgba(100, 116, 139, 0.15) 1px, transparent 1px),
    linear-gradient(90deg, rgba(100, 116, 139, 0.15) 1px, transparent 1px);
  background-size: 24px 24px;
}

.canvas-3d {
  background: linear-gradient(180deg, #7dd3fc 0%, #bae6fd 40%, #86efac 100%);
}
.sky {
  position: absolute;
  inset: 0 0 55%;
  background: radial-gradient(ellipse at 50% 120%, rgba(255, 255, 255, 0.35), transparent 55%);
}
.ground {
  position: absolute;
  inset: 45% 0 0;
  background: linear-gradient(180deg, #4ade80, #166534);
  transform: perspective(400px) rotateX(12deg);
  transform-origin: top center;
}

.canvas-caption {
  position: absolute;
  bottom: 12px;
  left: 50%;
  transform: translateX(-50%);
  margin: 0;
  padding: 6px 14px;
  background: rgba(15, 23, 42, 0.75);
  color: #f8fafc;
  font-size: 13px;
  border-radius: 999px;
  pointer-events: none;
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
