<template>
  <div class="explorer">
    <div class="toolbar">
      <button type="button" class="tb tb-secondary" :title="t('explorer.goRoot')" @click="goRoot">
        ⌂ {{ t('explorer.goRoot') }}
      </button>
      <button type="button" class="tb tb-secondary" :disabled="!canGoUp" :title="t('explorer.up')" @click="goUpOne">
        ↑ {{ t('explorer.up') }}
      </button>
      <button type="button" class="tb tb-primary" :title="t('explorer.refresh')" @click="refreshTree">
        ↻ {{ t('explorer.refresh') }}
      </button>
      <span class="tb-sep" />
      <button type="button" class="tb tb-primary" :title="t('explorer.newFolder')" @click="onNewFolder">
        {{ t('explorer.newFolder') }}
      </button>
      <button type="button" class="tb tb-accent" :title="t('explorer.uploadFiles')" @click="fileInputMulti?.click()">
        {{ t('explorer.uploadFiles') }}
      </button>
      <input ref="fileInputMulti" type="file" multiple hidden @change="onUploadPick" />
      <button type="button" class="tb tb-accent" :title="t('explorer.uploadFolder')" @click="fileInputDir?.click()">
        {{ t('explorer.uploadFolder') }}
      </button>
      <input ref="fileInputDir" type="file" webkitdirectory directory multiple hidden @change="onUploadPick" />
      <span class="toolbar-hint"
        >{{ t('explorer.uploadTarget') }}
        <code>{{ currentPathDisplay }}</code></span
      >
      <p class="toolbar-upload-note muted">{{ t('explorer.uploadNote') }}</p>
    </div>

    <div class="address" :aria-label="t('explorer.address')">
      <span class="addr-label">{{ t('explorer.address') }}</span>
      <div class="address-input-row">
        <span class="addr-prefix mono">{{ t('explorer.root') }} /</span>
        <input
          v-model="addressInput"
          type="text"
          class="addr-field mono"
          :placeholder="t('explorer.addressPlaceholder')"
          spellcheck="false"
          @keydown.enter.prevent="applyAddressInput"
        />
        <button type="button" class="tb tb-secondary addr-copy" @click="copyAddressPath">{{ t('explorer.copyPath') }}</button>
      </div>
    </div>

    <div class="split">
      <aside class="tree-panel">
        <div class="panel-title panel-title-bar">{{ t('explorer.tree') }}</div>
        <div class="tree-scroll">
          <p v-if="treeLoading" class="muted pad">{{ t('explorer.loadingTree') }}</p>
          <p v-else-if="treeError" class="error pad">{{ treeError }}</p>
          <div v-else class="tree-root-wrap">
            <div
              class="tree-row tree-root-row"
              :class="{ selected: treeRootRowSelected }"
              @click="onTreeRootClick"
            >
              <button
                v-if="rootNodes.length > 0"
                type="button"
                class="tw-toggle"
                :aria-expanded="rootTreeExpanded"
                @click.stop="rootTreeExpanded = !rootTreeExpanded"
              >
                {{ rootTreeExpanded ? '▼' : '▶' }}
              </button>
              <span v-else class="tw-spacer tree-root-spacer" />
              <span class="tw-ico">📁</span>
              <span class="tw-name">{{ t('explorer.treeRoot') }}</span>
            </div>
            <div class="tree-indent-root">
              <FsTreeNode
                v-show="rootTreeExpanded"
                :nodes="rootNodes"
                :depth="1"
                :selected-path="treeSelectedPath"
                :empty-label="t('explorer.treeEmpty')"
                @select="onSelect"
                @toggle="onToggle"
                @activate="onActivate"
                @contextmenu="onTreeContextMenu"
              />
            </div>
          </div>
        </div>
      </aside>

      <section class="list-panel">
        <div class="panel-title panel-title-bar list-panel-head">
          <span>{{ t('explorer.list') }}</span>
          <div class="list-head-tools">
            <label class="list-label">
              {{ t('explorer.view') }}
              <select v-model="viewMode" class="list-select">
                <option value="details">{{ t('explorer.view.details') }}</option>
                <option value="list">{{ t('explorer.view.list') }}</option>
                <option value="tiles">{{ t('explorer.view.tiles') }}</option>
              </select>
            </label>
          </div>
        </div>
        <div v-if="uploading" class="upload-progress" role="status">
          <div class="upload-progress-track">
            <div class="upload-progress-fill" :style="{ width: uploadPercent + '%' }" />
          </div>
          <span class="upload-progress-text">{{ uploadLabel }}</span>
        </div>
        <div v-if="downloading" class="upload-progress download-progress" role="status">
          <div class="upload-progress-track">
            <div class="upload-progress-fill download-progress-fill" :style="{ width: downloadPercent + '%' }" />
          </div>
          <span class="upload-progress-text">{{ downloadLabel }}</span>
        </div>
        <div
          ref="listScrollRef"
          class="list-scroll"
          tabindex="-1"
          @keydown="onListKeydown"
        >
          <div
            v-show="rubberBand.active"
            class="rubber-band"
            :style="rubberBandStyle"
          />
          <div class="list-inner" @mousedown.self="onRubberBandStart">
            <p v-if="listLoading" class="muted pad">{{ t('explorer.loadingList') }}</p>
            <p v-else-if="listError" class="error pad">{{ listError }}</p>
            <template v-else-if="sortedListEntries.length">
            <table v-if="viewMode === 'details'" class="file-table">
              <thead>
                <tr>
                  <th class="col-thumb" />
                  <th class="col-name">
                    <button type="button" class="th-btn" @click="setSort('name')">
                      {{ t('explorer.name') }}
                      <span v-if="sortKey === 'name'" class="sort-ind">{{ sortDir === 'asc' ? '▲' : '▼' }}</span>
                    </button>
                  </th>
                  <th class="col-type">{{ t('explorer.type') }}</th>
                  <th class="col-size">
                    <button type="button" class="th-btn" @click="setSort('size')">
                      {{ t('explorer.size') }}
                      <span v-if="sortKey === 'size'" class="sort-ind">{{ sortDir === 'asc' ? '▲' : '▼' }}</span>
                    </button>
                  </th>
                  <th class="col-mtime">
                    <button type="button" class="th-btn" @click="setSort('mtime')">
                      {{ t('explorer.modified') }}
                      <span v-if="sortKey === 'mtime'" class="sort-ind">{{ sortDir === 'asc' ? '▲' : '▼' }}</span>
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="e in sortedListEntries"
                  :key="e.name + e.kind"
                  :data-entry-rel="entryRel(e)"
                  :class="{ 'row-selected': isListRowSelected(e) }"
                  @click="onListClick(e, $event)"
                  @dblclick="onListDblClick(e)"
                  @contextmenu.prevent="openContextMenuFromEntry(e, $event)"
                >
                  <td class="col-thumb">
                    <img
                      v-if="shouldShowEntryThumb(e)"
                      :src="entryThumbUrl(e)"
                      alt=""
                      class="thumb-img"
                      loading="lazy"
                      @error="onEntryThumbError(e)"
                    />
                    <span v-else class="thumb-fallback" :class="e.kind === 'directory' ? 'ico-dir' : 'ico-file'" />
                  </td>
                  <td class="col-name">
                    {{ e.name }}
                  </td>
                  <td class="col-type">{{ entryTypeLabel(e) }}</td>
                  <td class="col-size">{{ e.kind === 'directory' ? '—' : formatSize(e.size) }}</td>
                  <td class="col-mtime">{{ formatTime(e.mtime) }}</td>
                </tr>
              </tbody>
            </table>
            <ul v-else-if="viewMode === 'list'" class="file-list-simple">
              <li
                v-for="e in sortedListEntries"
                :key="e.name + e.kind"
                :data-entry-rel="entryRel(e)"
                :class="{ 'row-selected': isListRowSelected(e) }"
                @click="onListClick(e, $event)"
                @dblclick="onListDblClick(e)"
                @contextmenu.prevent="openContextMenuFromEntry(e, $event)"
              >
                <img
                  v-if="shouldShowEntryThumb(e)"
                  :src="entryThumbUrl(e)"
                  alt=""
                  class="list-row-thumb"
                  loading="lazy"
                  @error="onEntryThumbError(e)"
                />
                <span v-else class="file-ico" :class="e.kind === 'directory' ? 'ico-dir' : 'ico-file'" />
                {{ e.name }}
              </li>
            </ul>
            <div v-else class="file-tiles">
              <button
                v-for="e in sortedListEntries"
                :key="e.name + e.kind"
                type="button"
                class="tile-item"
                :data-entry-rel="entryRel(e)"
                :class="{ 'tile-selected': isListRowSelected(e) }"
                @click="onListClick(e, $event)"
                @dblclick="onListDblClick(e)"
                @contextmenu.prevent="openContextMenuFromEntry(e, $event)"
              >
                <img
                  v-if="shouldShowEntryThumb(e)"
                  :src="entryThumbUrl(e)"
                  alt=""
                  class="tile-thumb"
                  loading="lazy"
                  @error="onEntryThumbError(e)"
                />
                <span v-else class="tile-ico" :class="e.kind === 'directory' ? 'ico-dir' : 'ico-file'" />
                <span class="tile-name">{{ e.name }}</span>
              </button>
            </div>
          </template>
            <p v-else class="muted pad">{{ t('explorer.emptyFolder') }}</p>
          </div>
        </div>
      </section>

      <section class="props-panel">
        <div class="panel-title panel-title-bar">{{ t('explorer.props') }}</div>
        <div v-if="!selectedNode" class="props-empty">{{ t('explorer.propsEmpty') }}</div>
        <div v-else class="props-body">
          <p v-if="selectedCount > 1" class="props-multi">{{ t('explorer.selectedN').replace('{n}', String(selectedCount)) }}</p>
          <dl v-if="selectedCount <= 1" class="props-dl">
            <div>
              <dt>{{ t('explorer.name') }}</dt>
              <dd>{{ selectedNode.name }}</dd>
            </div>
            <div>
              <dt>{{ t('explorer.type') }}</dt>
              <dd>{{ selectedNode.kind === 'directory' ? t('explorer.folder') : t('explorer.file') }}</dd>
            </div>
            <div>
              <dt>{{ t('explorer.relPath') }}</dt>
              <dd class="mono">{{ selectedNode.relPath || '—' }}</dd>
            </div>
            <div v-if="selectedNode.kind === 'file'">
              <dt>{{ t('explorer.size') }}</dt>
              <dd>{{ formatSize(selectedNode.size) }}</dd>
            </div>
            <div>
              <dt>{{ t('explorer.mtime') }}</dt>
              <dd>{{ formatTime(selectedNode.mtime) }}</dd>
            </div>
          </dl>

          <div v-if="selectedCount <= 1 && selectedNode.kind === 'file' && isPreviewableImage(selectedNode.name)" class="preview-block">
            <div class="preview-title">{{ t('explorer.preview') }}</div>
            <div class="preview-frame">
              <img
                :key="imagePreviewObjectUrl || previewUrl"
                :src="imagePreviewObjectUrl || previewUrl"
                :alt="selectedNode.name"
                class="preview-img"
                decoding="async"
                crossorigin="anonymous"
                @load="previewErr = false"
                @error="previewErr = true"
              />
              <p v-if="previewErr" class="preview-fail">{{ t('explorer.preview.imageFail') }}</p>
            </div>
          </div>

          <div v-if="selectedCount <= 1 && selectedNode.kind === 'file' && isPreviewableText(selectedNode.name)" class="preview-block">
            <div class="preview-title">{{ t('explorer.preview') }}</div>
            <div class="preview-frame preview-text-frame">
              <p v-if="textPreviewLoading" class="preview-muted">{{ t('common.loading') }}</p>
              <p v-else-if="textPreviewError" class="preview-fail">{{ t('explorer.preview.textFail') }}</p>
              <pre v-else class="text-preview-pre">{{ textPreviewText }}</pre>
            </div>
          </div>

          <div v-if="selectedCount <= 1 && selectedNode.kind === 'file'" class="url-qr-block">
            <label class="url-mode-row">
              <span class="url-mode-label">{{ t('explorer.urlMode') }}</span>
              <select v-model="urlDisplayMode" class="url-mode-select">
                <option value="browser">{{ t('explorer.urlMode.browser') }}</option>
                <option value="lan">{{ t('explorer.urlMode.lan') }}</option>
                <option value="public">{{ t('explorer.urlMode.public') }}</option>
                <option value="local">{{ t('explorer.urlMode.local') }}</option>
              </select>
            </label>
            <p v-if="urlDisplayMode === 'lan'" class="url-base-hint muted sm">{{ t('explorer.urlLanHint') }}</p>
            <input
              v-if="urlDisplayMode === 'lan'"
              v-model="lanOriginInput"
              type="text"
              class="url-base-input mono"
              placeholder="http://192.168.1.10:8080"
              @change="persistLanOrigin"
            />
            <p v-if="urlDisplayMode === 'public'" class="url-base-hint muted sm">{{ t('explorer.urlPublicHint') }}</p>
            <input
              v-if="urlDisplayMode === 'public'"
              v-model="publicOriginInput"
              type="text"
              class="url-base-input mono"
              placeholder="https://example.com"
              @change="persistPublicOrigin"
            />
            <p v-if="urlDisplayMode === 'local' && !storagePath" class="muted sm url-local-warn">{{ t('explorer.urlLocalNoStorage') }}</p>
            <p class="full-url-label">{{ t('explorer.fullUrl') }}</p>
            <p class="full-url mono">{{ displayUrl }}</p>
            <div class="props-actions props-actions-row">
              <button type="button" class="tb tb-secondary" @click="copyDisplayedUrl">{{ t('explorer.copyUrl') }}</button>
              <button type="button" class="tb tb-primary" @click="openFileNode(selectedNode)">{{ t('explorer.open') }}</button>
              <button type="button" class="tb tb-accent" :disabled="downloading" @click="runDownloadSelection">{{ t('explorer.download') }}</button>
            </div>
            <p class="qr-hint muted sm">{{ t('explorer.qrHint') }}</p>
            <div v-if="filePublicUrlQr" class="qr-wrap">
              <img :src="filePublicUrlQr" alt="" class="qr-img" width="160" height="160" />
            </div>
          </div>
          <div v-else-if="selectedCount <= 1 && selectedNode.kind === 'directory'" class="url-qr-block url-dir-block">
            <label class="url-mode-row">
              <span class="url-mode-label">{{ t('explorer.urlMode') }}</span>
              <select v-model="urlDisplayMode" class="url-mode-select">
                <option value="browser">{{ t('explorer.urlMode.browser') }}</option>
                <option value="lan">{{ t('explorer.urlMode.lan') }}</option>
                <option value="public">{{ t('explorer.urlMode.public') }}</option>
                <option value="local">{{ t('explorer.urlMode.local') }}</option>
              </select>
            </label>
            <p v-if="urlDisplayMode === 'lan'" class="url-base-hint muted sm">{{ t('explorer.urlLanHint') }}</p>
            <input
              v-if="urlDisplayMode === 'lan'"
              v-model="lanOriginInput"
              type="text"
              class="url-base-input mono"
              placeholder="http://192.168.1.10:8080"
              @change="persistLanOrigin"
            />
            <p v-if="urlDisplayMode === 'public'" class="url-base-hint muted sm">{{ t('explorer.urlPublicHint') }}</p>
            <input
              v-if="urlDisplayMode === 'public'"
              v-model="publicOriginInput"
              type="text"
              class="url-base-input mono"
              placeholder="https://example.com"
              @change="persistPublicOrigin"
            />
            <p v-if="urlDisplayMode === 'local' && !storagePath" class="muted sm url-local-warn">{{ t('explorer.urlLocalNoStorage') }}</p>
            <p class="full-url-label">{{ t('explorer.fullUrl') }}</p>
            <p class="full-url mono">{{ displayUrl }}</p>
            <div class="props-actions">
              <button type="button" class="tb tb-secondary" @click="copyDisplayedUrl">{{ t('explorer.copyUrl') }}</button>
            </div>
            <p class="qr-hint muted sm">{{ t('explorer.qrHint') }}</p>
            <div v-if="filePublicUrlQr" class="qr-wrap">
              <img :src="filePublicUrlQr" alt="" class="qr-img" width="160" height="160" />
            </div>
          </div>
        </div>
      </section>
    </div>

    <p v-if="msg" class="msg-line">{{ msg }}</p>

    <div v-if="pendingDeletes.length" class="modal-mask" role="dialog" aria-modal="true" @click.self="pendingDeletes = []">
      <div class="modal-box">
        <h3 class="modal-title">{{ t('explorer.deleteConfirm') }}</h3>
        <template v-if="pendingDeletes.length === 1">
          <p class="modal-text">
            {{ pendingDeletes[0].kind === 'directory' ? t('explorer.deleteDir') : t('explorer.deleteFile') }}:
            <strong>{{ pendingDeletes[0].name }}</strong>
          </p>
          <p class="modal-path mono">{{ pendingDeletes[0].relPath }}</p>
        </template>
        <template v-else>
          <p class="modal-text">{{ pendingDeletes.length }} {{ t('explorer.items') }}</p>
          <ul class="modal-list">
            <li v-for="(n, i) in pendingDeletes" :key="i" class="mono">{{ n.relPath }}</li>
          </ul>
        </template>
        <div class="modal-actions">
          <button type="button" class="tb tb-secondary" @click="pendingDeletes = []">{{ t('explorer.cancel') }}</button>
          <button type="button" class="tb tb-danger-solid" @click="confirmDelete">{{ t('explorer.confirm') }}</button>
        </div>
      </div>
    </div>

    <div
      v-if="ctxMenu.show"
      class="ctx-menu"
      :style="{ left: ctxMenu.x + 'px', top: ctxMenu.y + 'px' }"
      role="menu"
      @click.stop
    >
      <button type="button" role="menuitem" @click="ctxOpen">{{ ctxOpenLabel }}</button>
      <button v-if="ctxPrimaryFile" type="button" role="menuitem" @click="ctxCopyFileUrl">{{ t('explorer.ctx.copyUrl') }}</button>
      <button type="button" role="menuitem" @click="ctxCopyPath">{{ t('explorer.ctx.copyPath') }}</button>
      <button v-if="ctxCanRename" type="button" role="menuitem" @click="ctxRename">{{ t('explorer.ctx.rename') }}</button>
      <button type="button" role="menuitem" @click="ctxRefresh">{{ t('explorer.ctx.refresh') }}</button>
      <button type="button" role="menuitem" @click="ctxSelectAll">{{ t('explorer.ctx.selectAll') }}</button>
      <button type="button" role="menuitem" class="ctx-danger" @click="ctxDelete">{{ t('explorer.ctx.delete') }}</button>
    </div>

    <div v-if="renameOpen" class="modal-mask" role="dialog" aria-modal="true" @click.self="renameOpen = false">
      <div class="modal-box">
        <h3 class="modal-title">{{ t('explorer.renameTitle') }}</h3>
        <p class="modal-text">{{ t('explorer.renamePrompt') }}</p>
        <input
          ref="renameInputRef"
          v-model="renameValue"
          type="text"
          class="modal-input"
          spellcheck="false"
          @keydown.enter.prevent="confirmRename"
        />
        <div class="modal-actions">
          <button type="button" class="tb tb-secondary" @click="renameOpen = false">{{ t('explorer.cancel') }}</button>
          <button type="button" class="tb tb-primary" @click="confirmRename">{{ t('explorer.renameTitle') }}</button>
        </div>
      </div>
    </div>

    <div v-if="newFolderOpen" class="modal-mask" role="dialog" aria-modal="true" @click.self="newFolderOpen = false">
      <div class="modal-box">
        <h3 class="modal-title">{{ t('explorer.newFolder') }}</h3>
        <p class="modal-text">{{ t('explorer.newFolderPrompt') }}</p>
        <input
          ref="newFolderInputRef"
          v-model="newFolderName"
          type="text"
          class="modal-input"
          :placeholder="t('explorer.newFolderDefault')"
          spellcheck="false"
          @keydown.enter.prevent="confirmNewFolder"
        />
        <div class="modal-actions">
          <button type="button" class="tb tb-secondary" @click="newFolderOpen = false">{{ t('explorer.cancel') }}</button>
          <button type="button" class="tb tb-primary" @click="confirmNewFolder">{{ t('explorer.newFolder') }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import QRCode from 'qrcode';
import FsTreeNode from './FsTreeNode.vue';
import type { TreeNode } from './fsTreeTypes';
import {
  deleteProjectFsEntry,
  downloadBlobWithProgress,
  downloadProjectZipBlob,
  listProjectFs,
  mkdirProjectFs,
  renameProjectFsEntry,
  shouldUseChunkUpload,
  uploadFileInChunks,
  uploadFilesWithProgress,
  type FsEntry,
} from '../api';
import { useI18n } from '../i18n';

const LAN_BASE_KEY = 'bigdata_explorer_lan_origin';
const PUBLIC_BASE_KEY = 'bigdata_explorer_public_origin';

type UrlDisplayMode = 'browser' | 'lan' | 'public' | 'local';

const props = defineProps<{ projectId: string; storagePath?: string }>();

const { t } = useI18n();

const rootNodes = ref<TreeNode[]>([]);
const treeLoading = ref(false);
const treeError = ref<string | null>(null);
const selectedNode = ref<TreeNode | null>(null);
const currentAddressPath = ref('');
const msg = ref<string | null>(null);
const fileInputMulti = ref<HTMLInputElement | null>(null);
const fileInputDir = ref<HTMLInputElement | null>(null);
const newFolderOpen = ref(false);
const newFolderName = ref('');
const newFolderInputRef = ref<HTMLInputElement | null>(null);
const previewErr = ref(false);

const listEntries = ref<FsEntry[]>([]);
const listLoading = ref(false);
const listError = ref<string | null>(null);
const viewMode = ref<'details' | 'list' | 'tiles'>('details');
const sortKey = ref<'name' | 'size' | 'mtime'>('name');
const sortDir = ref<'asc' | 'desc'>('asc');
const uploading = ref(false);
const uploadPercent = ref(0);
const uploadLabel = ref('');

const addressInput = ref('');
const textPreviewLoading = ref(false);
const textPreviewError = ref(false);
const textPreviewText = ref('');
/** 缩略图 URL 加载失败时记录，避免重复请求与控制台刷屏 */
const thumbLoadFailed = ref<Set<string>>(new Set());

const listScrollRef = ref<HTMLElement | null>(null);
const selectedRelPaths = ref<Set<string>>(new Set());
const shiftAnchorIdx = ref(-1);
const rubberBand = ref({ active: false, x1: 0, y1: 0, x2: 0, y2: 0 });
const ctxMenu = ref({ show: false, x: 0, y: 0 });
const renameOpen = ref(false);
const renameValue = ref('');
const renameTargetRel = ref('');
const renameInputRef = ref<HTMLInputElement | null>(null);
const pendingDeletes = ref<TreeNode[]>([]);
const filePublicUrlQr = ref('');
/** 图片预览优先使用 fetch 后的 blob URL，避免部分环境下 img 直接加载静态路径失败 */
const imagePreviewObjectUrl = ref<string | null>(null);
const urlDisplayMode = ref<UrlDisplayMode>('browser');
const lanOriginInput = ref('');
const publicOriginInput = ref('');
const rootTreeExpanded = ref(true);
const downloading = ref(false);
const downloadPercent = ref(0);
const downloadLabel = ref('');
let rubberListeners: { move: (e: MouseEvent) => void; up: (e: MouseEvent) => void } | null = null;

const selectedCount = computed(() => selectedRelPaths.value.size);

const rubberBandStyle = computed(() => {
  const b = rubberBand.value;
  const l = Math.min(b.x1, b.x2);
  const t = Math.min(b.y1, b.y2);
  const w = Math.abs(b.x2 - b.x1);
  const h = Math.abs(b.y2 - b.y1);
  return {
    left: `${l}px`,
    top: `${t}px`,
    width: `${w}px`,
    height: `${h}px`,
  };
});

const ctxPrimaryKind = ref<'file' | 'directory'>('file');

const ctxOpenLabel = computed(() =>
  ctxPrimaryKind.value === 'directory' ? t('explorer.ctx.openFolder') : t('explorer.ctx.open')
);
const ctxPrimaryFile = computed(() => ctxPrimaryKind.value === 'file');
const ctxCanRename = computed(() => selectedRelPaths.value.size === 1);

const canGoUp = computed(() => !!currentAddressPath.value);

const currentPathDisplay = computed(() => currentAddressPath.value || t('explorer.root'));

const treeSelectedPath = computed(() => {
  const n = selectedNode.value;
  if (!n) return '';
  if (n.kind === 'directory') return n.relPath;
  return parentRelPath(n.relPath);
});

function normalizedOrigin(raw: string): string {
  const s = raw.trim().replace(/\/+$/, '');
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) return `http://${s}`;
  return s;
}

