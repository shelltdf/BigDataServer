<template>
  <div class="panel">
    <p class="back">
      <router-link to="/admin">← {{ t('static.back') }}</router-link>
    </p>
    <h1>{{ t('static.title') }}</h1>
    <p v-if="loading" class="muted">{{ t('common.loading') }}</p>
    <p v-else-if="error" class="error">{{ error }}</p>
    <template v-else-if="project">
      <div class="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'files'"
          class="tab"
          :class="{ active: tab === 'files' }"
          @click="tab = 'files'"
        >
          {{ t('static.tabFiles') }}
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'settings'"
          class="tab"
          :class="{ active: tab === 'settings' }"
          @click="tab = 'settings'"
        >
          {{ t('static.tabSettings') }}
        </button>
      </div>

      <div v-show="tab === 'settings'" class="tab-panel" role="tabpanel">
        <p class="muted">{{ t('static.public') }} <code>{{ publicBase }}</code></p>

        <dl class="paths">
          <div>
            <dt>{{ t('static.storage') }}</dt>
            <dd>{{ project.storagePath }}</dd>
          </div>
          <div>
            <dt>{{ t('static.config') }}</dt>
            <dd>{{ project.configPath }}</dd>
          </div>
        </dl>

        <h2>{{ t('static.settings') }}</h2>
        <form class="form" @submit.prevent="onSave">
          <label>
            {{ t('static.defaultDoc') }}
            <input v-model="defaultDocument" type="text" placeholder="index.html" />
          </label>
          <button type="submit" :disabled="saving">{{ t('static.save') }}</button>
        </form>
        <p v-if="saveMsg" class="muted">{{ saveMsg }}</p>
      </div>

      <div v-show="tab === 'files'" class="tab-panel" role="tabpanel">
        <p class="muted sm">{{ t('static.filesHint') }}</p>
        <FileExplorer :project-id="project.id" :storage-path="project.storagePath" />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import FileExplorer from '../components/FileExplorer.vue';
import { fetchProject, patchProject, type Project } from '../api';
import { useI18n } from '../i18n';

const { t } = useI18n();

const tab = ref<'files' | 'settings'>('files');

const route = useRoute();
const id = computed(() => String(route.params.id || ''));

const loading = ref(true);
const error = ref<string | null>(null);
const project = ref<Project | null>(null);
const defaultDocument = ref('index.html');
const saving = ref(false);
const saveMsg = ref<string | null>(null);

const publicBase = computed(() => {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/static/${id.value}/`;
});

watch(project, (p) => {
  if (p?.settings?.static?.defaultDocument) {
    defaultDocument.value = p.settings.static.defaultDocument;
  }
});

async function load() {
  loading.value = true;
  error.value = null;
  saveMsg.value = null;
  try {
    const p = await fetchProject(id.value);
    if (p.type !== 'static') {
      error.value = t('static.notStatic');
      project.value = null;
      return;
    }
    project.value = p;
    defaultDocument.value = p.settings?.static?.defaultDocument ?? 'index.html';
  } catch (e) {
    error.value = e instanceof Error ? e.message : t('dashboard.loadError');
    project.value = null;
  } finally {
    loading.value = false;
  }
}

async function onSave() {
  if (!project.value) return;
  saveMsg.value = null;
  saving.value = true;
  try {
    const updated = await patchProject(project.value.id, {
      settings: { static: { defaultDocument: defaultDocument.value.trim() || 'index.html' } },
    });
    project.value = updated;
    saveMsg.value = t('static.saved');
  } catch (e) {
    saveMsg.value = e instanceof Error ? e.message : t('dashboard.loadError');
  } finally {
    saving.value = false;
  }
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
.paths {
  margin: 16px 0;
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
h2 {
  margin: 20px 0 10px;
  font-size: 16px;
}
code {
  font-size: 0.9em;
  background: #f1f5f9;
  padding: 2px 6px;
  border-radius: 4px;
}
.muted.sm {
  font-size: 13px;
  margin-bottom: 10px;
}
.error {
  color: #b91c1c;
}
</style>
