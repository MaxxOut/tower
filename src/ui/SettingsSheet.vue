<script setup lang="ts">
import { ref } from 'vue';
import { actions, hud } from '@/app/hud';
import { DEV_TOOLS } from '@/app/devtools';
import { batterySaver, OPTIONS, settings } from '@/app/settings';
import { houses } from '@/app/houses';
import { ROOF_KINDS } from '@/core/config';

const emit = defineEmits<{ close: [] }>();
const isDev = DEV_TOOLS;
const version = __APP_VERSION__;
const fileInput = ref<HTMLInputElement | null>(null);
const confirmReset = ref(false);
const error = ref('');

const fpsLabel = (v: number) => (v === 0 ? 'off' : String(v));
const dayLabel = (v: number) => (v >= 1440 ? '24 h' : v >= 60 ? `${v / 60} h` : `${v} min`);
const scaleLabel = (v: number) => `${Math.round(v * 100)}%`;

async function onImport(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  error.value = '';
  try {
    await actions.importSave(file);
    emit('close');
  } catch (err) {
    error.value = (err as Error).message;
  }
}

const confirmForget = ref<number | null>(null);
const roofLabel = (id: string | null) => ROOF_KINDS.find(r => r.id === id)?.label.toLowerCase() ?? null;
const dateLabel = (ms: number) =>
  new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

async function open(seed: number) {
  error.value = '';
  try {
    await actions.switchHouse(seed);
    emit('close');
  } catch (err) {
    error.value = (err as Error).message;
  }
}

function forgetHouse(seed: number) {
  if (confirmForget.value !== seed) {
    confirmForget.value = seed;
    return;
  }
  confirmForget.value = null;
  actions.forgetHouse(seed);
}

async function reset() {
  if (!confirmReset.value) {
    confirmReset.value = true;
    return;
  }
  await actions.resetGame();
  emit('close');
}
</script>

<template>
  <div class="backdrop interactive" @click.self="emit('close')">
    <section class="sheet interactive">
      <div class="handle" />
      <header>
        <h2>Settings</h2>
        <button class="close" aria-label="Close" @click="emit('close')">✕</button>
      </header>

      <h3>House</h3>
      <p class="house">
        Floors: {{ hud.floors }} of {{ hud.maxFloors }}<template v-if="hud.floors >= hud.maxFloors"> — the house is
          complete, more in future updates</template>
      </p>
      <template v-if="houses.list.length">
        <p class="house">Other houses on this device:</p>
        <div v-for="h in houses.list" :key="h.seed" class="row other">
          <span>
            {{ h.floors }} {{ h.floors === 1 ? 'floor' : 'floors' }}<template v-if="roofLabel(h.roof)">, {{ roofLabel(h.roof) }} roof</template>
            <small> · {{ dateLabel(h.savedAt) }}</small>
          </span>
          <span class="actions">
            <button class="chip" @click="open(h.seed)">Open</button>
            <button class="chip danger" @click="forgetHouse(h.seed)">{{ confirmForget === h.seed ? 'Delete?' : '✕' }}</button>
          </span>
        </div>
      </template>
      <h3>Graphics</h3>
      <div class="row">
        <span>FPS counter</span>
        <button class="toggle" :class="{ on: settings.showFps }" @click="settings.showFps = !settings.showFps" />
      </div>
      <div class="row col">
        <span>FPS limit</span>
        <div class="seg">
          <button
            v-for="v in OPTIONS.fpsLimit" :key="v" :class="{ active: settings.fpsLimit === v }"
            @click="settings.fpsLimit = v"
          >{{ fpsLabel(v) }}</button>
        </div>
      </div>
      <div class="row col">
        <span>Resolution</span>
        <div class="seg">
          <button
            v-for="v in OPTIONS.resolutionScale" :key="v" :class="{ active: settings.resolutionScale === v }"
            @click="settings.resolutionScale = v"
          >{{ scaleLabel(v) }}</button>
        </div>
      </div>
      <div class="row">
        <span>Shadows</span>
        <button class="toggle" :class="{ on: settings.shadows }" @click="settings.shadows = !settings.shadows" />
      </div>
      <div class="row">
        <span>Caustics</span>
        <button class="toggle" :class="{ on: settings.caustics }" @click="settings.caustics = !settings.caustics" />
      </div>
      <div class="row">
        <span>Grass</span>
        <button class="toggle" :class="{ on: settings.grass }" @click="settings.grass = !settings.grass" />
      </div>
      <button class="wide" @click="batterySaver">Battery saver · 30 FPS, 75%, no caustics</button>

      <h3>Time</h3>
      <div class="row col">
        <span>Day length</span>
        <div class="seg">
          <button
            v-for="v in OPTIONS.dayLengthMin" :key="v" :class="{ active: settings.dayLengthMin === v }"
            @click="settings.dayLengthMin = v"
          >{{ dayLabel(v) }}</button>
        </div>
      </div>
      <div v-if="isDev" class="row col">
        <span>Growth speed-up (dev)</span>
        <div class="seg">
          <button
            v-for="v in OPTIONS.timeScale" :key="v" :class="{ active: settings.timeScale === v }"
            @click="settings.timeScale = v"
          >×{{ v }}</button>
        </div>
      </div>

      <h3>Save</h3>
      <div class="buttons">
        <button class="wide" @click="actions.exportSave()">Export to file</button>
        <button class="wide" @click="fileInput?.click()">Import from file</button>
      </div>
      <input ref="fileInput" type="file" accept="application/json,.json" hidden @change="onImport" />
      <button class="wide danger" @click="reset">
        {{ confirmReset ? 'Start a new house? This one stays in the list — tap again' : 'New house' }}
      </button>
      <p v-if="error" class="error">{{ error }}</p>

      <p class="version">Tower {{ version }}</p>
    </section>
  </div>
