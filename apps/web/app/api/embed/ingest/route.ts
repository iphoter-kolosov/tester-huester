import { NextResponse } from 'next/server'
import { repo, type EmbedSite } from '@th/db'
import { CLOCK_SKEW_SEC, verifyPassToken } from '@th/embed'
import { ingestCore } from '@/lib/ingestCore'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const MAX_BYTES = 12 * 1024 * 1024

function cors(origin: string | null): Headers {
  const headers = new Headers({ Vary: 'Origin' })
  // Preflight carries no pass. POST still checks the origin against the specific signed site.
  if (origin && repo.embedOriginAllowed(origin)) {
    headers.set('Access-Control-Allow-Origin', origin)
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS')
    headers.set('Access-Control-Allow-Headers', 'authorization, content-type')
  }
  return headers
}

export function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: cors(req.headers.get('origin')) })
}

// Content-Length may be missing on streamed requests. Count bytes before decoding any JSON.
async function readBody(req: Request): Promise<Record<string, unknown> | 'too_large' | 'bad_json'> {
  if (Number(req.headers.get('content-length')) > MAX_BYTES) return 'too_large'
  if (!req.body) return 'bad_json'
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_BYTES) {
        void reader.cancel()
        return 'too_large'
      }
      chunks.push(value)
    }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return body && typeof body === 'object' && !Array.isArray(body) ? body : 'bad_json'
  } catch {
    return 'bad_json'
  } finally {
    reader.releaseLock()
  }
}

export async function POST(req: Request) {
  const origin = req.headers.get('origin')
  const headers = cors(origin)
  const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status, headers })
  const token = /^Bearer ([^\s]+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  if (!token) return fail(401, 'malformed')
  const lookup: { site?: EmbedSite | null } = {}
  const verified = verifyPassToken(token, (id) => {
    const row = repo.getEmbedSiteForVerify(id)
    lookup.site = row
    return row?.secret
  })
  if (!verified.ok) return fail(401, verified.error)
  const { site } = lookup
  if (!site || site.revokedAt !== null) return fail(403, 'site_revoked')
  if (!origin || !site.origins.includes(origin)) return fail(403, 'bad_origin')
  const { claims } = verified
  // Keep the nonce for the full acceptance window, including the clock-skew grace period.
  if (!repo.claimJti(claims.jti, site.id, claims.exp + CLOCK_SKEW_SEC)) return fail(409, 'replayed')
  const body = await readBody(req)
  if (body === 'too_large') return fail(413, body)
  if (body === 'bad_json') return fail(400, body)

  const projects = site.projects.filter((id) => !claims.projects || claims.projects.includes(id))
  const asked = body.proj ?? body.projectId
  const projectId = typeof asked === 'string' && projects.includes(asked) ? asked : projects[0]
  if (!projectId || !repo.getProjectById(projectId)) return fail(403, 'no_projects')

  // Only still captures are part of Embed. In particular a site cannot feed a compressed replay to gunzip.
  const { note, screenshot, attachments, pageUrl, viewport, userAgent, context } = body
  return ingestCore({ note, screenshot, attachments, pageUrl, viewport, userAgent, context }, {
    projectId,
    creator: `site:${site.id}/${claims.sub}`,
    reporter: claims.name ?? null,
    via: 'embed',
    trust: claims.trust,
    embedProjects: projects,
  }, headers)
}
