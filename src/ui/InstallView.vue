<script setup lang="ts">
import { install, installed, installPrompt, isIos } from '@/app/install';

const base = import.meta.env.BASE_URL;
</script>

<template>
  <div class="install interactive">
    <div class="card box">
      <img :src="`${base}icon.svg`" alt="" class="logo" />
      <h1>Tower</h1>
      <p>A house that grows while you take care of it.</p>
      <p class="muted">The game runs as an app — add it to your home screen.</p>

      <p v-if="installed" class="muted">Done — open Tower from your home screen.</p>
      <button v-else-if="installPrompt" class="accent" @click="install">Install</button>
      <p v-else-if="isIos" class="muted">
        Safari: Share → “Add to Home Screen”.
      </p>
      <p v-else class="muted">Browser menu → “Install app”.</p>
    </div>
  </div>
</template>

<style scoped>
.install {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  padding: var(--gutter);
}

.box {
  width: min(380px, 100%);
  padding: 28px 24px;
  text-align: center;
}

.logo {
  width: 72px;
  height: 72px;
}

h1 {
  margin: 12px 0 4px;
}

.muted {
  color: var(--muted);
}

.accent {
  margin-top: 8px;
  background: var(--accent);
  color: #fff;
  padding: 12px 28px;
  border-radius: 14px;
  font-weight: 600;
}
</style>
