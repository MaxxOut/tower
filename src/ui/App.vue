<script setup lang="ts">
import { computed, ref } from 'vue';
import { actions, controls, hud } from '@/app/hud';
import { settings } from '@/app/settings';
import { applyUpdate, dismissUpdate, needRefresh } from '@/app/update';
import { DEV_TOOLS } from '@/app/devtools';
import BottomTools from './BottomTools.vue';
import FloorPicker from './FloorPicker.vue';
import SettingsSheet from './SettingsSheet.vue';

/** Flower meter ring: circumference for r=26. */
const RING = 2 * Math.PI * 26;
const flowerReady = computed(() => hud.flowerCharge >= 1 && hud.flowerSpots > 0);
function onFlower() {
  if (flowerReady.value) controls.placing = !controls.placing;
}

const showSettings = ref(false);
</script>

<template>
  <div class="hud" :class="{ night: hud.night }">
    <header class="top" data-inset="top">
      <div class="card clock">
        <svg v-if="!hud.night" viewBox="0 0 24 24" class="icon sun">
          <circle cx="12" cy="12" r="4.5" fill="currentColor" />
          <g stroke="currentColor" stroke-width="2" stroke-linecap="round">
            <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
          </g>
        </svg>
        <svg v-else viewBox="0 0 24 24" class="icon moon">
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" fill="currentColor" />
        </svg>
        <div class="time">{{ hud.clock }}</div>
      </div>
      <div class="right">
        <div class="buttons">
          <button
            class="round" :class="{ on: controls.rotate }" aria-label="Rotate"
            @click="controls.rotate = !controls.rotate"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 12a9 4 0 0 0 15.5 2.8M21 12a9 4 0 0 0-15.5-2.8" />
              <path d="M18 18l.5-3.2 3 1M6 6l-.5 3.2-3-1" />
            </svg>
          </button>
          <button class="round" aria-label="Settings" @click="showSettings = true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
              <circle cx="16" cy="7" r="2" />
              <circle cx="10" cy="17" r="2" />
            </svg>
          </button>
        </div>
        <div v-if="settings.showFps" class="fps card">{{ hud.fps }} fps</div>
      </div>
    </header>

    <div v-if="needRefresh" class="card update interactive">
      <span>A new version is available</span>
      <button class="accent" @click="applyUpdate(actions.saveNow)">Update</button>
      <button class="ghost" aria-label="Later" @click="dismissUpdate">✕</button>
    </div>

    <footer class="bottom" data-inset="bottom">
      <FloorPicker v-if="controls.picking" />
      <div v-if="controls.placing" class="card status">
        <div class="pin" />
        <div class="grow">
          <div class="title">Where should the flower go?</div>
          <div class="sub">Turn the house, tap a ring on a balcony</div>
        </div>
        <button class="ghost interactive" @click="controls.placing = false">Cancel</button>
      </div>
      <div class="row-bottom">
        <BottomTools v-if="DEV_TOOLS" />
        <span class="spacer" />
        <button
          class="card flower" :class="{ ready: flowerReady, active: controls.placing }"
          :aria-label="flowerReady ? 'Place a flower' : 'Flower is growing'" @click="onFlower"
        >
          <svg viewBox="0 0 60 60">
            <circle cx="30" cy="30" r="26" class="track" />
            <circle
              cx="30" cy="30" r="26" class="fill"
              :stroke-dasharray="RING" :stroke-dashoffset="RING * (1 - hud.flowerCharge)"
            />
            <g transform="translate(30 29)">
              <circle v-for="i in 5" :key="i" r="5.2" class="petal"
                :cx="Math.cos((i / 5) * Math.PI * 2) * 6.5" :cy="Math.sin((i / 5) * Math.PI * 2) * 6.5" />
              <circle r="4" class="core" />
            </g>
          </svg>
        </button>
      </div>
    </footer>

    <SettingsSheet v-if="showSettings" @close="showSettings = false" />
  </div>
</template>

<style scoped>
.hud {
  position: absolute;
  inset: 0;
  color: var(--text);
}

.top {
  position: absolute;
  top: calc(var(--safe-top) + 12px);
  left: var(--gutter);
  right: var(--gutter);
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
}

.clock {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 48px;
  padding: 0 16px 0 12px;
  border-radius: 16px;
}

.icon {
  width: 24px;
  height: 24px;
}

.buttons {
  display: flex;
  gap: 8px;
}

.spacer {
  flex: 1;
}
.sun {
  color: #f0a43a;
}
.moon {
  color: #e9d9a6;
}

.time {
  font-size: 19px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
}

.sub {
  font-size: 13px;
  color: var(--muted);
}

.right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
}

.fps {
  padding: 3px 10px;
  border-radius: 10px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--muted);
}

.update {
  position: absolute;
  top: calc(var(--safe-top) + 84px);
  left: var(--gutter);
  right: var(--gutter);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 8px 8px 16px;
}
.update span {
  flex: 1;
}
.accent {
  background: var(--accent);
  color: #fff;
  padding: 8px 14px;
  border-radius: 12px;
  font-weight: 600;
}
.ghost {
  padding: 8px 10px;
  color: var(--muted);
}

.bottom {
  position: absolute;
  bottom: calc(var(--safe-bottom) + 16px);
  left: var(--gutter);
  right: var(--gutter);
}

.status {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 18px;
  min-height: 72px;
}

.title {
  font-weight: 650;
}

.grow {
  flex: 1;
}

.bar {
  margin-top: 8px;
  height: 6px;
  border-radius: 3px;
  background: var(--card-2);
  overflow: hidden;
}
.bar > div {
  height: 100%;
  border-radius: 3px;
  background: var(--accent);
  transition: width 0.3s;
}

.row-bottom {
  display: flex;
  gap: 10px;
  align-items: stretch;
}

.row-bottom .status {
  flex: 1;
}

.row-bottom {
  flex-wrap: wrap;
  align-items: flex-end;
}

.bottom .status {
  margin-bottom: 10px;
}

.flower {
  flex: none;
  width: 48px;
  height: 48px;
  border-radius: 16px;
  display: grid;
  place-items: center;
  padding: 4px;
}

.flower svg {
  width: 40px;
  height: 40px;
  transform: rotate(-90deg);
}

.flower .track {
  fill: none;
  stroke: var(--card-2);
  stroke-width: 5;
}

.flower .fill {
  fill: none;
  stroke: #e58aa6;
  stroke-width: 5;
  stroke-linecap: round;
  transition: stroke-dashoffset 0.4s;
}

.flower .petal {
  fill: #f3c6d4;
}

.flower .core {
  fill: #f2c94c;
}

.flower.ready .petal {
  fill: #e58aa6;
}

.flower.ready {
  animation: bob 1.6s ease-in-out infinite;
}

.flower.active {
  background: var(--accent-soft);
}

@keyframes bob {
  50% {
    transform: translateY(-3px);
  }
}

.round.on {
  background: var(--accent);
  color: #fff;
}

.care {
  flex: none;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: #8a7a4a;
}

.pin {
  flex: none;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 0 0 var(--accent);
  animation: ping 1.6s infinite;
}

@keyframes ping {
  70% {
    box-shadow: 0 0 0 12px transparent;
  }
}
</style>
