<template>
  <div class="app">
    <header class="top">
      <router-link class="brand" to="/">{{ t('app.brand') }}</router-link>
      <nav class="nav">
        <div class="lang-wrap">
          <button type="button" class="btn lang-btn" aria-haspopup="listbox" @click.stop="langOpen = !langOpen">
            {{ t('app.language') }}
          </button>
          <ul v-if="langOpen" class="lang-menu" role="listbox" @click.stop>
            <li>
              <button type="button" role="option" :aria-selected="locale === 'en'" @click="pickLang('en')">
                {{ t('app.lang.en') }}
              </button>
            </li>
            <li>
              <button type="button" role="option" :aria-selected="locale === 'zh'" @click="pickLang('zh')">
                {{ t('app.lang.zh') }}
              </button>
            </li>
          </ul>
        </div>
        <router-link v-if="!route.path.startsWith('/admin')" class="btn" to="/admin">{{ t('app.admin') }}</router-link>
        <router-link v-else class="btn ghost" to="/">{{ t('app.dashboard') }}</router-link>
      </nav>
    </header>
    <main class="main" :class="{ 'main-wide': wideAdmin }">
      <router-view />
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n, type Locale } from './i18n';

const route = useRoute();
const wideAdmin = computed(() => /\/admin\/(static|gis)\//.test(route.path));
const { t, locale, setLocale } = useI18n();
const langOpen = ref(false);

function pickLang(l: Locale) {
  setLocale(l);
  langOpen.value = false;
}

function onDocClick() {
  langOpen.value = false;
}

onMounted(() => {
  document.addEventListener('click', onDocClick);
});
onUnmounted(() => {
  document.removeEventListener('click', onDocClick);
});
</script>

<style>
:root {
  font-family: 'Segoe UI', system-ui, sans-serif;
  color: #0f172a;
  background: #f1f5f9;
}
* {
  box-sizing: border-box;
}
body {
  margin: 0;
}
a {
  color: inherit;
  text-decoration: none;
}
.app {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}
.top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 20px;
  background: #0f172a;
  color: #f8fafc;
}
.brand {
  font-weight: 700;
  letter-spacing: 0.02em;
}
.nav {
  display: flex;
  align-items: center;
  gap: 8px;
}
.lang-wrap {
  position: relative;
}
.lang-btn {
  background: transparent;
  border: 1px solid #475569;
  color: #e2e8f0;
}
.lang-btn:hover {
  background: #1e293b;
}
.lang-menu {
  position: absolute;
  right: 0;
  top: calc(100% + 6px);
  margin: 0;
  padding: 6px;
  list-style: none;
  background: #1e293b;
  border: 1px solid #334155;
  border-radius: 8px;
  min-width: 140px;
  z-index: 2000;
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.35);
}
.lang-menu li button {
  width: 100%;
  text-align: left;
  padding: 8px 12px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: #e2e8f0;
  font-weight: 500;
  cursor: pointer;
}
.lang-menu li button:hover {
  background: #334155;
}
.lang-menu li button[aria-selected='true'] {
  background: #0ea5e9;
  color: #0f172a;
}
.btn {
  padding: 8px 14px;
  border-radius: 8px;
  background: #38bdf8;
  color: #0f172a;
  font-weight: 600;
  font-size: 14px;
}
.btn.ghost {
  background: transparent;
  border: 1px solid #475569;
  color: #e2e8f0;
}
.main {
  flex: 1;
  padding: 24px;
  max-width: 1100px;
  width: 100%;
  margin: 0 auto;
}
.main-wide {
  max-width: min(1680px, 100%);
}
.panel {
  background: #fff;
  border-radius: 12px;
  padding: 20px;
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.08);
}
h1 {
  margin: 0 0 16px;
  font-size: 22px;
}
.muted {
  color: #64748b;
  font-size: 14px;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 16px;
}
.stat {
  padding: 16px;
  border-radius: 10px;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
}
.stat .label {
  font-size: 13px;
  color: #64748b;
}
.stat .value {
  font-size: 24px;
  font-weight: 700;
  margin-top: 6px;
}
.error {
  color: #b91c1c;
  margin-top: 8px;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}
th,
td {
  text-align: left;
  padding: 10px 8px;
  border-bottom: 1px solid #e2e8f0;
}
th {
  color: #64748b;
  font-weight: 600;
}
.row-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
button,
select,
input[type='text'],
input[type='file'] {
  font: inherit;
}
button {
  cursor: pointer;
  border: none;
  border-radius: 8px;
  padding: 8px 12px;
  background: #0ea5e9;
  color: #fff;
}
button.danger {
  background: #dc2626;
}
button.ghost {
  background: #e2e8f0;
  color: #0f172a;
}
.form {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: flex-end;
  margin-bottom: 20px;
}
.form label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 13px;
  color: #475569;
}
.form input,
.form select {
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid #cbd5e1;
  min-width: 200px;
}
</style>
