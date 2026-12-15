import { getConfig, setConfig, type Config } from './config'

const validToken = (token: unknown): token is string =>
  typeof token === 'string' && /^tho_[A-Za-z0-9_-]{43}$/.test(token)

let pending: Promise<void> | undefined

// Only the background worker fetches an owner credential. Missing login and an offline collector are normal.
export function acquireOwnerToken(): Promise<void> {
  if (pending) return pending
  pending = (async () => {
    const { collectorUrl, ownerToken } = await getConfig()
    if (!collectorUrl || ownerToken) return
    const response = await fetch(collectorUrl + '/api/extension/owner-token', {
      method: 'POST', credentials: 'include', redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ label: 'tester-huester · ' + navigator.platform }),
    })
    if (!response.ok) return
    const { token } = await response.json()
    const current = await getConfig()
    if (validToken(token) && current.collectorUrl === collectorUrl && !current.ownerToken) {
      await setConfig({ ownerToken: token })
    }
  })().catch(() => {}).finally(() => { pending = undefined })
  return pending
}

export async function sendCapture(collectorUrl: string, payload: Record<string, unknown>) {
  const post = (c: Config) => fetch(c.collectorUrl + '/api/ingest', {
    method: 'POST', redirect: 'error',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      ingestKey: c.ingestKey || undefined,
      browserToken: c.ownerToken ? undefined : c.browserToken || undefined,
      ownerToken: c.ownerToken || undefined,
    }),
  })
  // Never send a credential to an address from a tab or from a draft made on a previous board.
  const config = await getConfig()
  if (config.collectorUrl !== collectorUrl) return { ok: false, error: 'collector_changed' }
  const response = await post(config)
  if (config.ownerToken && (response.status === 401 || response.status === 403)) {
    const current = await getConfig()
    if (current.collectorUrl !== collectorUrl) return { ok: false, error: 'collector_changed' }
    if (current.ownerToken === config.ownerToken) await chrome.storage.local.remove('ownerToken')
    await acquireOwnerToken()
    const renewed = await getConfig()
    // Never silently downgrade a rejected owner report to a guest capture.
    if (renewed.collectorUrl === collectorUrl && renewed.ownerToken) {
      const retried = await post(renewed)
      if ((retried.status === 401 || retried.status === 403) && (await getConfig()).ownerToken === renewed.ownerToken) {
        await chrome.storage.local.remove('ownerToken')
      }
      return retried.json()
    }
  }
  return response.json()
}

// Manual pairing is confined to the collector's own top-level page. No tokens go into URLs or the DOM.
export function listenForOwner() {
  window.addEventListener('message', async (event) => {
    if (event.source !== window || event.origin !== location.origin || location.pathname !== '/extension/owner') return
    const { type, nonce, token } = event.data ?? {}
    if (typeof nonce !== 'string' || (type !== 'TH_OWNER_PING' && type !== 'TH_OWNER_TOKEN')) return
    const config = await getConfig()
    if (new URL(config.collectorUrl).origin !== event.origin) return
    if (type === 'TH_OWNER_TOKEN') {
      if (!validToken(token)) return
      await setConfig({ ownerToken: token })
    }
    window.postMessage({ type: type === 'TH_OWNER_PING' ? 'TH_OWNER_READY' : 'TH_OWNER_CONNECTED', nonce }, event.origin)
  })
}
