import { ref } from 'vue';
import { registerSW } from 'virtual:pwa-register';

/**
 * A new version downloads in the background; the UI shows an "Update" banner.
 * If not applied, it activates on its own at the next full launch.
 */
export const needRefresh = ref(false);

let updateSW: ((reload?: boolean) => Promise<void>) | null = null;

export function initUpdates(): void {
  if (import.meta.env.DEV) return;
  updateSW = registerSW({
    onNeedRefresh() {
      needRefresh.value = true;
    },
    // A phone PWA stays in memory for days, so check when the app is back on screen and every 30 minutes.
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      const check = () => {
        if (document.visibilityState === 'visible') registration.update().catch(() => {});
      };
      document.addEventListener('visibilitychange', check);
      setInterval(check, 30 * 60 * 1000);
    },
  });
}

export function applyUpdate(beforeReload: () => Promise<void>): void {
  void beforeReload().finally(() => updateSW?.(true));
}

export function dismissUpdate(): void {
  needRefresh.value = false;
}
