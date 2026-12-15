import { LAYOUT_DEFAULT, LAYOUT_STORE_KEY, isLayout, type Layout } from '@th/core/feedback/layout'
export * from '@th/core/feedback/layout'

/** Extension-wide choice. A tester who explicitly picked one keeps it; nobody else is opted into anything. */
export async function loadLayout(): Promise<Layout> {
  const got = await chrome.storage.local.get(LAYOUT_STORE_KEY)
  const v = got[LAYOUT_STORE_KEY]
  return isLayout(v) ? v : LAYOUT_DEFAULT
}

export async function saveLayout(l: Layout): Promise<void> {
  await chrome.storage.local.set({ [LAYOUT_STORE_KEY]: l })
}

/** Fires when the layout is switched in another surface (overlay ↔ editor window). */
export function onLayoutChange(cb: (l: Layout) => void): () => void {
  const change = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    const v = changes[LAYOUT_STORE_KEY]?.newValue
    if (area === 'local' && isLayout(v)) cb(v)
  }
  chrome.storage.onChanged.addListener(change)
  return () => chrome.storage.onChanged.removeListener(change)
}
