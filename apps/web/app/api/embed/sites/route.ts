import { NextResponse, type NextRequest } from 'next/server'
import { repo } from '@th/db'
import { ownerOnly, siteBody, siteInput, siteJson } from '@/lib/embedSites'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export function GET(req: NextRequest) {
  return ownerOnly(req) ?? siteJson({ ok: true, sites: repo.listEmbedSites() })
}

export async function POST(req: NextRequest) {
  const denied = ownerOnly(req)
  if (denied) return denied
  const input = siteInput(await siteBody(req))
  if (input instanceof NextResponse) return input
  return siteJson({ ok: true, ...repo.createEmbedSite(input) })
}