function originForMode(mode: UrlDisplayMode): string {
  if (typeof window === 'undefined') return '';
  if (mode === 'browser') return window.location.origin;
  if (mode === 'lan') {
    const o = normalizedOrigin(lanOriginInput.value);
    return o || window.location.origin;
  }
  if (mode === 'public') {
    const o = normalizedOrigin(publicOriginInput.value);
    return o || window.location.origin;
  }
  return '';
}

function localDiskPathForRel(rel: string): string {
  const base = (props.storagePath || '').trim();
  const parts = rel.split('/').filter(Boolean);
  if (!base) return parts.join('/');
  const sep = /\\/.test(base) ? '\\' : '/';
  return [base.replace(/[/\\]+$/, ''), ...parts].join(sep);
}

const treeRootRowSelected = computed(() => treeSelectedPath.value === '');

const displayUrl = computed(() => {
  const n = selectedNode.value;
  if (!n || selectedCount.value > 1) return '';
  if (urlDisplayMode.value === 'local') {
    return localDiskPathForRel(n.relPath);
  }
  let path = staticFileUrl(n.relPath);
  if (n.kind === 'directory' && !path.endsWith('/')) path += '/';
  return `${originForMode(urlDisplayMode.value)}${path}`;
});

const sortedListEntries = computed(() => {
  const entries = [...listEntries.value];
  const key = sortKey.value;
  const dirMul = sortDir.value === 'asc' ? 1 : -1;
  entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
    let cmp = 0;
    if (key === 'name') cmp = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    else if (key === 'size') cmp = a.size - b.size;
    else cmp = new Date(a.mtime).getTime() - new Date(b.mtime).getTime();
    return cmp * dirMul;
  });
  return entries;
});

