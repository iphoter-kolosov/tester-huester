import { IDENTITY_OWNER, normalizeIdentity, ownerDelegateOk, repo } from '@th/db'
import { NextRequest } from 'next/server'
import { AGENT_HEADER } from './agentHeader'
import { AUTH_COOKIE, verifyAuthCookie } from './auth'

export const OWNER_HEADER = 'x-th-owner-token'
export const DELEGATE_HEADER = 'x-th-owner-delegate'

// isAuthed() intentionally allows an open dev board. Signing an owner action always needs a login.
export function ownerLogin(req: Request): boolean {
  if (!req.headers.has('cookie')) return false
  const request = req instanceof NextRequest ? req : new NextRequest(req.url, { headers: req.headers })
  return verifyAuthCookie(request.cookies.get(AUTH_COOKIE)?.value)
}

type Proof = { owner: boolean } | { status: number; error: string }

// Owner tokens grant capture rights only. A hub delegation is checked in addition to the route's project key.
export function ownerProof(req: Request, body: Record<string, unknown>, capture = false): Proof {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { status: 400, error: 'bad_json' }
  const delegate = req.headers.get(DELEGATE_HEADER)
  const delegated = ownerDelegateOk(delegate, process.env.OWNER_DELEGATE_KEY)
  if (delegate !== null && !delegated) return { status: 403, error: 'bad_owner_delegate' }

  const token = capture && (body.ownerToken || req.headers.get(OWNER_HEADER))
  if (token && (typeof token !== 'string' || !repo.useOwnerToken(token))) {
    return { status: 401, error: 'owner_revoked' }
  }
  if (token || delegated) return { owner: true }

  // Check every spelling, even a header shadowed by a more specific body field.
  const names = [body.agent, body.creator, req.headers.get(AGENT_HEADER), new URL(req.url).searchParams.get('agent')]
  if (names.some((name) => normalizeIdentity(name) === IDENTITY_OWNER)) return { status: 403, error: 'owner_needs_proof' }
  return { owner: false }
}
