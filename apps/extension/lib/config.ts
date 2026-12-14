// Where reports go + which project they belong to. Defaults make it work out of the box against local dev.
// `lastProjectId` remembers where the previous report went, so the picker reopens on the project you actually
// work in instead of resetting to the ingest key's default every time.
// `browserToken` — this browser's pairing with a person on the board (popup «Подключить», /api/browser/pair). When
// present the board files the note under that person and only into the projects the owner allowed for them; the
// ingest key then only matters for the owner's own, unpaired install.
export type Config = {
  collectorUrl: string; ingestKey: string; recordReplay: boolean; lastProjectId: string
  browserToken: string; browserName: string
}

// Build-time collector URL: a production build (VITE_TH_COLLECTOR set) points at the VPS with no manual popup
// setup; local dev falls back to localhost. Vite statically inlines import.meta.env at build, so this is a
// compile-time constant in the bundle. A per-user popup override (chrome.storage) still wins at runtime.
const ENV_COLLECTOR =
  (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_TH_COLLECTOR) ||
  (typeof process !== 'undefined' && process.env?.VITE_TH_COLLECTOR) ||
  ''

export const DEFAULTS: Config = {
  collectorUrl: ENV_COLLECTOR || 'http://localhost:4319',
  ingestKey: 'th_demo_key_0001',
  recordReplay: false, // предзапись DOM-реплея выключена по умолчанию: владелец её не использует и предпочитает
                       // явную запись репро. Не удалена — включается галочкой в попапе. Явная запись (видео
                       // вкладки) от этого флага не зависит и работает всегда.
  lastProjectId: '',
  browserToken: '',
  browserName: '',
}

export async function getConfig(): Promise<Config> {
  const c = await chrome.storage.local.get(['collectorUrl', 'ingestKey', 'recordReplay', 'lastProjectId', 'browserToken', 'browserName'])
  return {
    collectorUrl: (c.collectorUrl as string) || DEFAULTS.collectorUrl,
    ingestKey: (c.ingestKey as string) || DEFAULTS.ingestKey,
    recordReplay: c.recordReplay === undefined ? DEFAULTS.recordReplay : Boolean(c.recordReplay),
    lastProjectId: (c.lastProjectId as string) || '',
    browserToken: (c.browserToken as string) || '',
    browserName: (c.browserName as string) || '',
  }
}

export async function setConfig(c: Partial<Config>): Promise<void> {
  await chrome.storage.local.set(c)
}
