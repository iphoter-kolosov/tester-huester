import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const MAX_TTL = 600
export const CLOCK_SKEW_SEC = 60
export type PassInput = {
  site: string
  sub: string
  name?: string
  trust: 'staff' | 'tester' | 'customer'
  projects?: string[]
  ttlSec?: number
}
export type PassClaims = Omit<PassInput, 'ttlSec'> & { v: 1; iat: number; exp: number; jti: string }
type PassError = 'malformed' | 'bad_sig' | 'expired' | 'not_yet' | 'ttl_too_long' | 'unknown_site'
type Result = { ok: true; claims: PassClaims } | { ok: false; error: PassError }

const sign = (secret: string, payload: string) => createHmac('sha256', secret).update('v1.' + payload).digest()
const text = (s: unknown): s is string => typeof s === 'string' && !!s.trim() && !/[\x00-\x1f\x7f]/.test(s)
function valid(c: PassClaims): boolean {
  return c?.v === 1 && text(c.site) && text(c.sub) && (c.name === undefined || typeof c.name === 'string')
    && (c.trust === 'staff' || c.trust === 'tester' || c.trust === 'customer')
    && Number.isSafeInteger(c.iat) && Number.isSafeInteger(c.exp) && c.exp > c.iat
    && typeof c.jti === 'string' && decode(c.jti)?.length === 16
    && (c.projects === undefined || (Array.isArray(c.projects) && c.projects.every(text)))
}

// Buffer.from also accepts padding, junk and non-zero trailing bits. There must be only one wire form.
function decode(s: string): Buffer | null {
  if (!/^[\w-]+$/.test(s)) return null
  const bytes = Buffer.from(s, 'base64url')
  return bytes.toString('base64url') === s ? bytes : null
}

export function mintPassToken(secret: string, { site, sub, name, trust, projects, ttlSec = MAX_TTL }: PassInput): string {
  if (ttlSec > MAX_TTL) throw new RangeError('ttl_too_long')
  const iat = Math.floor(Date.now() / 1000)
  const claims: PassClaims = { v: 1, site, sub, name, trust, iat, exp: iat + ttlSec, jti: randomBytes(16).toString('base64url'), projects }
  if (!text(secret) || !Number.isInteger(ttlSec) || !valid(claims)) throw new TypeError('malformed')
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  return 'v1.' + payload + '.' + sign(secret, payload).toString('base64url')
}

/** All timestamps, including the injected clock, are Unix seconds. */
export function verifyPassToken(
  token: string,
  getSecret: (siteId: string) => string | null | undefined,
  now = Math.floor(Date.now() / 1000),
): Result {
  const malformed = { ok: false, error: 'malformed' } as const
  if (typeof token !== 'string' || !Number.isFinite(now)) return malformed
  const [version, payload, mac, extra] = token.split('.')
  if (version !== 'v1' || !payload || !mac || extra !== undefined) return malformed
  const json = decode(payload)
  const signature = decode(mac)
  if (!json || !signature) return malformed
  let claims: PassClaims
  try {
    claims = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json))
  } catch {
    return malformed
  }
  if (!valid(claims)) return malformed
  const secret = getSecret(claims.site)
  if (!secret) return { ok: false, error: 'unknown_site' }
  const expected = sign(secret, payload)
  if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) return { ok: false, error: 'bad_sig' }
  if (claims.exp - claims.iat > MAX_TTL) return { ok: false, error: 'ttl_too_long' }
  if (claims.iat > now + CLOCK_SKEW_SEC) return { ok: false, error: 'not_yet' }
  if (claims.exp + CLOCK_SKEW_SEC <= now) return { ok: false, error: 'expired' }
  return { ok: true, claims }
}
