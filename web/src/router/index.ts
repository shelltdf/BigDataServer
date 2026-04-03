import { createRouter, createWebHistory } from 'vue-router';
import DashboardView from '../views/DashboardView.vue';
import AdminView from '../views/AdminView.vue';
import StaticManageView from '../views/StaticManageView.vue';
import GisManageView from '../views/GisManageView.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'dashboard', component: DashboardView },
    { path: '/admin', name: 'admin', component: AdminView },
    { path: '/admin/static/:id', name: 'admin-static', component: StaticManageView },
    { path: '/admin/gis/:id', name: 'admin-gis', component: GisManageView },
  ],
});
