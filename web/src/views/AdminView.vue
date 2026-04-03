<template>
  <div class="panel">
    <h1>项目管理</h1>
    <p class="muted">以「项目」为单元；不同类型有独立管理页。项目配置保存在各自目录下的 <code>project.json</code>，便于复制迁移。</p>

    <p v-if="serverLoading" class="muted">加载服务器信息…</p>
    <p v-else-if="serverError" class="error">{{ serverError }}</p>
    <details v-else-if="serverInfo" class="server-details">
      <summary class="server-summary">服务器配置</summary>
      <div class="server-body">
        <p class="muted sm">全局设置保存在下列路径（相对仓库根目录）；数据目录包含注册表与各项目目录。</p>
        <dl class="paths">
          <div>
            <dt>数据目录</dt>
            <dd>{{ relOr(serverInfo.dataDirectoryRelative, serverInfo.dataDirectory) }}</dd>
          </div>
          <div>
            <dt>服务器配置文件</dt>
            <dd>{{ relOr(serverInfo.serverConfigPathRelative, serverInfo.serverConfigPath) }}</dd>
          </div>
          <div>
            <dt>项目注册表</dt>
            <dd>{{ relOr(serverInfo.registryPathRelative, serverInfo.registryPath) }}</dd>
          </div>
        </dl>
        <form class="inline-meta" @submit.prevent="onSaveServerMeta">
          <label>
            说明（写入 server.json）
            <input v-model="serverDescription" type="text" placeholder="可选备注" />
          </label>
          <button type="submit" class="btn-save-meta" :disabled="savingServer">保存</button>
        </form>
        <p v-if="serverMetaMsg" class="muted">{{ serverMetaMsg }}</p>
      </div>
    </details>

    <form class="form" @submit.prevent="onCreate">
      <label>
        名称
        <input v-model="name" type="text" placeholder="例如 my-dataset" required />
      </label>
      <label>
        类型
        <select v-model="type">
          <option value="static">静态服务</option>
          <option value="gis">GIS 服务</option>
        </select>
      </label>
      <button type="submit" :disabled="creating">创建项目</button>
    </form>
    <p v-if="formError" class="error">{{ formError }}</p>

    <p v-if="loading" class="muted">加载中…</p>
    <p v-else-if="listError" class="error">{{ listError }}</p>
    <table v-else>
      <thead>
        <tr>
          <th>名称</th>
          <th>类型</th>
          <th>存储路径</th>
          <th>配置文件</th>
          <th>操作</th>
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
              <button type="button" @click="goManage(p)">管理</button>
              <button type="button" class="btn-del" @click="openDeleteModal(p)">删除</button>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
    <p v-if="!loading && projects.length === 0" class="muted">暂无项目，请先创建。</p>
    <p v-if="actionMsg" class="muted">{{ actionMsg }}</p>

    <div
      v-if="deleteModal"
      class="modal-mask"
      role="dialog"
      aria-modal="true"
      aria-labelledby="del-title"
      @click.self="deleteModal = null"
    >
      <div class="modal-box">
        <h3 id="del-title" class="modal-title">确认删除项目</h3>
        <p class="modal-text">
          即将永久删除项目 <strong>「{{ deleteModal.name }}」</strong>（类型：{{
            typeLabel(deleteModal.type)
          }}）。
        </p>
        <p class="modal-text warn">此操作会删除该项目的本地目录及其中所有文件，且<strong>不可恢复</strong>。</p>
        <p class="modal-path">{{ deleteModal.storagePathRelative ?? deleteModal.storagePath }}</p>
        <div class="modal-actions">
          <button type="button" class="btn-cancel" @click="deleteModal = null">取消</button>
          <button type="button" class="btn-confirm-del" @click="confirmDeleteProject">确认删除</button>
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

function typeLabel(t: ProjectType): string {
  return t === 'static' ? '静态服务' : 'GIS 服务';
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
    serverError.value = e instanceof Error ? e.message : '加载失败';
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
    serverMetaMsg.value = '已保存服务器配置。';
  } catch (e) {
    serverMetaMsg.value = e instanceof Error ? e.message : '保存失败';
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
    listError.value = e instanceof Error ? e.message : '加载失败';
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
    formError.value = e instanceof Error ? e.message : '创建失败';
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
    actionMsg.value = `已删除项目「${p.name}」。`;
  } catch (e) {
    actionMsg.value = e instanceof Error ? e.message : '删除失败';
  }
}

onMounted(() => {
  loadServer();
  refresh();
});
</script>

<style scoped>
.server-details {
  margin-bottom: 20px;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  background: #fafafa;
  padding: 0;
}
.server-summary {
  cursor: pointer;
  font-size: 15px;
  font-weight: 800;
  color: #0f172a;
  padding: 12px 14px;
  list-style: none;
  user-select: none;
}
.server-summary::-webkit-details-marker {
  display: none;
}
.server-summary::before {
  content: '▸ ';
  color: #64748b;
  font-weight: 700;
}
.server-details[open] .server-summary::before {
  content: '▾ ';
}
.server-body {
  padding: 0 14px 14px;
  border-top: 1px solid #e2e8f0;
  background: #fff;
}
.server-body .muted.sm {
  margin: 10px 0 8px;
  font-size: 13px;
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
</style>
