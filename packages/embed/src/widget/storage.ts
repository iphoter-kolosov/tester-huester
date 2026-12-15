import { createDraftStore, type DraftStorage } from '@th/core/feedback/draft'
import { isLayout, LAYOUT_DEFAULT, type Layout } from '@th/core/feedback/layout'

// A clip alone can exceed localStorage. Keep only the layout there and use structured clones for drafts.
// No database is opened before the host has issued a pass.
function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('th.feedback', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('drafts')
    req.onsuccess = () => {
      req.result.onversionchange = () => { req.result.close(); db = undefined }
      resolve(req.result)
    }
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('IndexedDB blocked'))
  })
}

let db: Promise<IDBDatabase> | undefined
async function transaction(mode: IDBTransactionMode, run: (store: IDBObjectStore) => void) {
  const connection = await (db ??= openDatabase().catch(e => { db = undefined; throw e }))
  return new Promise<void>((resolve, reject) => {
    const tx = connection.transaction('drafts', mode)
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    run(tx.objectStore('drafts'))
  })
}

const storage: DraftStorage = {
  async get(keys) {
    const result: Record<string, unknown> = {}
    await transaction('readonly', store => {
      if (keys === null) {
        const scan = store.openCursor()
        scan.onsuccess = () => {
          const cursor = scan.result
          if (!cursor) return
          result[String(cursor.key)] = cursor.value
          cursor.continue()
        }
      } else {
        for (const key of [keys].flat()) {
          const req = store.get(key)
          req.onsuccess = () => { if (req.result) result[key] = req.result }
        }
      }
    })
    return result
  },
  set: items => transaction('readwrite', store => {
    for (const [key, draft] of Object.entries(items)) store.put(draft, key)
  }),
  remove: keys => transaction('readwrite', store => {
    for (const key of [keys].flat()) store.delete(key)
  }),
}

export const drafts = createDraftStore(() => storage)
export function layoutFor(scope: string) {
  const key = 'th.layout.' + scope
  return {
    async loadLayout() {
      const value = localStorage.getItem(key)
      return isLayout(value) ? value : LAYOUT_DEFAULT
    },
    async saveLayout(value: Layout) { localStorage.setItem(key, value) },
    onLayoutChange(update: (value: Layout) => void) {
      function changed(e: StorageEvent) {
        if (e.key === key && isLayout(e.newValue)) update(e.newValue)
      }
      window.addEventListener('storage', changed)
      return () => window.removeEventListener('storage', changed)
    },
  }
}
