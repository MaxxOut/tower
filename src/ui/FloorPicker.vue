<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { actions, controls, hud } from '@/app/hud';
import { type FloorKind, type Glazing, ROOF_KINDS, type RoofKind, WALL_COLORS } from '@/core/config';

/** New floor picker: style (balcony / terrace / windows), glazing for balconies and pastel color. */
const KINDS: { id: FloorKind; label: string }[] = [
  { id: 'floor.balcony', label: 'Balconies' },
  { id: 'floor.terrace', label: 'Terrace' },
  { id: 'floor.window', label: 'Windows' },
];

const GLAZING: { id: Glazing; label: string }[] = [
  { id: 'glass', label: 'Full glass' },
  { id: 'door', label: 'Door + window' },
];

const kind = ref<FloorKind>('floor.balcony');
const glazing = ref<Glazing>('glass');
const color = ref<string>(WALL_COLORS[0]);
const roof = ref<RoofKind>('roof.pitched');

// The selected roof shows on the house at once; closing the picker removes the preview.
watch(
  [roof, () => hud.canRoof],
  ([r, can]) => {
    controls.roofPreview = can ? r : null;
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  controls.roofPreview = null;
});
</script>

<template>
  <div v-if="hud.canRoof" class="card picker interactive">
    <div class="head">
      <div class="title">Roof</div>
      <button class="ghost" @click="controls.picking = false">Cancel</button>
    </div>
    <div class="seg roofs">
      <button v-for="r in ROOF_KINDS" :key="r.id" :class="{ active: roof === r.id }" @click="roof = r.id">
        {{ r.label }}
      </button>
    </div>
    <button class="place" @click="actions.addRoof(roof)">Build the roof</button>
  </div>
  <div v-else class="card picker interactive">
    <div class="head">
      <div class="title">New floor</div>
      <button class="ghost" @click="controls.picking = false">Cancel</button>
    </div>
    <div class="seg">
      <button v-for="k in KINDS" :key="k.id" :class="{ active: kind === k.id }" @click="kind = k.id">
        {{ k.label }}
      </button>
    </div>
    <div v-if="kind === 'floor.balcony'" class="seg glazing">
      <button v-for="g in GLAZING" :key="g.id" :class="{ active: glazing === g.id }" @click="glazing = g.id">
        {{ g.label }}
      </button>
    </div>
    <div class="swatches">
      <button
        v-for="c in WALL_COLORS" :key="c" class="swatch" :class="{ active: color === c }"
        :style="{ background: c }" :aria-label="c" @click="color = c"
      />
    </div>
    <button class="place" @click="actions.addFloor({ kind, color, glazing })">Build the floor</button>
  </div>
</template>

<style scoped>
.picker {
  padding: 14px 16px 16px;
  margin-bottom: 10px;
  animation: up 0.2s ease-out;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.title {
  font-weight: 650;
}

.ghost {
  color: var(--muted);
  padding: 4px 8px;
}

.seg {
  display: flex;
  background: var(--card-2);
  border-radius: 14px;
  padding: 3px;
}

.seg button {
  flex: 1;
  padding: 8px 4px;
  border-radius: 11px;
  font-size: 14px;
  color: var(--muted);
}

.seg button.active {
  background: var(--card);
  color: var(--accent);
  font-weight: 650;
  box-shadow: 0 1px 4px rgb(0 0 0 / 0.1);
}

.glazing {
  margin-top: 8px;
}

.roofs {
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.roofs button {
  flex: 1 1 45%;
}

.swatches {
  display: flex;
  justify-content: space-between;
  margin: 14px 2px;
}

.swatch {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.08);
  transition: transform 0.15s;
}

.swatch.active {
  transform: scale(1.15);
  box-shadow: 0 0 0 3px var(--card), 0 0 0 5px var(--accent);
}

.place {
  width: 100%;
  padding: 12px;
  border-radius: 14px;
  background: var(--accent);
  color: #fff;
  font-weight: 650;
}

@keyframes up {
  from {
    transform: translateY(12px);
    opacity: 0;
  }
}
</style>
