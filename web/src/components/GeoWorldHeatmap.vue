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
        <filter id="geo-user-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.2" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <rect width="360" height="180" fill="url(#geo-ocean)" rx="4" />
      <g stroke="#334155" stroke-width="0.15" opacity="0.35">
        <line v-for="x in gridX" :key="'gx' + x" :x1="x" y1="0" :x2="x" y2="180" />
        <line v-for="y in gridY" :key="'gy' + y" x1="0" :y1="y" x2="360" :y2="y" />
      </g>
      <g class="geo-land">
        <path
          v-for="p in countryPaths"
          :key="p.code"
          :d="p.d"
          class="geo-country"
          :fill="fillFor(p.code)"
          :stroke="strokeFor(p.code)"
          :stroke-width="strokeWidthFor(p.code)"
          vector-effect="non-scaling-stroke"
        >
          <title>{{ titleFor(p.code) }}</title>
        </path>
      </g>
      <g v-if="userMarker" class="geo-user-marker" :filter="'url(#geo-user-glow)'">
        <circle :cx="userMarker.x" :cy="userMarker.y" r="9" class="geo-user-pulse" />
        <circle :cx="userMarker.x" :cy="userMarker.y" r="3.2" class="geo-user-dot" />
      </g>
    </svg>
    <p class="geo-world-hint muted sm">{{ hint }}</p>
    <p v-if="locHint" class="geo-loc-hint muted sm">{{ locHint }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, shallowRef, ref } from 'vue';
import { feature } from 'topojson-client';
import type { Topology } from 'topojson-specification';
import countriesTopo from 'world-atlas/countries-110m.json';
import { geoContains, geoEquirectangular, geoPath } from 'd3-geo';
import type { Feature, FeatureCollection } from 'geojson';
import type { DashboardGeoRow } from '../api';
import isoNumericToAlpha2 from '../data/isoNumericToAlpha2.json';
import { useI18n } from '../i18n';

/** world-atlas 110m 中少数几何无 numeric id，仅用于绘制与唯一 key（不参与 GeoIP 统计） */
const NAME_FALLBACK_ALPHA2: Record<string, string> = {
  'N. Cyprus': 'NCY',
  Somaliland: 'SML',
  Kosovo: 'KOS',
};

const props = defineProps<{
  rows: DashboardGeoRow[];
  max: number;
  hint?: string;
}>();

const { t } = useI18n();

const gridX = [0, 60, 120, 180, 240, 300, 360];
const gridY = [0, 45, 90, 135, 180];

function featureCode(f: Feature): string | undefined {
  const id = f.id != null ? String(f.id) : '';
  const name = (f.properties as { name?: string } | null)?.name;
  let code = id ? (isoNumericToAlpha2 as Record<string, string>)[id] : undefined;
  if (!code && name) code = NAME_FALLBACK_ALPHA2[name];
  if (!code || code.length < 2) return undefined;
  return code.toUpperCase();
}

function buildGeo(): {
  countryPaths: { code: string; d: string }[];
  project: (lon: number, lat: number) => [number, number] | undefined;
  findCountryAt: (lon: number, lat: number) => string | undefined;
} {
  const topo = countriesTopo as unknown as Topology;
  const fc = feature(topo, topo.objects.countries) as FeatureCollection;
  const projection = geoEquirectangular();
  const pathGen = geoPath(projection);
  projection.fitExtent(
    [
      [0.5, 0.5],
      [359.5, 179.5],
    ],
    fc
  );
  const out: { code: string; d: string }[] = [];
  for (const f of fc.features) {
    const code = featureCode(f);
    if (!code) continue;
    const d = pathGen(f as Feature);
    if (d) out.push({ code, d });
  }

  function project(lon: number, lat: number): [number, number] | undefined {
    const p = projection([lon, lat]);
    return p ? [p[0], p[1]] : undefined;
  }

  function findCountryAt(lon: number, lat: number): string | undefined {
    const pt: [number, number] = [lon, lat];
    for (const f of fc.features) {
      try {
        if (geoContains(f as Feature, pt)) {
          const c = featureCode(f);
          if (c) return c;
        }
      } catch {
        /* ignore malformed geometries */
      }
    }
    return undefined;
  }

  return { countryPaths: out, project, findCountryAt };
}

