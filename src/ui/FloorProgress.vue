<script setup lang="ts">
import { computed } from 'vue';
import { hud } from '@/app/hud';
import { STAGES } from '@/core/config';

/**
 * Top floor growth under the bottom buttons: a white rounded plate with four equal rounded sections inside,
 * one per stage, each filling over its own stage. No text. Hidden once the house is finished.
 */
const sections = STAGES.map((s, i) => ({ from: s.from, to: STAGES[i + 1]?.from ?? 1 }));
const finished = computed(() => hud.floors >= hud.maxFloors && hud.topGrowth >= 1 && !hud.canRoof);
const fill = (s: { from: number; to: number }) => Math.max(0, Math.min(1, (hud.topGrowth - s.from) / (s.to - s.from)));
</script>

<template>
  <div v-if="!finished" class="floor-progress" role="progressbar" aria-label="Floor growth" :aria-valuenow="Math.round(hud.topGrowth * 100)">
    <div v-for="s in sections" :key="s.from" class="section">
      <div class="fill" :style="{ width: `${Math.round(fill(s) * 1000) / 10}%` }" />
    </div>
  </div>
</template>

<style scoped>
.floor-progress {
  display: flex;
  gap: 4px;
  margin-top: 10px;
  padding: 4px;
  border-radius: 8px;
  background: var(--card);
  box-shadow: var(--shadow);
}

.section {
  flex: 1 1 0;
  min-width: 0;
  height: 6px;
  border-radius: 3px;
  background: var(--card-2);
  overflow: hidden;
}

.fill {
  height: 100%;
  background: var(--accent);
  transition: width 0.4s ease-out;
}
</style>