function setSort(key: 'name' | 'size' | 'mtime') {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc';
  } else {
    sortKey.value = key;
    sortDir.value = key === 'name' ? 'asc' : 'desc';
  }
}

function entryTypeLabel(e: FsEntry): string {
  if (e.kind === 'directory') return t('explorer.folder');
  const m = e.name.match(/\.([^.]+)$/);
  return m ? `${m[1].toUpperCase()} ${t('explorer.file')}` : t('explorer.file');
}

function entryToNode(entry: FsEntry, parentRel: string): TreeNode {
  return {
    name: entry.name,
    relPath: joinPath(parentRel, entry.name),
    kind: entry.kind,
    size: entry.size,
    mtime: entry.mtime,
    expanded: false,
    loaded: false,
  };
}

function entryRel(e: FsEntry): string {
  return joinPath(currentAddressPath.value, e.name);
}

function isListRowSelected(e: FsEntry): boolean {
  const r = entryRel(e);
  if (selectedRelPaths.value.size > 0) return selectedRelPaths.value.has(r);
  return selectedNode.value?.relPath === r;
}

function onListClick(e: FsEntry, ev: MouseEvent) {
  previewErr.value = false;
  const rel = entryRel(e);
  const idx = sortedListEntries.value.findIndex((x) => x.name === e.name && x.kind === e.kind);
  const node = entryToNode(e, currentAddressPath.value);

  if (ev.ctrlKey || ev.metaKey) {
    const next = new Set(selectedRelPaths.value);
    if (next.has(rel)) next.delete(rel);
    else next.add(rel);
    selectedRelPaths.value = next;
    selectedNode.value = node;
    shiftAnchorIdx.value = idx;
    return;
  }
  if (ev.shiftKey && shiftAnchorIdx.value >= 0 && idx >= 0) {
    const a = Math.min(shiftAnchorIdx.value, idx);
    const b = Math.max(shiftAnchorIdx.value, idx);
    const next = new Set<string>();
    for (let i = a; i <= b; i++) {
      next.add(entryRel(sortedListEntries.value[i]));
    }
    selectedRelPaths.value = next;
    selectedNode.value = node;
    return;
  }
  selectedRelPaths.value = new Set([rel]);
  shiftAnchorIdx.value = idx;
  selectedNode.value = node;
}

