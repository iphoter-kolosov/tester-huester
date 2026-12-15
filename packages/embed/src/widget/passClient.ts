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
