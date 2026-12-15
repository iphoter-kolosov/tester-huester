import { mountFeedback } from '@th/core/feedback'
import { ru } from '@th/core/feedback/labels'
import { hasContent, loadDraft } from '@/lib/draft'
import { extensionOptions } from '@/lib/feedback'

const SEED_KEY = 'th.editorSeed'
type Seed = { shot: string; tabId: number | null; origin: string; pageUrl: string; at: number }
const params = new URLSearchParams(location.search)
const origin = params.get('origin') ?? ''
let tabId = Number(params.get('tab')) || undefined

async function readSeed(): Promise<Seed | null> {
  const got = await chrome.storage.local.get(SEED_KEY).catch(() => ({}) as Record<string, unknown>)
  const seed = got[SEED_KEY] as Seed | undefined
  if (!seed) return null
  await chrome.storage.local.remove(SEED_KEY).catch(() => {})
  return seed
}

async function snapshot() {
  if (!tabId) return null
  const res = await chrome.runtime.sendMessage({ type: 'TH_CTX', tabId }).catch(() => null)
  return res?.bundle ?? null
}

async function boot() {
  const seed = await readSeed()
  const draft = await loadDraft(origin).catch(() => null)
  const same = seed && seed.origin === origin ? seed : null
  if (same?.tabId) tabId = same.tabId
  const editor = mountFeedback({
    ...extensionOptions(() => tabId), standalone: true, origin, draft, snapshot,
    pageUrl: same?.pageUrl || params.get('url') || '', context: await snapshot(),
    shot: same?.shot || draft?.shot?.dataUrl || '',
    onClose() {
      void chrome.runtime.sendMessage({ type: 'TH_EDITOR_CLOSE' }).catch(() => {})
      window.close()
    },
  })
  await editor.ready
  if (same?.shot && draft?.shot && hasContent(draft)) await editor.addShot(same.shot)
  return editor
}

const editor = boot()
void editor.catch(() => { document.body.textContent = ru.notSaved })
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type !== 'TH_ED_SEED') return
  void (async () => {
    const ui = await editor
    const seed = await readSeed()
    if (!seed) return
    if (seed.origin !== origin) { ui.notify(ru.otherOrigin, 'warn'); return }
    if (seed.tabId) tabId = seed.tabId
    if (seed.shot) await ui.addShot(seed.shot)
  })()
})
