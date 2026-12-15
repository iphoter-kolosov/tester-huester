import { NextResponse, type NextRequest } from 'next/server'
import { repo } from '@th/db'
import { ownerOnly, siteBody, siteInput, siteJson } from '@/lib/embedSites'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Context = { params: Promise<{ id: string }> }
const missing = () => siteJson({ ok: false, error: 'not_found' }, 404)

export async function GET(req: NextRequest, { params }: Context) {
  const denied = ownerOnly(req)
  if (denied) return denied
  const site = repo.getEmbedSite((await params).id)
  return site ? siteJson({ ok: true, site }) : missing()
}

export async function PATCH(req: NextRequest, { params }: Context) {
  const denied = ownerOnly(req)
  if (denied) return denied
  const { id } = await params
  const current = repo.getEmbedSite(id)
  if (!current) return missing()
  const input = siteInput(await siteBody(req), current)
  if (input instanceof NextResponse) return input
  const site = repo.updateEmbedSite(id, input)
  return site ? siteJson({ ok: true, site }) : missing()
}

export async function POST(req: NextRequest, { params }: Context) {
  const denied = ownerOnly(req)
  if (denied) return denied
  if ((await siteBody(req))?.op !== 'rotate') return siteJson({ ok: false, error: 'bad_operation' }, 400)
  const { id } = await params
  const secret = repo.rotateEmbedSecret(id)
  return secret ? siteJson({ ok: true, site: repo.getEmbedSite(id), secret }) : missing()
}

export async function DELETE(req: NextRequest, { params }: Context) {
  const denied = ownerOnly(req)
  if (denied) return denied
  const { id } = await params
  return repo.revokeEmbedSite(id) ? siteJson({ ok: true, site: repo.getEmbedSite(id) }) : missing()
}
