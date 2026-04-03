<template>
  <div class="panel gis-panel">
    <p class="back">
      <router-link to="/admin">← {{ t('gis.back') }}</router-link>
    </p>
    <h1>{{ t('gis.title') }}</h1>
    <p v-if="loading" class="muted">{{ t('common.loading') }}</p>
    <p v-else-if="error" class="error">{{ error }}</p>
    <template v-else-if="project">
      <div class="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'layers'"
          class="tab"
          :class="{ active: tab === 'layers' }"
          @click="tab = 'layers'"
        >
          {{ t('gis.tabLayers') }}
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'settings'"
          class="tab"
          :class="{ active: tab === 'settings' }"
          @click="tab = 'settings'"
        >
          {{ t('gis.tabSettings') }}
        </button>
      </div>

      <div v-show="tab === 'settings'" class="tab-panel" role="tabpanel">
        <p class="muted sm">{{ t('gis.settingsPathHint') }}</p>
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

        <h2 class="settings-h2">{{ t('gis.projectNotesSection') }}</h2>
        <form class="form notes-form" @submit.prevent="onSaveNotes">
          <label class="notes-label">
            {{ t('gis.projectNotesLabel') }}
            <textarea
              v-model="notes"
              rows="3"
              class="notes-ta"
              :placeholder="t('gis.projectNotesPlaceholder')"
            />
          </label>
          <button type="submit" :disabled="savingNotes">{{ t('gis.saveNotes') }}</button>
        </form>
        <p v-if="notesSaveMsg" class="muted notes-msg">{{ notesSaveMsg }}</p>
      </div>

      <div v-show="tab === 'layers'" class="tab-panel" role="tabpanel">
        <p class="muted intro">{{ t('gis.intro') }}</p>
        <GisEditorWorkspace :project="project" @saved="onSaved" />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import GisEditorWorkspace from '../components/GisEditorWorkspace.vue';
import { fetchProject, patchProject, type Project } from '../api';
import { useI18n } from '../i18n';

const { t } = useI18n();

const tab = ref<'layers' | 'settings'>('layers');

const route = useRoute();
const id = String(route.params.id || '');

const loading = ref(true);
const error = ref<string | null>(null);
const project = ref<Project | null>(null);
const notes = ref('');
const savingNotes = ref(false);
const notesSaveMsg = ref<string | null>(null);

async function load() {
  loading.value = true;
  error.value = null;
  try {
    const p = await fetchProject(id);
    if (p.type !== 'gis') {
      error.value = t('gis.notGis');
      project.value = null;
      return;
    }
    project.value = p;
    notes.value = p.settings?.gis?.notes ?? '';
  } catch (e) {
    error.value = e instanceof Error ? e.message : t('dashboard.loadError');
    project.value = null;
  } finally {
    loading.value = false;
  }
}

function onSaved(p: Project) {
  project.value = p;
}

async function onSaveNotes() {
  if (!project.value) return;
  notesSaveMsg.value = null;
  savingNotes.value = true;
  try {
    const updated = await patchProject(project.value.id, {
      settings: { gis: { notes: notes.value } },
    });
    project.value = updated;
    notes.value = updated.settings?.gis?.notes ?? '';
    notesSaveMsg.value = t('static.saved');
  } catch (e) {
    notesSaveMsg.value = e instanceof Error ? e.message : t('dashboard.loadError');
  } finally {
    savingNotes.value = false;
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
.intro {
  max-width: 900px;
  line-height: 1.5;
  margin-bottom: 12px;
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
.settings-h2 {
  margin: 20px 0 10px;
  font-size: 16px;
}
.notes-label {
  flex: 1 1 100%;
  min-width: min(100%, 520px);
}
.notes-ta {
  width: 100%;
  min-height: 72px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid #cbd5e1;
  font: inherit;
  resize: vertical;
}
.notes-msg {
  margin-top: 4px;
}
.muted.sm {
  font-size: 13px;
  margin-bottom: 10px;
}
.error {
  color: #b91c1c;
}
</style>
