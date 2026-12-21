<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { actions, controls, hud } from '@/app/hud';
import { STAGES } from '@/core/config';
import type { Weather } from '@/render/weather';

/**
 * Bottom buttons: time of day, weather, ivy (for checking visuals for now) and "attention":
 * hints that used to be a card (floor can be added, house is overgrown, what next).
 * Tap opens an upward dropdown; tapping outside closes it.
 */
const TIMES: { label: string; phase: number | null }[] = [
  { label: 'Auto', phase: null },
  { label: '07:00', phase: 7 / 24 },
  { label: '12:00', phase: 0.5 },
  { label: '18:00', phase: 18 / 24 },
  { label: '00:00', phase: 0 },
];
const WEATHERS: { label: string; icon: string; id: Weather }[] = [
  { label: 'Clear', icon: '☀', id: 'clear' },
  { label: 'Cloudy', icon: '☁', id: 'cloudy' },
  { label: 'Fog', icon: '🌫', id: 'fog' },
  { label: 'Rain', icon: '🌧', id: 'rain' },
  { label: 'Storm', icon: '⛈', id: 'storm' },
];
const STAGE_LABELS: Record<(typeof STAGES)[number]['id'], string> = {
  bare: 'walls',
  windows: 'windows',
  balcony: 'balcony',
  planters: 'planters',
};

type Menu = 'time' | 'weather' | 'ivy' | 'notice';
const open = ref<Menu | null>(null);
const toggle = (what: Menu) => (open.value = open.value === what ? null : what);
const weatherIcon = computed(() => WEATHERS.find(w => w.id === controls.weather)?.icon ?? '☀');

/** Hints: important (⚠) ones say what can be done or what blocks; otherwise how the top floor grows. */
const notices = computed(() => {
  const list: { text: string; important: boolean }[] = [];
  if (hud.canRoof) list.push({ text: 'You can add a roof — tap the outline above the house', important: true });
  else if (hud.canAdd) list.push({ text: 'You can add a floor — tap the outline above the roof', important: true });
  if (hud.condition < 0.85) {
    list.push({
      text: `Ivy is taking over — pull it off with your finger (growth ×${hud.condition.toFixed(1)})`,
      important: true,
    });
  }
  const done = hud.floors >= hud.maxFloors && hud.topGrowth >= 1;
  if (!done && !hud.canAdd && !hud.canRoof) {
    const next = STAGES[hud.topStage + 1];
    list.push({ text: `The floor is settling in — next: ${next ? STAGE_LABELS[next.id] : 'done'}`, important: false });
  }
  return list;
});
const important = computed(() => notices.value.some(n => n.important));

// Tap outside the menu closes it.
const root = ref<HTMLElement | null>(null);
const outside = (e: PointerEvent) => {
  if (open.value && root.value && !root.value.contains(e.target as Node)) open.value = null;
};
onMounted(() => document.addEventListener('pointerdown', outside, true));
onBeforeUnmount(() => document.removeEventListener('pointerdown', outside, true));
</script>

<template>
  <div ref="root" class="tools interactive">
    <div class="tool">
      <button class="round" aria-label="Time of day" @click="toggle('time')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      </button>
      <div v-if="open === 'time'" class="menu card">
        <button
          v-for="t in TIMES" :key="t.label" :class="{ on: t.phase === null && !controls.timeShifted }"
          @click="controls.timeJump = t.phase ?? 'auto'; open = null"
        >{{ t.label }}</button>
      </div>
    </div>
    <div class="tool">
      <button class="round icon" aria-label="Weather" @click="toggle('weather')">{{ weatherIcon }}</button>
      <div v-if="open === 'weather'" class="menu card">
        <button
          v-for="w in WEATHERS" :key="w.id" :class="{ on: controls.weather === w.id }"
          @click="controls.weather = w.id; open = null"
        >{{ w.icon }} {{ w.label }}</button>
      </div>
    </div>
    <div class="tool">
      <button class="round icon" aria-label="Ivy" @click="toggle('ivy')">🌿</button>
      <div v-if="open === 'ivy'" class="menu card">
        <button @click="actions.devSkip(72); open = null">🌿 Overgrow</button>
        <button @click="actions.devClearIvy(); open = null">✂ Trim</button>
      </div>
    </div>
    <div v-if="notices.length" class="tool centered">
      <button class="round" :class="{ alert: important }" aria-label="Notices" @click="toggle('notice')">
        <svg v-if="important" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 3.5 21.5 20h-19z" />
          <path d="M12 10v4.5M12 17.4v.1" />
        </svg>
        <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5.5M12 7.6v.1" />
        </svg>
      </button>
      <div v-if="open === 'notice'" class="menu card wide">
        <p v-for="(n, i) in notices" :key="i" :class="{ strong: n.important }">{{ n.text }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tools {
  display: flex;
  gap: 8px;
}

.tool {
  position: relative;
}

/* Wide hint card: centered across the bottom bar, not hanging off the button (it would run off-screen). */
.tool.centered {
  position: static;
}

.icon {
  font-size: 20px;
}

.alert {
  color: #c8643b;
  animation: nudge 1.8s ease-in-out infinite;
}

@keyframes nudge {
  50% {
    transform: translateY(-2px);
  }
}

.menu {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 0;
  display: flex;
  flex-direction: column;
  padding: 6px;
  min-width: 128px;
  border-radius: 16px;
  animation: up 0.15s ease-out;
}

.menu.wide {
  left: 50%;
  translate: -50% 0;
  width: min(320px, 100%);
  padding: 8px 12px;
}

.menu p {
  margin: 4px 0;
  font-size: 14px;
  color: var(--muted);
}

.menu p.strong {
  color: var(--text);
  font-weight: 600;
}

.menu button {
  text-align: left;
  padding: 8px 10px;
  border-radius: 10px;
  font-size: 14px;
  white-space: nowrap;
}

.menu button.on {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 650;
}

@keyframes up {
  from {
    transform: translateY(6px);
    opacity: 0;
  }
}
</style>