</template>

<style scoped>
.backdrop {
  position: absolute;
  inset: 0;
  background: rgb(30 20 10 / 0.25);
  display: flex;
  align-items: flex-end;
  animation: fade 0.2s;
}

.sheet {
  width: 100%;
  max-height: 85%;
  overflow-y: auto;
  background: var(--card);
  color: var(--text);
  border-radius: 28px 28px 0 0;
  padding: 8px var(--gutter) calc(var(--safe-bottom) + 20px);
  box-shadow: 0 -10px 30px rgb(0 0 0 / 0.15);
  animation: up 0.25s ease-out;
  user-select: none;
}

.handle {
  width: 40px;
  height: 4px;
  border-radius: 2px;
  background: var(--line);
  margin: 4px auto 8px;
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

h2 {
  margin: 0;
  font-size: 20px;
}

h3 {
  margin: 20px 0 6px;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--muted);
}

.close {
  width: 36px;
  height: 36px;
  border-radius: 12px;
  background: var(--card-2);
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 0;
}

.row.col {
  flex-direction: column;
  align-items: stretch;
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

.toggle {
  width: 50px;
  height: 30px;
  border-radius: 15px;
  background: var(--card-2);
  position: relative;
  transition: background 0.2s;
}

.toggle::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.2);
  transition: transform 0.2s;
}

.toggle.on {
  background: var(--accent);
}

.toggle.on::after {
  transform: translateX(20px);
}

.buttons {
  display: flex;
  gap: 8px;
}

.wide {
  width: 100%;
  margin-top: 8px;
  padding: 12px;
  border-radius: 14px;
  background: var(--card-2);
  font-weight: 600;
}

.other small {
  color: var(--muted);
}

.actions {
  display: flex;
  gap: 6px;
  flex: none;
}

.chip {
  padding: 6px 12px;
  border-radius: 10px;
  background: var(--card-2);
  font-size: 14px;
  font-weight: 600;
}

.danger {
  color: #b5452a;
}

.error {
  color: #b5452a;
  font-size: 14px;
}

.house {
  margin: 4px 0;
  color: var(--muted);
  font-size: 14px;
}

.version {
  margin: 20px 0 0;
  text-align: center;
  font-size: 12px;
  color: var(--muted);
}

@keyframes up {
  from {
    transform: translateY(100%);
  }
}

@keyframes fade {
  from {
    opacity: 0;
  }
}
</style>
