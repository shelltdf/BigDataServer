<template>
  <div class="panel">
    <h1>{{ t('admin.title') }}</h1>
    <p class="muted">{{ t('admin.subtitle') }}</p>

    <div class="tabs" role="tablist">
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'projects'"
        class="tab"
        :class="{ active: tab === 'projects' }"
        @click="tab = 'projects'"
      >
        {{ t('admin.tabProjects') }}
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'server'"
        class="tab"
        :class="{ active: tab === 'server' }"
        @click="tab = 'server'"
      >
        {{ t('admin.tabServer') }}
      </button>
    </div>

    <div v-show="tab === 'server'" class="tab-panel" role="tabpanel">
      <p v-if="serverLoading" class="muted">{{ t('common.loading') }}</p>
      <p v-else-if="serverError" class="error">{{ serverError }}</p>
      <template v-else-if="serverInfo">
        <p class="muted sm">{{ t('admin.serverPaths') }}</p>
        <dl class="paths">
          <div>
            <dt>{{ t('admin.dataDir') }}</dt>
            <dd>{{ relOr(serverInfo.dataDirectoryRelative, serverInfo.dataDirectory) }}</dd>
          </div>
          <div>
            <dt>{{ t('admin.serverConfigFile') }}</dt>
            <dd>{{ relOr(serverInfo.serverConfigPathRelative, serverInfo.serverConfigPath) }}</dd>
          </div>
          <div>
            <dt>{{ t('admin.registry') }}</dt>
            <dd>{{ relOr(serverInfo.registryPathRelative, serverInfo.registryPath) }}</dd>
          </div>
        </dl>
        <form class="inline-meta" @submit.prevent="onSaveServerMeta">
          <label>
            {{ t('admin.serverDesc') }}
            <input v-model="serverDescription" type="text" :placeholder="t('admin.serverDescPlaceholder')" />
          </label>
          <button type="submit" class="btn-save-meta" :disabled="savingServer">{{ t('static.save') }}</button>
        </form>
        <p v-if="serverMetaMsg" class="muted">{{ serverMetaMsg }}</p>
      </template>
    </div>

    <div v-show="tab === 'projects'" class="tab-panel" role="tabpanel">
      <h2 class="section-title">{{ t('admin.createHeading') }}</h2>
      <form class="form" @submit.prevent="onCreate">
        <label>
          {{ t('admin.name') }}
          <input v-model="name" type="text" :placeholder="t('admin.namePlaceholder')" required />
        </label>
        <label>
          {{ t('admin.type') }}
          <select v-model="type">
            <option value="static">{{ t('admin.typeStatic') }}</option>
            <option value="gis">{{ t('admin.typeGis') }}</option>
          </select>
        </label>
        <button type="submit" :disabled="creating">{{ t('admin.create') }}</button>
      </form>
      <p v-if="formError" class="error">{{ formError }}</p>

      <p v-if="loading" class="muted">{{ t('admin.loadingList') }}</p>
      <p v-else-if="listError" class="error">{{ listError }}</p>
      <table v-else>
        <thead>
          <tr>
            <th>{{ t('admin.thName') }}</th>
            <th>{{ t('admin.thType') }}</th>
            <th>{{ t('admin.thStorage') }}</th>
            <th>{{ t('admin.thConfig') }}</th>
            <th>{{ t('admin.thActions') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in projects" :key="p.id">
            <td>{{ p.name }}</td>
            <td>{{ typeLabel(p.type) }}</td>
            <td class="path-cell">{{ p.storagePathRelative ?? p.storagePath }}</td>
            <td class="path-cell muted">{{ p.configPathRelative ?? p.configPath }}</td>
            <td>
              <div class="row-actions">
                <button type="button" @click="goManage(p)">{{ t('admin.manage') }}</button>
                <button type="button" class="btn-del" @click="openDeleteModal(p)">{{ t('admin.delete') }}</button>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="!loading && projects.length === 0" class="muted">{{ t('admin.empty') }}</p>
      <p v-if="actionMsg" class="muted">{{ actionMsg }}</p>
    </div>

    <div
      v-if="deleteModal"
      class="modal-mask"
      role="dialog"
      aria-modal="true"
      aria-labelledby="del-title"
      @click.self="deleteModal = null"
    >
      <div class="modal-box">
        <h3 id="del-title" class="modal-title">{{ t('admin.deleteTitle') }}</h3>
        <p class="modal-text">
          {{ t('admin.deleteIntro') }}
          <strong>「{{ deleteModal.name }}」</strong>
          （{{ t('admin.type') }}：{{ typeLabel(deleteModal.type) }}）
        </p>
        <p class="modal-text warn">{{ t('admin.deleteWarn') }}</p>
        <p class="modal-path">{{ deleteModal.storagePathRelative ?? deleteModal.storagePath }}</p>
        <div class="modal-actions">
          <button type="button" class="btn-cancel" @click="deleteModal = null">{{ t('admin.cancel') }}</button>
          <button type="button" class="btn-confirm-del" @click="confirmDeleteProject">{{ t('admin.confirmDelete') }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import {
  createProject,
  deleteProject,
  fetchProjects,
  fetchServerInfo,
  patchServerMeta,
  type Project,
  type ProjectType,
} from '../api';
import { useI18n } from '../i18n';

const { t } = useI18n();

const tab = ref<'projects' | 'server'>('projects');

function typeLabel(pt: ProjectType): string {
  return pt === 'static' ? t('admin.typeStatic') : t('admin.typeGis');
}

function relOr(rel: string | undefined, abs: string): string {
  return rel && rel.length ? rel : abs;
}

const router = useRouter();
const projects = ref<Project[]>([]);
const loading = ref(true);
const listError = ref<string | null>(null);
const name = ref('');
const type = ref<ProjectType>('static');
const creating = ref(false);
const formError = ref<string | null>(null);
const actionMsg = ref<string | null>(null);
const deleteModal = ref<Project | null>(null);

const serverLoading = ref(true);
const serverError = ref<string | null>(null);
const serverInfo = ref<Awaited<ReturnType<typeof fetchServerInfo>> | null>(null);
const serverDescription = ref('');
const savingServer = ref(false);
const serverMetaMsg = ref<string | null>(null);

watch(serverInfo, (s) => {
  if (s?.serverConfig?.meta?.description !== undefined) {
    serverDescription.value = s.serverConfig.meta.description ?? '';
  }
});

async function loadServer() {
  serverLoading.value = true;
  serverError.value = null;
  try {
    serverInfo.value = await fetchServerInfo();
    serverDescription.value = serverInfo.value.serverConfig?.meta?.description ?? '';
  } catch (e) {
    serverError.value = e instanceof Error ? e.message : t('dashboard.loadError');
  } finally {
    serverLoading.value = false;
  }
}

async function onSaveServerMeta() {
  serverMetaMsg.value = null;
  savingServer.value = true;
  try {
    const cfg = await patchServerMeta({ description: serverDescription.value });
    if (serverInfo.value) serverInfo.value = { ...serverInfo.value, serverConfig: cfg };
    serverMetaMsg.value = t('admin.serverSaved');
  } catch (e) {
    serverMetaMsg.value = e instanceof Error ? e.message : t('dashboard.loadError');
  } finally {
    savingServer.value = false;
  }
}

function goManage(p: Project) {
  if (p.type === 'static') {
    router.push({ name: 'admin-static', params: { id: p.id } });
  } else {
    router.push({ name: 'admin-gis', params: { id: p.id } });
  }
}

async function refresh() {
  loading.value = true;
  listError.value = null;
  try {
    projects.value = await fetchProjects();
  } catch (e) {
    listError.value = e instanceof Error ? e.message : t('dashboard.loadError');
  } finally {
    loading.value = false;
  }
}

async function onCreate() {
  formError.value = null;
  creating.value = true;
  try {
    await createProject(name.value.trim(), type.value);
    name.value = '';
    await refresh();
  } catch (e) {
    formError.value = e instanceof Error ? e.message : t('dashboard.loadError');
  } finally {
    creating.value = false;
  }
}

function openDeleteModal(p: Project) {
  deleteModal.value = p;
}

async function confirmDeleteProject() {
  const p = deleteModal.value;
  if (!p) return;
  deleteModal.value = null;
  actionMsg.value = null;
  try {
    await deleteProject(p.id);
    await refresh();
    actionMsg.value = t('admin.deletedProject').replace(/\{name\}/g, p.name);
  } catch (e) {
    actionMsg.value = e instanceof Error ? e.message : t('dashboard.loadError');
  }
}

onMounted(() => {
  loadServer();
  refresh();
});
</script>

<style scoped>
.tabs {
  display: flex;
  gap: 0;
  margin: 16px 0 0;
  border-bottom: 2px solid #e2e8f0;
}
.tab {
  font: inherit;
  font-weight: 700;
  padding: 10px 18px;
  border: none;
  background: transparent;
  color: #64748b;
  cursor: pointer;
  border-bottom: 2px solid transparent;
  margin-bottom: -2px;
}
.tab:hover {
  color: #0f172a;
}
.tab.active {
  color: #0284c7;
  border-bottom-color: #0284c7;
}
.tab-panel {
  padding-top: 16px;
}
.section-title {
  margin: 0 0 12px;
  font-size: 16px;
  font-weight: 700;
  color: #334155;
}
.server-details {
  margin-bottom: 20px;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background: #fafafa;
  padding: 0;
}
.paths {
  margin: 12px 0;
  font-size: 13px;
}
.paths dt {
  color: #64748b;
  font-weight: 600;
  margin-top: 8px;
}
.paths dd {
  margin: 4px 0 0;
  word-break: break-all;
  font-family: ui-monospace, monospace;
}
.inline-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: flex-end;
  margin-top: 12px;
}
.inline-meta label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
  color: #475569;
}
.inline-meta input {
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid #cbd5e1;
  min-width: 280px;
}
.btn-save-meta {
  font: inherit;
  font-weight: 700;
  padding: 8px 16px;
  border-radius: 6px;
  border: 2px solid #0284c7;
  background: #0ea5e9;
  color: #fff;
  cursor: pointer;
}
.btn-save-meta:hover:not(:disabled) {
  background: #38bdf8;
}
.btn-save-meta:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.path-cell {
  font-size: 12px;
  word-break: break-all;
  font-family: ui-monospace, monospace;
  max-width: 320px;
}
code {
  font-size: 0.9em;
  background: #f1f5f9;
  padding: 2px 6px;
  border-radius: 4px;
}
.row-actions .btn-del {
  font: inherit;
  font-weight: 700;
  padding: 6px 12px;
  border-radius: 6px;
  border: 2px solid #dc2626;
  background: #fef2f2;
  color: #991b1b;
  cursor: pointer;
}
.row-actions .btn-del:hover {
  background: #fee2e2;
}
.row-actions button:not(.btn-del) {
  font: inherit;
  font-weight: 700;
  padding: 6px 12px;
  border-radius: 6px;
  border: 2px solid #0284c7;
  background: #0ea5e9;
  color: #fff;
  cursor: pointer;
}
.row-actions button:not(.btn-del):hover {
  background: #38bdf8;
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
  padding: 22px 24px;
  max-width: 460px;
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
  margin: 0 0 10px;
  color: #334155;
  line-height: 1.55;
}
.modal-text.warn {
  color: #b45309;
  background: #fffbeb;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid #fcd34d;
}
.modal-path {
  font-size: 11px;
  color: #64748b;
  word-break: break-all;
  font-family: ui-monospace, monospace;
  margin: 0 0 18px;
}
.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
.btn-cancel {
  font: inherit;
  font-weight: 700;
  padding: 8px 16px;
  border-radius: 8px;
  border: 2px solid #64748b;
  background: #f8fafc;
  color: #0f172a;
  cursor: pointer;
}
.btn-cancel:hover {
  background: #e2e8f0;
}
.btn-confirm-del {
  font: inherit;
  font-weight: 800;
  padding: 8px 16px;
  border-radius: 8px;
  border: 2px solid #991b1b;
  background: #dc2626;
  color: #fff;
  cursor: pointer;
}
.btn-confirm-del:hover {
  background: #ef4444;
}
.muted.sm {
  font-size: 13px;
  margin-bottom: 8px;
}
.error {
  color: #b91c1c;
}
</style>