function onListDblClick(e: FsEntry) {
  if (e.kind === 'directory') {
    const parent = currentAddressPath.value;
    currentAddressPath.value = joinPath(parent, e.name);
    selectedNode.value = entryToNode(e, parent);
    selectedRelPaths.value = new Set([selectedNode.value.relPath]);
    previewErr.value = false;
    return;
  }
  openFileNode(entryToNode(e, currentAddressPath.value));
}

function goRoot() {
  currentAddressPath.value = '';
  selectedNode.value = null;
  selectedRelPaths.value = new Set();
  shiftAnchorIdx.value = -1;
}

function selectAllInFolder() {
  const next = new Set<string>();
  for (const e of sortedListEntries.value) {
    next.add(entryRel(e));
  }
  selectedRelPaths.value = next;
  if (sortedListEntries.value.length) {
    const last = sortedListEntries.value[sortedListEntries.value.length - 1];
    selectedNode.value = entryToNode(last, currentAddressPath.value);
  }
}

function onListKeydown(ev: KeyboardEvent) {
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'a') {
    ev.preventDefault();
    selectAllInFolder();
  }
  if (ev.key === 'Escape') {
    ctxMenu.value.show = false;
    rubberBand.value.active = false;
  }
}

function onRubberBandStart(ev: MouseEvent) {
  if (ev.button !== 0) return;
  const el = listScrollRef.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const x1 = ev.clientX;
  const y1 = ev.clientY;
  rubberBand.value = { active: true, x1, y1, x2: x1, y2: y1 };
  const move = (e: MouseEvent) => {
    rubberBand.value = {
      ...rubberBand.value,
      x2: e.clientX,
      y2: e.clientY,
    };
  };
  const up = () => {
    document.removeEventListener('mousemove', move);
    document.removeEventListener('mouseup', up);
    finishRubberBand(rect);
    rubberBand.value = { active: false, x1: 0, y1: 0, x2: 0, y2: 0 };
  };
  document.addEventListener('mousemove', move);
  document.addEventListener('mouseup', up);
}

function rectsIntersect(
  a: { left: number; top: number; right: number; bottom: number },
  b: DOMRect
): boolean {
  return !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
}

function finishRubberBand(scrollRect: DOMRect) {
  const b = rubberBand.value;
  const band = {
    left: Math.min(b.x1, b.x2),
    top: Math.min(b.y1, b.y2),
    right: Math.max(b.x1, b.x2),
    bottom: Math.max(b.y1, b.y2),
  };
  if (band.right - band.left < 4 && band.bottom - band.top < 4) return;
  const root = listScrollRef.value;
  if (!root) return;
  const next = new Set<string>();
  root.querySelectorAll<HTMLElement>('[data-entry-rel]').forEach((el) => {
    const r = el.getBoundingClientRect();
    if (rectsIntersect(band, r)) {
      const rel = el.dataset.entryRel;
      if (rel) next.add(rel);
    }
  });
  if (!next.size) return;
  selectedRelPaths.value = next;
  const firstRel = [...next][0];
  const name = firstRel.split('/').pop() || '';
  const e = sortedListEntries.value.find((x) => x.name === name);
  if (e) selectedNode.value = entryToNode(e, currentAddressPath.value);
}

function closeCtxMenu() {
  ctxMenu.value.show = false;
}

function openContextMenuFromEntry(e: FsEntry, ev: MouseEvent) {
  ev.preventDefault();
  if (!selectedRelPaths.value.has(entryRel(e))) {
    selectedRelPaths.value = new Set([entryRel(e)]);
    selectedNode.value = entryToNode(e, currentAddressPath.value);
  }
  ctxPrimaryKind.value = e.kind;
  ctxMenu.value = { show: true, x: ev.clientX, y: ev.clientY };
  nextTick(() => {
    const mw = 220;
    const mh = 280;
    const maxX = window.innerWidth - mw;
    const maxY = window.innerHeight - mh;
    ctxMenu.value.x = Math.min(ctxMenu.value.x, maxX);
    ctxMenu.value.y = Math.min(ctxMenu.value.y, maxY);
  });
}

function onTreeContextMenu(node: TreeNode, ev: MouseEvent) {
  ev.preventDefault();
  onSelect(node);
  ctxPrimaryKind.value = 'directory';
  ctxMenu.value = { show: true, x: ev.clientX, y: ev.clientY };
}

