/**
 * Developer mode: time/weather/ivy buttons, faster growth, `?phase=`, `window.tower`,
 * running in a browser tab without install. Always on in the dev server; in builds with VITE_DEV_TOOLS=true
 * (see .env.production: deploys ship with it while the game is in development).
 */
export const DEV_TOOLS = import.meta.env.DEV || import.meta.env.VITE_DEV_TOOLS === 'true';
