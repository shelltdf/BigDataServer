<template>
  <div class="geo-world">
    <svg
      class="geo-svg"
      viewBox="0 0 360 180"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="geo-ocean" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#0c1929" />
          <stop offset="100%" stop-color="#0f172a" />
        </linearGradient>
      </defs>
      <rect width="360" height="180" fill="url(#geo-ocean)" rx="4" />
      <!-- 简易经纬网格 -->
      <g stroke="#334155" stroke-width="0.15" opacity="0.35">
        <line v-for="x in gridX" :key="'gx' + x" :x1="x" y1="0" :x2="x" y2="180" />
        <line v-for="y in gridY" :key="'gy' + y" x1="0" :y1="y" x2="360" :y2="y" />
      </g>
      <g v-for="(d, i) in dots" :key="d.code + i">
        <circle
          :cx="d.cx"
          :cy="d.cy"
          :r="d.rHalo"
          :fill="d.heatFill"
          :opacity="d.haloOpacity"
          pointer-events="none"
        />
        <circle
          :cx="d.cx"
          :cy="d.cy"
          :r="d.r"
          :fill="d.fill"
          :opacity="d.opacity"
          stroke="#e2e8f0"
          stroke-width="0.2"
        >
          <title>{{ d.label }} · {{ d.count }}</title>
        </circle>
      </g>
    </svg>
    <p class="geo-world-hint muted sm">{{ hint }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { centroidForCountry } from '../data/geoCentroids';
import type { DashboardGeoRow } from '../api';

const props = defineProps<{
  rows: DashboardGeoRow[];
  max: number;
  hint?: string;
}>();

const gridX = [0, 60, 120, 180, 240, 300, 360];
const gridY = [0, 45, 90, 135, 180];

/** 等距圆柱：经度 -180..180 → x 0..360；纬度 90..-90 → y 0..180 */
function project(lon: number, lat: number): { cx: number; cy: number } {
  const cx = lon + 180;
  const cy = 90 - lat;
  return { cx, cy };
}

const dots = computed(() => {
  const m = props.max > 0 ? props.max : 1;
  return props.rows.map((row) => {
    const [lon, lat] = centroidForCountry(row.code);
    const { cx, cy } = project(lon, lat);
    const t = Math.min(1, row.count / m);
    const r = 2 + t * 14;
    const rHalo = r * (2.2 + t * 1.8);
    const opacity = 0.35 + t * 0.55;
    const haloOpacity = 0.12 + t * 0.38;
    const fill = `hsla(152, 65%, ${48 + t * 12}%, ${0.5 + t * 0.45})`;
    const heatFill = `hsla(28, 90%, ${52 - t * 8}%, 0.55)`;
    return {
      code: row.code,
      label: row.label,
      count: row.count,
      cx,
      cy,
      r,
      rHalo,
      opacity,
      haloOpacity,
      fill,
      heatFill,
    };
  });
});
</script>

<style scoped>
.geo-world {
  margin-top: 12px;
}
.geo-svg {
  width: 100%;
  max-height: 220px;
  display: block;
  border-radius: 8px;
  border: 1px solid #1e293b;
}
.geo-world-hint {
  margin: 8px 0 0;
  font-size: 12px;
}
</style>