function ctxOpen() {
  closeCtxMenu();
  const n = selectedNode.value;
  if (!n) return;
  if (n.kind === 'directory') {
    currentAddressPath.value = n.relPath;
    selectedRelPaths.value = new Set([n.relPath]);
  } else {
    openFileNode(n);
  }
}

function copyDisplayedUrl() {
  const u = displayUrl.value;
  if (!u) return;
  void navigator.clipboard.writeText(u).then(
    () => {
      msg.value = t('explorer.urlCopied');
    },
    () => {
      msg.value = 'Clipboard unavailable';
    }
  );
}

function persistLanOrigin() {
  try {
    localStorage.setItem(LAN_BASE_KEY, lanOriginInput.value.trim());
  } catch {
    /* ignore */
  }
}

function persistPublicOrigin() {
  try {
    localStorage.setItem(PUBLIC_BASE_KEY, publicOriginInput.value.trim());
  } catch {
    /* ignore */
  }
}

function onTreeRootClick() {
  goRoot();
}

function triggerBrowserDownload(blob: Blob, filename: string) {
  const a = document.createElement('a');
  const u = URL.createObjectURL(blob);
  a.href = u;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(u);
}

function collectSelectedNodesForDownload(): TreeNode[] {
  const out: TreeNode[] = [];
  const rels = selectedRelPaths.value.size
    ? [...selectedRelPaths.value]
    : selectedNode.value
      ? [selectedNode.value.relPath]
      : [];
  for (const rel of rels) {
    const e = sortedListEntries.value.find((x) => entryRel(x) === rel);
    if (e) {
      out.push(entryToNode(e, currentAddressPath.value));
    } else if (selectedNode.value?.relPath === rel) {
      out.push(selectedNode.value);
    }
  }
  return out;
}

async function runDownloadSelection() {
  const nodes = collectSelectedNodesForDownload();
  if (!nodes.length) {
    msg.value = t('explorer.downloadNoFiles');
    return;
  }
  const paths = nodes.map((n) => n.relPath);
  const needZip = nodes.length > 1 || nodes.some((n) => n.kind === 'directory');
  msg.value = null;
  downloading.value = true;
  downloadPercent.value = 0;
  try {
    if (needZip) {
      downloadLabel.value = t('explorer.downloadingZip');
      const blob = await downloadProjectZipBlob(props.projectId, paths, (pct, loaded, total) => {
        downloadPercent.value = pct;
        if (total) {
          downloadLabel.value = `${pct}% · ${formatSize(loaded)} / ${formatSize(total)}`;
        } else {
          downloadLabel.value = `${formatSize(loaded)}…`;
        }
      });
      triggerBrowserDownload(blob, `download-${Date.now()}.zip`);
      msg.value = t('explorer.downloaded');
      return;
    }
    const node = nodes[0];
    const url = staticFileUrl(node.relPath);
    downloadLabel.value = `${t('explorer.downloading')} ${node.name}`;
    const blob = await downloadBlobWithProgress(url, (pct, loaded, total) => {
      downloadPercent.value = pct;
      if (total) {
        downloadLabel.value = `${pct}% · ${formatSize(loaded)} / ${formatSize(total)}`;
      }
    });
    triggerBrowserDownload(blob, node.name);
    msg.value = t('explorer.downloaded');
  } catch (e) {
    msg.value = e instanceof Error ? e.message : 'Download failed';
  } finally {
    downloading.value = false;
    downloadPercent.value = 0;
    downloadLabel.value = '';
  }
}

function qrHttpUrlForRel(rel: string, kind: 'file' | 'directory'): string {
  let path = staticFileUrl(rel);
  if (kind === 'directory' && !path.endsWith('/')) path += '/';
  const pub = normalizedOrigin(publicOriginInput.value);
  const lan = normalizedOrigin(lanOriginInput.value);
  const origin =
    pub ||
    lan ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  return `${origin}${path}`;
}

function ctxCopyFileUrl() {
  closeCtxMenu();
  const n = selectedNode.value;
  if (!n || n.kind !== 'file') return;
  let text: string;
  if (urlDisplayMode.value === 'local') {
    text = localDiskPathForRel(n.relPath);
  } else {
    text = `${originForMode(urlDisplayMode.value)}${staticFileUrl(n.relPath)}`;
  }
  void navigator.clipboard.writeText(text);
}

function ctxCopyPath() {
  closeCtxMenu();
  const n = selectedNode.value;
  if (!n) return;
  void navigator.clipboard.writeText(n.relPath);
}

function ctxRename() {
  closeCtxMenu();
  const n = selectedNode.value;
  if (!n || selectedRelPaths.value.size !== 1) return;
  renameTargetRel.value = n.relPath;
  renameValue.value = n.name;
  renameOpen.value = true;
  void nextTick(() => {
    renameInputRef.value?.focus();
    renameInputRef.value?.select();
  });
}

async function confirmRename() {
  const name = renameValue.value.trim();
  if (!name || /[/\\]/.test(name) || name === '.' || name === '..') {
    msg.value = t('explorer.pathInvalid');
    return;
  }
  renameOpen.value = false;
  try {
    await renameProjectFsEntry(props.projectId, renameTargetRel.value, name);
    msg.value = 'OK';
    await refreshTree();
  } catch (e) {
    msg.value = e instanceof Error ? e.message : 'rename failed';
  }
}

function ctxRefresh() {
  closeCtxMenu();
  void refreshTree();
}

function ctxSelectAll() {
  closeCtxMenu();
  selectAllInFolder();
}

function ctxDelete() {
  closeCtxMenu();
  requestDeleteSelection();
}

function requestDeleteSelection() {
  const rels = selectedRelPaths.value.size
    ? [...selectedRelPaths.value]
    : selectedNode.value
      ? [selectedNode.value.relPath]
      : [];
  if (!rels.length) return;
  const nodes: TreeNode[] = [];
  for (const rel of rels) {
    const e = sortedListEntries.value.find((x) => entryRel(x) === rel);
    if (e) nodes.push(entryToNode(e, currentAddressPath.value));
  }
  if (!nodes.length) return;
  pendingDeletes.value = nodes;
}

function parentRelPath(rel: string): string {
  const parts = rel.split('/').filter(Boolean);
  parts.pop();
  return parts.join('/');
}

function joinPath(base: string, name: string): string {
  return base ? `${base}/${name}` : name;
}

function mapEntriesToNodes(entries: FsEntry[], parentRel: string): TreeNode[] {
  const mapped = entries.map((e) => ({
    name: e.name,
    relPath: joinPath(parentRel, e.name),
    kind: e.kind,
    size: e.size,
    mtime: e.mtime,
    expanded: false,
    loaded: false,
  }));
  mapped.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
  return mapped;
}

/** 文件夹树仅显示目录 */
function mapEntriesToTreeNodes(entries: FsEntry[], parentRel: string): TreeNode[] {
  return mapEntriesToNodes(
    entries.filter((e) => e.kind === 'directory'),
    parentRel
  );
}

function staticFileUrl(relPath: string): string {
  const parts = relPath.split('/').filter(Boolean).map((p) => encodeURIComponent(p));
  return `/static/${props.projectId}/${parts.join('/')}`;
}

function isPreviewableText(name: string): boolean {
  if (/^(readme|license|changelog|dockerfile|makefile|gemfile|rakefile)$/i.test(name)) return true;
  return /\.(txt|md|markdown|json|jsonc|csv|tsv|xml|html?|css|js|mjs|cjs|ts|tsx|jsx|vue|yaml|yml|log|ini|toml|conf|cfg|sh|bat|ps1|py|rs|go|java|properties|sql|gitignore|env|less|scss|sass|map)$/i.test(
    name
  );
}

function entryThumbKey(e: FsEntry): string {
  return joinPath(currentAddressPath.value, e.name);
}

function entryThumbUrl(e: FsEntry): string {
  if (e.kind !== 'file' || !isPreviewableImage(e.name)) return '';
  return staticFileUrl(entryThumbKey(e));
}

function shouldShowEntryThumb(e: FsEntry): boolean {
  if (e.kind !== 'file' || !isPreviewableImage(e.name)) return false;
  return !thumbLoadFailed.value.has(entryThumbKey(e));
}

function onEntryThumbError(e: FsEntry) {
  const k = entryThumbKey(e);
  const next = new Set(thumbLoadFailed.value);
  next.add(k);
  thumbLoadFailed.value = next;
}

