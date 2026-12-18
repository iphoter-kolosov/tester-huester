// Credentials are scoped to this collector. Changing boards clears the previous pairing.
export type Config = {
  collectorUrl: string; ingestKey: string; recordReplay: boolean; lastProjectId: string
  browserToken: string; browserName: string; ownerToken: string
}

// Build-time collector URL: a production build (VITE_TH_COLLECTOR set) points at the VPS with no manual popup
// setup; local dev falls back to localhost. Vite statically inlines import.meta.env at build, so this is a
// compile-time constant in the bundle. A per-user popup override (chrome.storage) still wins at runtime.
const ENV_COLLECTOR =
  // Only `import.meta.env.X` may appear here. A bare `import.meta` (even under typeof) makes Vite's IIFE build
  // emit `{url: new URL(..., document.baseURI)}`, and the service worker has no document: background.js died on
  // its first line and the popup buttons and both shortcuts went dead (18.12.2026). scripts/check-worker.mjs.
  ((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_TH_COLLECTOR) ||
  (typeof process !== 'undefined' && process.env?.VITE_TH_COLLECTOR) ||
  ''

export const DEFAULTS: Config = {
  collectorUrl: ENV_COLLECTOR || 'http://localhost:4319',
  ingestKey: '',
  recordReplay: false, // предзапись DOM-реплея выключена по умолчанию: владелец её не использует и предпочитает
                       // явную запись репро. Не удалена — включается галочкой в попапе. Явная запись (видео
                       // вкладки) от этого флага не зависит и работает всегда.
  lastProjectId: '',
  browserToken: '',
  browserName: '',
  ownerToken: '',
}

export async function getConfig(): Promise<Config> {
  const c = await chrome.storage.local.get(Object.keys(DEFAULTS))
  return {
    collectorUrl: (c.collectorUrl as string) || DEFAULTS.collectorUrl,
    // 0.3.0 could persist the bundled demo default when saving unrelated preferences.
    ingestKey: typeof c.ingestKey === 'string' && !c.ingestKey.startsWith('th_demo_') ? c.ingestKey : DEFAULTS.ingestKey,
    recordReplay: c.recordReplay === undefined ? DEFAULTS.recordReplay : Boolean(c.recordReplay),
    lastProjectId: (c.lastProjectId as string) || '',
    browserToken: (c.browserToken as string) || '',
    browserName: (c.browserName as string) || '',
    ownerToken: (c.ownerToken as string) || '',
  }
}

export async function setConfig(c: Partial<Config>): Promise<void> {
  await chrome.storage.local.set(c)
}

// Raw image/video uploads have no JSON envelope. Send just the active credential.
export function uploadHeaders(c: Config): Record<string, string> {
  if (c.ownerToken) return { 'x-th-owner-token': c.ownerToken }
  if (c.browserToken) return { 'x-th-browser': c.browserToken }
  return c.ingestKey ? { 'x-ingest-key': c.ingestKey } : {}
}
