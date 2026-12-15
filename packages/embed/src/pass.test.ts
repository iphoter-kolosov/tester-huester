import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { mintPassToken, verifyPassToken, type PassInput } from './pass'

const secret = randomBytes(32).toString('hex')
const input: PassInput = { site: 'site_example', sub: 'caseSensitive', name: 'Эва', trust: 'tester', projects: ['one'] }
const token = mintPassToken(secret, input)
const key = () => secret
const [, payload, sig] = token.split('.')
const claims = JSON.parse(Buffer.from(payload!, 'base64url').toString())
const changed = (fields: object) => 'v1.' + Buffer.from(JSON.stringify({ ...claims, ...fields })).toString('base64url')
const signed = (fields: object) => {
  const body = changed(fields)
  return body + '.' + createHmac('sha256', secret).update(body).digest('base64url')
}

test('round trip, metadata, default TTL and fresh jti', () => {
  assert.deepEqual(verifyPassToken(token, key), { ok: true, claims: { ...input, v: 1, iat: claims.iat, exp: claims.iat + 600, jti: claims.jti } })
  assert.equal(Buffer.from(claims.jti, 'base64url').length, 16)
  assert.notEqual(token, mintPassToken(secret, input))
})
test('forged claims, signature and wrong secret', () => {
  for (const t of [changed({ trust: 'staff' }) + '.' + sig, 'v1.' + payload + '.AAAA']) {
    assert.deepEqual(verifyPassToken(t, key), { ok: false, error: 'bad_sig' })
  }
  assert.deepEqual(verifyPassToken(token, () => randomBytes(32).toString('hex')), { ok: false, error: 'bad_sig' })
})
test('time bounds with clock skew', () => {
  assert.equal(verifyPassToken(token, key, claims.iat - 60).ok, true)
  assert.deepEqual(verifyPassToken(token, key, claims.iat - 61), { ok: false, error: 'not_yet' })
  assert.equal(verifyPassToken(token, key, claims.exp + 59).ok, true)
  assert.deepEqual(verifyPassToken(token, key, claims.exp + 60), { ok: false, error: 'expired' })
  assert.throws(() => mintPassToken(secret, { ...input, ttlSec: 601 }), /ttl_too_long/)
  assert.deepEqual(verifyPassToken(signed({ exp: claims.iat + 601 }), key), { ok: false, error: 'ttl_too_long' })
})
test('reject invalid base64url, shape and unrecognised site', () => {
  for (const t of [token + '=', token + '.x', 'v1.%.AA', 'v1.AA.AA', signed({ trust: 'owner' }), signed({ projects: 'one' }), signed({ jti: '' })]) {
    assert.deepEqual(verifyPassToken(t, key), { ok: false, error: 'malformed' })
  }
  assert.deepEqual(verifyPassToken(token, () => null), { ok: false, error: 'unknown_site' })
})