function normalizeRelPathInput(raw: string): string | null {
  const x = raw.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = x.split('/').filter((p) => p && p !== '.');
  if (parts.some((p) => p === '..')) return null;
  return parts.join('/');
}

async function applyAddressInput() {
  const n = normalizeRelPathInput(addressInput.value);
  if (n === null) {
    msg.value = t('explorer.pathInvalid');
    addressInput.value = currentAddressPath.value;
    return;
  }
  msg.value = null;
  try {
    await listProjectFs(props.projectId, n);
    currentAddressPath.value = n;
    selectedNode.value = null;
  } catch (e) {
    msg.value = e instanceof Error ? e.message : '…';
    addressInput.value = currentAddressPath.value;
  }
}

async function copyAddressPath() {
  const rel = normalizeRelPathInput(addressInput.value);
  const text = rel ?? '';
  try {
    await navigator.clipboard.writeText(text);
    msg.value = t('explorer.pathCopied');
  } catch {
    msg.value = 'Clipboard unavailable';
  }
}

async function loadChildren(node: TreeNode) {
  const r = await listProjectFs(props.projectId, node.relPath);
  node.children = mapEntriesToTreeNodes(r.entries, node.relPath);
  node.loaded = true;
}

async function loadListForPath() {
  listLoading.value = true;
  listError.value = null;
  try {
    const r = await listProjectFs(props.projectId, currentAddressPath.value);
    listEntries.value = r.entries;
  } catch (e) {
    listError.value = e instanceof Error ? e.message : '无法加载';
    listEntries.value = [];
  } finally {
    listLoading.value = false;
  }
}

async function refreshTree() {
  treeLoading.value = true;
  treeError.value = null;
  msg.value = null;
  previewErr.value = false;
  const savedPath = currentAddressPath.value;
  try {
    const r = await listProjectFs(props.projectId, '');
    rootNodes.value = mapEntriesToTreeNodes(r.entries, '');
    currentAddressPath.value = savedPath;
    selectedNode.value = null;
    selectedRelPaths.value = new Set();
    shiftAnchorIdx.value = -1;
    await loadListForPath();
  } catch (e) {
    treeError.value = e instanceof Error ? e.message : '无法读取目录';
    rootNodes.value = [];
  } finally {
    treeLoading.value = false;
  }
}

async function onToggle(node: TreeNode) {
  if (node.kind !== 'directory') return;
  if (!node.loaded) {
    try {
      await loadChildren(node);
    } catch (e) {
      msg.value = e instanceof Error ? e.message : '加载失败';
      return;
    }
  }
  node.expanded = !node.expanded;
}

function onSelect(node: TreeNode) {
  selectedNode.value = node;
  currentAddressPath.value = node.relPath;
  selectedRelPaths.value = new Set([node.relPath]);
  shiftAnchorIdx.value = -1;
  previewErr.value = false;
}

function onActivate(node: TreeNode) {
  void onToggle(node);
}

function goUpOne() {
  if (!canGoUp.value) return;
  const parts = currentAddressPath.value.split('/').filter(Boolean);
  parts.pop();
  currentAddressPath.value = parts.join('/');
  selectedNode.value = null;
  selectedRelPaths.value = new Set();
  shiftAnchorIdx.value = -1;
}

function openFileNode(node: TreeNode) {
  if (node.kind !== 'file') return;
  window.open(staticFileUrl(node.relPath), '_blank', 'noopener,noreferrer');
}

const previewUrl = computed(() => {
  const n = selectedNode.value;
  if (!n || n.kind !== 'file' || !isPreviewableImage(n.name)) return '';
  const base = staticFileUrl(n.relPath);
  const v = encodeURIComponent(n.mtime || String(n.size ?? 0));
  return `${base}?v=${v}`;
});

function isPreviewableImage(name: string): boolean {
  const base = name.trim();
  return /\.(png|jpe?g|jfif|pjpeg|gif|webp|svg|bmp|ico|avif)$/i.test(base);
}

function formatSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

async function confirmDelete() {
  const nodes = pendingDeletes.value;
  if (!nodes.length) return;
  pendingDeletes.value = [];
  msg.value = null;
  try {
    for (const n of nodes) {
      await deleteProjectFsEntry(props.projectId, n.relPath);
    }
    msg.value = t('explorer.deleted');
    selectedNode.value = null;
    selectedRelPaths.value = new Set();
    await refreshTree();
  } catch (e) {
    msg.value = e instanceof Error ? e.message : '删除失败';
  }
}

function onNewFolder() {
  newFolderName.value = t('explorer.newFolderDefault');
  newFolderOpen.value = true;
  void nextTick(() => {
    newFolderInputRef.value?.focus();
    newFolderInputRef.value?.select();
  });
}

async function confirmNewFolder() {
  const trimmed = newFolderName.value.trim();
  if (!trimmed || /[/\\]/.test(trimmed) || trimmed === '.' || trimmed === '..') {
    msg.value = t('explorer.pathInvalid');
    return;
  }
  const rel = joinPath(currentAddressPath.value, trimmed);
  msg.value = null;
  newFolderOpen.value = false;
  try {
    await mkdirProjectFs(props.projectId, rel);
    msg.value = t('explorer.folderCreated');
    await refreshTree();
  } catch (e) {
    msg.value = e instanceof Error ? e.message : 'mkdir failed';
  }
}

function onUploadPick(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const files = input.files ? Array.from(input.files) : [];
  input.value = '';
  if (!files.length) return;
  void runUpload(files);
}

async function runUpload(files: File[]) {
  msg.value = null;
  uploading.value = true;
  uploadPercent.value = 0;
  uploadLabel.value = `${t('explorer.uploading')} (${files.length})…`;
  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      uploadLabel.value = `${t('explorer.uploading')} (${i + 1}/${files.length}) ${f.name}`;
      if (shouldUseChunkUpload(f)) {
        await uploadFileInChunks(props.projectId, f, currentAddressPath.value, (pct, loaded, total) => {
          uploadPercent.value = pct;
          if (total) {
            uploadLabel.value = `${f.name} ${pct}% · ${formatSize(loaded)} / ${formatSize(total)}`;
          } else {
            uploadLabel.value = `${f.name} ${pct}%`;
          }
        });
      } else {
        await uploadFilesWithProgress(props.projectId, [f], currentAddressPath.value, (pct, loaded, total) => {
          uploadPercent.value = pct;
          if (total) {
            uploadLabel.value = `${f.name} ${pct}% · ${formatSize(loaded)} / ${formatSize(total)}`;
          } else {
            uploadLabel.value = `${formatSize(loaded)}…`;
          }
        });
      }
    }
    msg.value = `${t('explorer.uploaded')} ${files.length} ${t('explorer.items')}`;
    await refreshTree();
  } catch (e) {
    msg.value = e instanceof Error ? e.message : 'Upload failed';
  } finally {
    uploading.value = false;
  }
}

watch(
  currentAddressPath,
  (p) => {
    addressInput.value = p;
  },
  { immediate: true }
);

watch(currentAddressPath, () => {
  thumbLoadFailed.value = new Set();
  void loadListForPath();
});

watch(
  () => props.projectId,
  () => {
    thumbLoadFailed.value = new Set();
    void refreshTree();
  }
);

watch(previewUrl, () => {
  previewErr.value = false;
});

watch(
  () =>
    [
      selectedNode.value?.relPath,
      selectedNode.value?.kind,
      selectedNode.value?.name,
    ] as const,
  async (_, __, onCleanup) => {
    if (imagePreviewObjectUrl.value) {
      URL.revokeObjectURL(imagePreviewObjectUrl.value);
      imagePreviewObjectUrl.value = null;
    }
    const n = selectedNode.value;
    if (!n || n.kind !== 'file' || !isPreviewableImage(n.name)) return;
    previewErr.value = false;
    const ac = new AbortController();
    onCleanup(() => ac.abort());
    try {
      const res = await fetch(staticFileUrl(n.relPath), {
        credentials: 'same-origin',
        signal: ac.signal,
      });
      if (!res.ok) throw new Error('fetch failed');
      const blob = await res.blob();
      imagePreviewObjectUrl.value = URL.createObjectURL(blob);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      previewErr.value = true;
    }
  },
  { immediate: true }
);