const geo = buildGeo();
const countryPaths = shallowRef(geo.countryPaths);

const userMarker = ref<{ x: number; y: number } | null>(null);
const userCountryIso = ref<string | null>(null);
const locStatus = ref<'idle' | 'ok' | 'denied' | 'error' | 'unsupported'>('idle');

const locHint = computed(() => {
  switch (locStatus.value) {
    case 'ok':
      return t('dashboard.geoLocYou');
    case 'denied':
      return t('dashboard.geoLocDenied');
    case 'error':
      return t('dashboard.geoLocFailed');
    case 'unsupported':
      return t('dashboard.geoLocUnsupported');
    default:
      return '';
  }
});

onMounted(() => {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    locStatus.value = 'unsupported';
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const lon = pos.coords.longitude;
      const lat = pos.coords.latitude;
      const p = geo.project(lon, lat);
      if (p) userMarker.value = { x: p[0], y: p[1] };
      userCountryIso.value = geo.findCountryAt(lon, lat) ?? null;
      locStatus.value = 'ok';
    },
    (err) => {
      locStatus.value = err && (err as GeolocationPositionError).code === 1 ? 'denied' : 'error';
    },
    { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 }
  );
});

const labelMap = computed(() => {
  const m = new Map<string, string>();
  for (const r of props.rows) m.set(r.code.toUpperCase(), r.label);
  return m;
});

const countMap = computed(() => {
  const m = new Map<string, number>();
  for (const r of props.rows) m.set(r.code.toUpperCase(), r.count);
  return m;
});

function fillFor(iso: string): string {
  const isoU = iso.toUpperCase();
  const u = userCountryIso.value?.toUpperCase();
  const c = countMap.value.get(isoU);
  const mx = props.max > 0 ? props.max : 1;
  if (c == null) {
    if (u === isoU) return 'rgba(251, 191, 36, 0.2)';
    return 'rgba(30, 41, 59, 0.42)';
  }
  const t = Math.min(1, c / mx);
  return `hsla(152, 58%, ${38 + t * 22}%, ${0.38 + t * 0.52})`;
}

function strokeFor(iso: string): string {
  const isoU = iso.toUpperCase();
  const u = userCountryIso.value?.toUpperCase();
  if (u === isoU) return 'hsla(38, 92%, 55%, 0.92)';
  const c = countMap.value.get(isoU);
  return c != null ? 'hsla(186, 35%, 58%, 0.65)' : 'rgba(51, 65, 85, 0.55)';
}

function strokeWidthFor(iso: string): number {
  const u = userCountryIso.value?.toUpperCase();
  return u === iso.toUpperCase() ? 0.55 : 0.25;
}

function titleFor(iso: string): string {
  const c = countMap.value.get(iso.toUpperCase());
  const lab = labelMap.value.get(iso.toUpperCase()) ?? iso;
  return c != null ? `${lab} · ${c}` : lab;
}
</script>

<style scoped>
.geo-world {
  margin-top: 12px;
  margin-left: -20px;
  margin-right: -20px;
  width: calc(100% + 40px);
}
.geo-svg {
  width: 100%;
  height: auto;
  aspect-ratio: 2 / 1;
  display: block;
  border-radius: 8px;
  border: 1px solid #1e293b;
  vertical-align: middle;
}
.geo-land {
  pointer-events: auto;
}
.geo-country {
  cursor: default;
}
.geo-world-hint {
  margin: 8px 20px 0;
  font-size: 12px;
}
.geo-loc-hint {
  margin: 6px 20px 0;
  font-size: 12px;
  line-height: 1.45;
}
.geo-user-marker {
  pointer-events: none;
}
.geo-user-pulse {
  fill: rgba(251, 191, 36, 0.22);
  stroke: none;
  animation: geo-user-pulse 2.2s ease-in-out infinite;
}
.geo-user-dot {
  fill: #fbbf24;
  stroke: #0f172a;
  stroke-width: 0.45;
}
@keyframes geo-user-pulse {
  0%,
  100% {
    opacity: 0.45;
  }
  50% {
    opacity: 0.12;
  }
}
</style>
