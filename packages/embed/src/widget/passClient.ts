// The browser needs only the subject and deadline. Sole authority to verify a signature stays on the board.
export function readPass(token: unknown, site: string, now = Date.now()) {
  if (typeof token !== 'string') return null
  const match = /^v1\.([\w-]+)\.[\w-]{43}$/.exec(token)
  if (!match) return null
  try {
    const binary = atob(match[1]!.replace(/-/g, '+').replace(/_/g, '/'))
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
    const { v, site: signedSite, sub, iat, exp } = JSON.parse(new TextDecoder().decode(bytes))
    if (v !== 1 || signedSite !== site || typeof sub !== 'string' || !sub) return null
    if (!Number.isSafeInteger(iat) || !Number.isSafeInteger(exp) || exp <= iat || exp - iat > 600) return null
    if (iat * 1000 > now + 60_000 || exp * 1000 <= now) return null
    return { token, sub: sub as string, expires: exp * 1000 }
  } catch {
    return null
  }
}

export function matchesHotkey(event: KeyboardEvent, spec: string): boolean {
  const keys = spec.toLowerCase().split('+').map((part) => part.trim())
  const key = keys.pop()
  const code = event.code.toLowerCase().replace(/^(key|digit)/, '')
  return !!key && !event.repeat && !event.isComposing && (code === key || event.key.toLowerCase() === key)
    && keys.every((k) => ['ctrl', 'shift', 'alt', 'meta'].includes(k))
    && event.ctrlKey === keys.includes('ctrl') && event.shiftKey === keys.includes('shift')
    && event.altKey === keys.includes('alt') && event.metaKey === keys.includes('meta')
}

async function authorizedPost(request: typeof fetch, endpoint: string, body: string | Blob, takePass: () => Promise<string>) {
  async function post() {
    const token = await takePass()
    return request(endpoint, {
      method: 'POST', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(45_000),
      headers: { authorization: 'Bearer ' + token, 'content-type': typeof body === 'string' ? 'application/json' : body.type },
      body,
    })
  }
  let res = await post()
  // Only definite pass rejections are safe to replay. A transport error may hide a successful write.
  if ([401, 403, 409].includes(res.status)) {
    void res.body?.cancel()
    res = await post()
  }
  const text = await res.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error(text.slice(0, 250) || 'HTTP ' + res.status)
  }
  if (!res.ok || !data?.ok) throw new Error(data?.message || data?.error || 'HTTP ' + res.status)
  return data
}

export async function uploadMedia(request: typeof fetch, endpoint: string, blob: Blob, takePass: () => Promise<string>) {
  const kind = blob.type.startsWith('video/') ? 'video' : 'image'
  const data = await authorizedPost(request, new URL('/api/upload/' + kind, endpoint).href, blob, takePass)
  if (typeof data.url !== 'string' || !data.url.startsWith('/api/asset/')) throw new Error('upload_failed')
  return data.url as string
}

export async function sendReport(request: typeof fetch, endpoint: string, report: object, takePass: () => Promise<string>) {
  const body = JSON.stringify(report)
  if (new Blob([body]).size > 12 * 1024 * 1024) throw new Error('too_large')
  const data = await authorizedPost(request, endpoint, body, takePass)
  if (!data.id) throw new Error('missing_id')
  return String(data.shortId || data.id)
}
