import { ref } from 'vue';
import { DEV_TOOLS } from './devtools';

/**
 * The game runs only when installed (PWA): the browser may wipe tab data, and a tab plus
 * the app can easily end up with two different houses. In dev mode it also runs as a site.
 */
export const isStandalone =
  matchMedia('(display-mode: standalone)').matches ||
  matchMedia('(display-mode: fullscreen)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true; // iOS Safari

export const webAllowed = DEV_TOOLS;

export const isIos =
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iPad posing as desktop

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

// The install event fires early, so catch it right at module load.
export const installPrompt = ref<InstallPromptEvent | null>(null);
export const installed = ref(false);

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installPrompt.value = e as InstallPromptEvent;
});

window.addEventListener('appinstalled', () => {
  installPrompt.value = null;
  installed.value = true;
});

export async function install(): Promise<void> {
  const prompt = installPrompt.value;
  if (!prompt) return;
  await prompt.prompt();
  const { outcome } = await prompt.userChoice;
  if (outcome === 'accepted') {
    installPrompt.value = null;
    installed.value = true;
  }
}