watch(
  () =>
    [
      selectedNode.value?.relPath,
      selectedNode.value?.kind,
      selectedCount.value,
      urlDisplayMode.value,
      lanOriginInput.value,
      publicOriginInput.value,
    ] as const,
  async () => {
    filePublicUrlQr.value = '';
    const n = selectedNode.value;
    if (selectedCount.value !== 1 || !n) return;
    if (urlDisplayMode.value === 'local') return;
    try {
      const url = qrHttpUrlForRel(n.relPath, n.kind);
      filePublicUrlQr.value = await QRCode.toDataURL(url, {
        width: 160,
        margin: 1,
      });
    } catch {
      filePublicUrlQr.value = '';
    }
  },
  { immediate: true }
);

watch(
  selectedNode,
  async (n, _o, onCleanup) => {
    textPreviewText.value = '';
    textPreviewError.value = false;
    textPreviewLoading.value = false;
    if (!n || n.kind !== 'file' || !isPreviewableText(n.name)) return;
    const ac = new AbortController();
    onCleanup(() => ac.abort());
    textPreviewLoading.value = true;
    try {
      const res = await fetch(staticFileUrl(n.relPath), { signal: ac.signal });
      if (!res.ok) throw new Error('fetch failed');
      const text = await res.text();
      const max = 262144;
      textPreviewText.value =
        text.length > max ? text.slice(0, max) + '\n\n' + t('explorer.preview.textTruncated') : text;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      textPreviewError.value = true;
    } finally {
      textPreviewLoading.value = false;
    }
  },
  { deep: true }
);

function onDocumentClick() {
  ctxMenu.value.show = false;
}

onMounted(() => {
  try {
    lanOriginInput.value = localStorage.getItem(LAN_BASE_KEY) || '';
    publicOriginInput.value = localStorage.getItem(PUBLIC_BASE_KEY) || '';
  } catch {
    /* ignore */
  }
  void refreshTree();
  document.addEventListener('click', onDocumentClick);
});

onUnmounted(() => {
  document.removeEventListener('click', onDocumentClick);
  if (imagePreviewObjectUrl.value) {
    URL.revokeObjectURL(imagePreviewObjectUrl.value);
    imagePreviewObjectUrl.value = null;
  }
});
</script>

