import { NextResponse } from 'next/server'
import { repo } from '@th/db'
import { claimEmbedPass } from '@/lib/embedAuth'
import { readJson } from '@/lib/readBody'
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

export async function POST(req: Request) {
  const origin = req.headers.get('origin')
  const headers = cors(origin)
  const fail = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status, headers })
  const pass = claimEmbedPass(req)
  if ('error' in pass) return fail(pass.status, pass.error)
  const { site, claims, projects } = pass
  const body = await readJson(req, MAX_BYTES)
  if (body === 'too_large') return fail(413, body)
  if (body === 'bad_json') return fail(400, body)

  const asked = body.proj ?? body.projectId
  const projectId = typeof asked === 'string' && projects.includes(asked) ? asked : projects[0]
  if (!projectId || !repo.getProjectById(projectId)) return fail(403, 'no_projects')

  // The pass covers this one request, including inline images. Never accept arbitrary URLs,
  // identity fields, or compressed rrweb data from the host page.
  const { note, type, screenshot, attachments, pageUrl, viewport, userAgent, context,
    videoUrl, videoSeconds, videoFrames, videoTrim } = body
  // The raw upload endpoint mints UUIDs. No external URL, path segment or query string may pass.
  if (body.video != null || (videoUrl != null && (typeof videoUrl !== 'string' ||
      !/^\/api\/asset\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(webm|mp4)$/.test(videoUrl)))) {
    return fail(400, 'bad_video')
  }
  const media = videoUrl ? { videoUrl, videoSeconds, videoFrames, videoTrim } : {}
  return ingestCore({ note, type, screenshot, attachments, pageUrl, viewport, userAgent, context, ...media }, {
    projectId,
    creator: `site:${site.id}/${claims.sub}`,
    reporter: claims.name ?? null,
    via: 'embed',
    trust: claims.trust,
    embedProjects: projects,
  }, headers)
}
