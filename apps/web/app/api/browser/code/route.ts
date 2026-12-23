import { NextResponse } from 'next/server'
import { repo } from '@th/db'
import { readJson } from '../../../../lib/readBody'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const headers = { 'Cache-Control': 'no-store' }
const failure = (status: number, error: string) => NextResponse.json({ ok: false, error }, { status, headers })
const statuses = { unknown_user: 404, not_your_user: 403, inactive_user: 409 }

// Next's automatic OPTIONS and 405 responses would omit Cache-Control.
const allowed = { ...headers, Allow: 'GET, HEAD, POST, OPTIONS' }
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: allowed })
}
export function PUT() {
  return new NextResponse(null, { status: 405, headers: allowed })
}
export const PATCH = PUT
export const DELETE = PUT

function authorize(req: Request) {
  const key = req.headers.get('x-ingest-key')
  if (!key) return failure(401, 'unauthorized')
  const project = key.startsWith('thr_') ? null : repo.getProjectByKey(key)
  if (!project) return failure(403, 'bad_project_key')
  return { id: project.id, name: project.name }
}

export function GET(req: Request) {
  const project = authorize(req)
  if (project instanceof Response) return project
  return NextResponse.json({ ok: true, project, users: repo.listBrowserUsersOfProject(project.id) }, { headers })
}

export async function POST(req: Request) {
  const project = authorize(req)
  if (project instanceof Response) return project
  const body = await readJson(req, 4096)
  if (typeof body === 'string') return failure(body === 'too_large' ? 413 : 400, body)

  let userId = typeof body.userId === 'string' ? body.userId.trim() : ''
  if (!userId) {
    const name = typeof body.name === 'string' ? body.name.trim().toLowerCase() : ''
    if (!name) return failure(400, 'user_required')
    const matches = repo.listBrowserUsersOfProject(project.id).filter((u) => u.name.toLowerCase() === name)
    if (matches.length > 1) return failure(409, 'ambiguous_name')
    if (!matches[0]) return failure(404, 'unknown_user')
    userId = matches[0].id
  }
  const result = repo.issueBrowserCode(project.id, userId)
  return result.ok ? NextResponse.json(result, { headers }) : failure(statuses[result.error], result.error)
}