<style scoped>
.explorer {
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background: #fff;
  overflow: hidden;
  font-size: 13px;
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: #1e293b;
  border-bottom: 1px solid #0f172a;
}
.tb {
  font: inherit;
  font-weight: 600;
  padding: 6px 14px;
  border-radius: 6px;
  cursor: pointer;
  border: 2px solid transparent;
}
.tb:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.tb-primary {
  background: #38bdf8;
  color: #0f172a;
  border-color: #0ea5e9;
}
.tb-primary:hover:not(:disabled) {
  background: #7dd3fc;
}
.tb-secondary {
  background: #f8fafc;
  color: #0f172a;
  border-color: #94a3b8;
}
.tb-secondary:hover:not(:disabled) {
  background: #e2e8f0;
}
.tb-accent {
  background: #22c55e;
  color: #052e16;
  border-color: #16a34a;
}
.tb-accent:hover:not(:disabled) {
  background: #4ade80;
}
.tb-danger {
  background: #fff;
  color: #b91c1c;
  border: 2px solid #ef4444;
}
.tb-danger:hover:not(:disabled) {
  background: #fef2f2;
}
.tb-danger-solid {
  background: #dc2626;
  color: #fff;
  border-color: #991b1b;
}
.tb-danger-solid:hover:not(:disabled) {
  background: #ef4444;
}
.toolbar-hint {
  margin-left: auto;
  font-size: 12px;
  color: #e2e8f0;
}
.toolbar-hint code {
  background: #334155;
  color: #f1f5f9;
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 11px;
}
.toolbar-upload-note {
  flex: 1 1 100%;
  margin: 0;
  padding: 0 12px 8px;
  font-size: 11px;
  line-height: 1.45;
  color: #94a3b8;
}
.tb-sep {
  width: 1px;
  height: 24px;
  background: #475569;
  margin: 0 4px;
}
.address {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  padding: 8px 12px;
  background: #f1f5f9;
  border-bottom: 1px solid #cbd5e1;
}
.addr-label {
  color: #334155;
  font-weight: 600;
  flex-shrink: 0;
  font-size: 12px;
}
.address-input-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.addr-prefix {
  color: #64748b;
  font-size: 12px;
  flex-shrink: 0;
}
.addr-field {
  flex: 1;
  min-width: 120px;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  font-size: 13px;
  background: #fff;
}
.addr-copy {
  flex-shrink: 0;
}
.split {
  display: grid;
  grid-template-columns: minmax(200px, 0.95fr) minmax(260px, 1.35fr) minmax(220px, 1fr);
  gap: 0;
  min-height: 360px;
  max-height: min(70vh, 640px);
}
.tree-panel {
  border-right: 1px solid #cbd5e1;
  background: #fafafa;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}
.list-panel {
  border-right: 1px solid #cbd5e1;
  background: #fff;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  position: relative;
}
.list-panel-head {
  gap: 8px;
  flex-wrap: wrap;
}
.list-head-tools {
  display: flex;
  align-items: center;
  gap: 8px;
}
.list-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  font-weight: 600;
  color: #475569;
  text-transform: none;
  letter-spacing: normal;
}
.list-select {
  font: inherit;
  padding: 4px 8px;
  border-radius: 4px;
  border: 1px solid #cbd5e1;
  background: #fff;
  max-width: 140px;
}
.upload-progress {
  padding: 8px 12px;
  background: #ecfdf5;
  border-bottom: 1px solid #a7f3d0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.upload-progress-track {
  height: 8px;
  background: #d1fae5;
  border-radius: 4px;
  overflow: hidden;
}
.upload-progress-fill {
  height: 100%;
  background: linear-gradient(90deg, #22c55e, #16a34a);
  border-radius: 4px;
  transition: width 0.12s ease-out;
}
.upload-progress-text {
  font-size: 11px;
  color: #065f46;
  font-weight: 600;
}
.download-progress {
  background: #eff6ff;
  border-bottom: 1px solid #93c5fd;
}
.download-progress .upload-progress-text {
  color: #1e40af;
}
.download-progress-fill {
  background: linear-gradient(90deg, #3b82f6, #2563eb) !important;
}
.list-scroll {
  position: relative;
  overflow: auto;
  flex: 1;
  padding: 0;
  min-height: 120px;
}
.list-inner {
  position: relative;
  min-height: 100%;
}
.rubber-band {
  position: absolute;
  z-index: 5;
  pointer-events: none;
  border: 1px dashed #0ea5e9;
  background: rgba(14, 165, 233, 0.12);
  border-radius: 4px;
}
.props-multi {
  margin: 0 0 10px;
  padding: 8px 10px;
  border-radius: 8px;
  background: #e0f2fe;
  color: #0c4a6e;
  font-size: 12px;
  font-weight: 600;
}
.url-qr-block {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid #e2e8f0;
}
.props-actions-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.qr-hint {
  margin: 8px 0 6px;
  font-size: 12px;
}
.qr-wrap {
  display: flex;
  justify-content: flex-start;
}
.qr-img {
  display: block;
  border-radius: 8px;
  border: 1px solid #e2e8f0;
  background: #fff;
}
.ctx-menu {
  position: fixed;
  z-index: 2000;
  min-width: 180px;
  padding: 6px 0;
  margin: 0;
  list-style: none;
  background: #fff;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.18);
}
.ctx-menu button {
  display: block;
  width: 100%;
  text-align: left;
  padding: 8px 14px;
  border: none;
  background: transparent;
  font: inherit;
  cursor: pointer;
  color: #0f172a;
}
.ctx-menu button:hover {
  background: #f1f5f9;
}
.ctx-menu .ctx-danger {
  color: #b91c1c;
}
.modal-list {
  margin: 0 0 12px;
  padding-left: 18px;
  max-height: 200px;
  overflow: auto;
  font-size: 12px;
  color: #475569;
}
.modal-input {
  width: 100%;
  box-sizing: border-box;
  margin-bottom: 12px;
  padding: 8px 10px;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font: inherit;
}
.file-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.file-table thead {
  position: sticky;
  top: 0;
  background: #f8fafc;
  z-index: 1;
  box-shadow: 0 1px 0 #e2e8f0;
}
.file-table th {
  text-align: left;
  font-weight: 700;
  color: #334155;
  padding: 8px 10px;
  border-bottom: 1px solid #e2e8f0;
  white-space: nowrap;
}
.th-btn {
  border: none;
  background: transparent;
  font: inherit;
  font-weight: 700;
  color: inherit;
  cursor: pointer;
  padding: 0;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.th-btn:hover {
  color: #0369a1;
}
.sort-ind {
  font-size: 10px;
  opacity: 0.85;
}
.file-table td {
  padding: 6px 10px;
  border-bottom: 1px solid #f1f5f9;
  vertical-align: middle;
}
.file-table tbody tr {
  cursor: pointer;
}
.file-table tbody tr:hover {
  background: #f0f9ff;
}
.file-table tbody tr.row-selected {
  background: #e0f2fe;
}
.col-thumb {
  width: 44px;
  text-align: center;
  vertical-align: middle;
}
.thumb-img {
  width: 36px;
  height: 36px;
  object-fit: cover;
  border-radius: 4px;
  border: 1px solid #e2e8f0;
  vertical-align: middle;
  display: inline-block;
}
.thumb-fallback {
  display: inline-block;
  width: 28px;
  height: 28px;
  border-radius: 4px;
  vertical-align: middle;
}
.list-row-thumb {
  width: 22px;
  height: 22px;
  object-fit: cover;
  border-radius: 3px;
  margin-right: 8px;
  flex-shrink: 0;
}
.tile-thumb {
  width: 56px;
  height: 56px;
  object-fit: cover;
  border-radius: 6px;
  border: 1px solid #e2e8f0;
}
.col-name {
  width: 38%;
}
.col-type {
  width: 18%;
  color: #64748b;
  font-size: 12px;
}
.col-size {
  width: 14%;
  font-variant-numeric: tabular-nums;
  color: #475569;
  font-size: 12px;
}
.col-mtime {
  width: 26%;
  font-size: 12px;
  color: #64748b;
}
.file-ico {
  display: inline-block;
  width: 16px;
  height: 16px;
  margin-right: 8px;
  vertical-align: -3px;
  border-radius: 2px;
}
.ico-dir {
  background: linear-gradient(135deg, #fbbf24, #d97706);
}
.ico-file {
  background: linear-gradient(135deg, #94a3b8, #64748b);
}
.file-list-simple {
  list-style: none;
  margin: 0;
  padding: 6px 8px;
}
.file-list-simple li {
  padding: 6px 8px;
  border-radius: 4px;
  cursor: pointer;
  display: flex;
  align-items: center;
}
.file-list-simple li:hover {
  background: #f0f9ff;
}
.file-list-simple li.row-selected {
  background: #e0f2fe;
}
.file-tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 10px;
  padding: 12px;
}
.tile-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 12px 8px;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  background: #fafafa;
  cursor: pointer;
  font: inherit;
  text-align: center;
  min-height: 96px;
}
.tile-item:hover {
  background: #f0f9ff;
  border-color: #7dd3fc;
}
.tile-item.tile-selected {
  background: #e0f2fe;
  border-color: #38bdf8;
}
.tile-ico {
  width: 40px;
  height: 40px;
  border-radius: 6px;
}
.tile-name {
  font-size: 11px;
  line-height: 1.3;
  word-break: break-word;
  color: #334155;
  max-width: 100%;
}
.props-panel {
  background: #fff;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  padding-bottom: 0;
}
.props-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding-bottom: 12px;
}
.tree-root-wrap {
  margin: 0;
}
.tree-indent-root {
  padding-left: 6px;
}
.tree-root-row {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 6px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
}
.tree-root-row:hover {
  background: #e0f2fe;
}
.tree-root-row.selected {
  background: #bae6fd;
  outline: 1px solid #0284c7;
}
.tree-root-wrap .tw-toggle {
  width: 22px;
  height: 22px;
  padding: 0;
  border: 1px solid #64748b;
  border-radius: 3px;
  background: #fff;
  cursor: pointer;
  font-size: 10px;
  line-height: 1;
  flex-shrink: 0;
  color: #0f172a;
}
.tree-root-wrap .tw-ico {
  flex-shrink: 0;
}
.tree-root-wrap .tw-name {
  word-break: break-all;
  color: #0f172a;
}
.url-mode-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 8px;
}
.url-mode-label {
  font-size: 11px;
  font-weight: 600;
  color: #64748b;
}
.url-mode-select {
  font: inherit;
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  background: #fff;
  max-width: 100%;
}
.url-base-hint {
  margin: 0 0 6px;
}
.url-base-input {
  width: 100%;
  box-sizing: border-box;
  margin-bottom: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  font-size: 12px;
}
.url-local-warn {
  margin: 0 0 8px;
}
.full-url-label {
  font-size: 11px;
  font-weight: 700;
  color: #475569;
  margin: 0 0 4px;
}
.full-url {
  margin: 0 0 12px;
  font-size: 11px;
  line-height: 1.45;
  word-break: break-all;
  padding: 8px 10px;
  background: #f8fafc;
  border-radius: 6px;
  border: 1px solid #e2e8f0;
}
.url-dir-block {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid #e2e8f0;
}
.panel-title {
  padding: 0 12px;
  font-weight: 700;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: #475569;
  background: #e2e8f0;
  border-bottom: 1px solid #cbd5e1;
}
.panel-title-bar {
  min-height: 44px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
}
.list-panel-head.panel-title-bar {
  justify-content: space-between;
}
.tree-scroll {
  overflow: auto;
  flex: 1;
  padding: 8px;
}
.props-empty {
  padding: 24px 16px;
  color: #64748b;
  font-size: 14px;
}
.props-dl {
  margin: 0;
  padding: 12px 16px;
  font-size: 13px;
}
.props-dl > div {
  display: grid;
  grid-template-columns: 88px 1fr;
  gap: 8px;
  margin-bottom: 10px;
}
.props-dl dt {
  color: #64748b;
  font-weight: 600;
}
.props-dl dd {
  margin: 0;
  word-break: break-all;
}
.mono {
  font-family: ui-monospace, monospace;
  font-size: 12px;
}
.preview-block {
  padding: 0 16px 12px;
  border-top: 1px dashed #e2e8f0;
  margin-top: 8px;
}
.preview-title {
  font-size: 12px;
  font-weight: 700;
  color: #475569;
  margin: 12px 0 8px;
}
.preview-frame {
  background: #0f172a;
  border-radius: 8px;
  padding: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 120px;
}
.preview-img {
  max-width: 100%;
  max-height: min(320px, 40vh);
  object-fit: contain;
}
.preview-fail {
  color: #fca5a5;
  font-size: 13px;
  margin: 0;
}
.preview-muted {
  color: #94a3b8;
  font-size: 13px;
  margin: 0;
}
.preview-text-frame {
  align-items: stretch;
  justify-content: flex-start;
  min-height: 80px;
  max-height: min(360px, 50vh);
  overflow: auto;
}
.text-preview-pre {
  margin: 0;
  width: 100%;
  font-family: ui-monospace, 'Cascadia Code', monospace;
  font-size: 12px;
  line-height: 1.45;
  color: #e2e8f0;
  white-space: pre-wrap;
  word-break: break-word;
}
.props-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding: 0 16px;
  margin-top: 8px;
}
.msg-line {
  margin: 0;
  padding: 8px 12px;
  font-size: 12px;
  color: #334155;
  background: #f8fafc;
  border-top: 1px solid #e2e8f0;
}
.pad {
  padding: 10px;
}
.muted {
  color: #64748b;
}
.error {
  color: #b91c1c;
}
.modal-mask {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  padding: 16px;
}
.modal-box {
  background: #fff;
  border-radius: 12px;
  padding: 20px 24px;
  max-width: 420px;
  width: 100%;
  box-shadow: 0 25px 50px rgba(0, 0, 0, 0.25);
  border: 1px solid #e2e8f0;
}
.modal-title {
  margin: 0 0 12px;
  font-size: 18px;
  color: #0f172a;
}
.modal-text {
  margin: 0 0 8px;
  color: #334155;
  line-height: 1.5;
}
.modal-path {
  font-size: 12px;
  color: #64748b;
  word-break: break-all;
  margin: 0 0 16px;
}
.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
@media (max-width: 768px) {
  .split {
    grid-template-columns: 1fr;
    max-height: none;
  }
  .tree-panel {
    border-right: none;
    border-bottom: 1px solid #cbd5e1;
    max-height: 280px;
    order: 1;
  }
  .list-panel {
    border-right: none;
    border-bottom: 1px solid #cbd5e1;
    order: 2;
    max-height: 360px;
  }
  .props-panel {
    order: 3;
  }
}
</style>
