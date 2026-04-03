<template>
  <div class="gis-wrap">
    <div class="gis-notes-bar">
      <label for="gis-notes">项目备注（写入 <code>project.json</code>）</label>
      <textarea id="gis-notes" v-model="notes" rows="2" placeholder="坐标系、服务范围等" />
    </div>

    <div class="gis-workspace">
    <aside class="gis-col gis-layers">
      <div class="col-head">图层</div>
      <div class="layer-tools">
        <button type="button" class="btn-add" @click="addLayer">＋ 添加图层</button>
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
      <div class="canvas-toolbar">
        <div class="mode-toggle" role="tablist" aria-label="视图模式">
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
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { patchProject, type GisLayer, type GisLayerType, type Project } from '../api';

const props = defineProps<{
  project: Project;
}>();

const emit = defineEmits<{
  saved: [p: Project];
}>();

const viewMode = ref<'2d' | '3d'>('2d');
const notes = ref('');
const layers = ref<GisLayer[]>([]);
const selectedLayerId = ref<string | null>(null);
const saving = ref(false);
const footerMsg = ref<string | null>(null);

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
  notes.value = p.settings?.gis?.notes ?? '';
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

function addLayer() {
  const n: GisLayer = {
    id: uid(),
    name: `新图层 ${layers.value.length + 1}`,
    visible: true,
    type: 'vector',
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
          notes: notes.value,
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
.gis-notes-bar {
  padding: 12px 14px;
  background: #f8fafc;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
}
.gis-notes-bar label {
  display: block;
  font-size: 12px;
  font-weight: 700;
  color: #475569;
  margin-bottom: 6px;
}
.gis-notes-bar textarea {
  width: 100%;
  font: inherit;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  resize: vertical;
  min-height: 52px;
}
.gis-notes-bar code {
  font-size: 0.9em;
  background: #e2e8f0;
  padding: 1px 6px;
  border-radius: 4px;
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
  display: flex;
  justify-content: center;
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
