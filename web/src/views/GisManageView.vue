<template>
  <div class="panel gis-panel">
    <p class="back">
      <router-link to="/admin">← 返回项目列表</router-link>
    </p>
    <h1>GIS 服务 — 管理</h1>
    <p v-if="loading" class="muted">加载中…</p>
    <p v-else-if="error" class="error">{{ error }}</p>
    <template v-else-if="project">
      <p class="muted intro">
        GIS 数据编辑器：左侧管理图层，中间为 <strong>4:3</strong> 视口（2D/3D 可切换），右侧编辑选中图层属性；保存后写入
        <code>project.json</code>。
      </p>

      <dl class="paths">
        <div>
          <dt>项目存储（绝对路径）</dt>
          <dd>{{ project.storagePath }}</dd>
        </div>
        <div>
          <dt>项目配置文件</dt>
          <dd>{{ project.configPath }}</dd>
        </div>
      </dl>

      <GisEditorWorkspace :project="project" @saved="onSaved" />
    </template>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import GisEditorWorkspace from '../components/GisEditorWorkspace.vue';
import { fetchProject, type Project } from '../api';

const route = useRoute();
const id = String(route.params.id || '');

const loading = ref(true);
const error = ref<string | null>(null);
const project = ref<Project | null>(null);

async function load() {
  loading.value = true;
  error.value = null;
  try {
    const p = await fetchProject(id);
    if (p.type !== 'gis') {
      error.value = '该项目不是 GIS 类型';
      project.value = null;
      return;
    }
    project.value = p;
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载失败';
    project.value = null;
  } finally {
    loading.value = false;
  }
}

function onSaved(p: Project) {
  project.value = p;
}

onMounted(load);
</script>

<style scoped>
.back {
  margin: 0 0 12px;
}
.back a {
  color: #0ea5e9;
}
.intro {
  max-width: 900px;
  line-height: 1.5;
}
.intro code {
  font-size: 0.9em;
  background: #f1f5f9;
  padding: 2px 6px;
  border-radius: 4px;
}
.paths {
  margin: 12px 0 0;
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
.gis-panel {
  max-width: none;
}
</style>
