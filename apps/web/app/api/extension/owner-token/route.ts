import { NextResponse } from 'next/server'
import { repo } from '@th/db'
import { ownerLogin } from '@/lib/ownerProof'
import { collectorBase } from '@/lib/collector'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const extensionOrigin = (origin: string) => /^chrome-extension:\/\/[a-z0-9-]+$/.test(origin)

function headers(req: Request) {
  const h = new Headers({ Vary: 'Origin', 'Cache-Control': 'private, no-store' })
  const origin = req.headers.get('origin')
  if (origin && extensionOrigin(origin)) {
    h.set('Access-Control-Allow-Origin', origin)
    h.set('Access-Control-Allow-Credentials', 'true')
    h.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
    h.set('Access-Control-Allow-Headers', 'content-type')
  }
  return h
}

function json(req: Request, data: object, status = 200) {
  return NextResponse.json(data, { status, headers: headers(req) })
}

function authorize(req: Request) {
  // Even an open development board cannot issue credentials without a signed login.
  if (!ownerLogin(req)) return json(req, { error: 'unauthorized' }, 401)
  const origin = req.headers.get('origin')
  if (origin && !extensionOrigin(origin) && origin !== collectorBase(req.headers) && origin !== new URL(req.url).origin) {
    return json(req, { error: 'bad_origin' }, 403)
  }
  return null
}

export function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: headers(req) })
}

export async function POST(req: Request) {
  const denied = authorize(req)
  if (denied) return denied
  const body = await req.json().catch(() => null)
  const label = (typeof body?.label === 'string' && body.label.trim().slice(0, 100)) || 'Chrome / Brave'
  return json(req, repo.issueOwnerToken(label))
}

export function GET(req: Request) {
  return authorize(req) ?? json(req, { tokens: repo.listOwnerTokens() })
}

export function DELETE(req: Request) {
  const denied = authorize(req)
  if (denied) return denied
  const id = new URL(req.url).searchParams.get('id')
  if (!id) return json(req, { error: 'missing_id' }, 400)
  return repo.revokeOwnerToken(id) ? json(req, { ok: true }) : json(req, { error: 'not_found' }, 404)
}
