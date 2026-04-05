<template>
  <div
    class="poll-cooldown"
    role="img"
    :aria-label="pollCooldownTitle"
    :title="pollCooldownTitle"
  >
    <svg class="cd-svg" viewBox="0 0 36 36" aria-hidden="true">
      <circle class="cd-track" cx="18" cy="18" :r="CD_R" fill="none" />
      <circle
        v-if="!loading"
        class="cd-arc"
        cx="18"
        cy="18"
        :r="CD_R"
        fill="none"
        :stroke-dasharray="cdDashArray"
        transform="rotate(-90 18 18)"
      />
      <g v-else class="cd-loading-g">
        <circle
          class="cd-loading-arc"
          cx="18"
          cy="18"
          :r="CD_R"
          fill="none"
          stroke-dasharray="18 76"
          transform="rotate(-90 18 18)"
        />
      </g>
    </svg>
    <span
      :key="nextRefreshAt"
      class="cd-icon-wrap"
      :style="{ '--cd-spin-duration': loading ? '0.65s' : `${pollMs}ms` }"
    >
      <span class="cd-icon" aria-hidden="true">⟳</span>
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useI18n } from '../i18n';

const props = defineProps<{
  nextRefreshAt: number;
  pollMs: number;
  loading: boolean;
}>();

const { t } = useI18n();

const CD_R = 15;
const CD_CIRC = 2 * Math.PI * CD_R;

/** 仅在本组件内更新，避免整页仪表盘随冷却环高频重绘 */
const nowTick = ref(Date.now());

let tickTimer: ReturnType<typeof setInterval> | undefined;

/** 250ms 足够顺滑且比 50ms 少 80% 的 Vue 调度次数 */
const TICK_MS = 250;

function startTick(): void {
  if (tickTimer !== undefined) return;
  tickTimer = window.setInterval(() => {
    nowTick.value = Date.now();
  }, TICK_MS);
}

function stopTick(): void {
  if (tickTimer !== undefined) {
    window.clearInterval(tickTimer);
    tickTimer = undefined;
  }
}

function onVisibility(): void {
  if (typeof document === 'undefined') return;
  if (document.visibilityState === 'hidden') {
    stopTick();
  } else {
    nowTick.value = Date.now();
    startTick();
  }
}

onMounted(() => {
  startTick();
  document.addEventListener('visibilitychange', onVisibility);
});

onUnmounted(() => {
  stopTick();
  document.removeEventListener('visibilitychange', onVisibility);
});

const cooldownRemain = computed(() => {
  const raw = (props.nextRefreshAt - nowTick.value) / props.pollMs;
  return Math.max(0, Math.min(1, raw));
});

const cdDashArray = computed(() => {
  const rem = cooldownRemain.value;
  return `${CD_CIRC * rem} ${CD_CIRC}`;
});

const pollCooldownTitle = computed(() => {
  const hint = t('dashboard.nextRefreshHint');
  if (props.loading) return `${t('dashboard.loading')} — ${hint}`;
  if (!props.nextRefreshAt) return hint;
  const s = Math.max(0, Math.ceil((props.nextRefreshAt - nowTick.value) / 1000));
  return `${t('dashboard.nextRefresh').replace('{n}', String(s))} — ${hint}`;
});
</script>

<style scoped>
.poll-cooldown {
  position: relative;
  width: 40px;
  height: 40px;
  flex-shrink: 0;
}
.cd-svg {
  width: 40px;
  height: 40px;
  display: block;
}
.cd-track {
  stroke: #e2e8f0;
  stroke-width: 3;
}
.cd-arc {
  stroke: #0ea5e9;
  stroke-width: 3;
  stroke-linecap: round;
}
.cd-loading-g {
  transform-origin: 18px 18px;
  transform-box: fill-box;
  animation: cd-loading-spin 0.9s linear infinite;
}
.cd-loading-arc {
  stroke: #38bdf8;
  stroke-width: 3;
  stroke-linecap: round;
}
.cd-icon-wrap {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 18px;
  height: 18px;
  margin-left: -9px;
  margin-top: -9px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.cd-icon {
  display: block;
  font-size: 15px;
  line-height: 1;
  color: #0369a1;
  animation: cd-icon-spin var(--cd-spin-duration, 8s) linear infinite;
}
@keyframes cd-icon-spin {
  to {
    transform: rotate(360deg);
  }
}
@keyframes cd-loading-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
