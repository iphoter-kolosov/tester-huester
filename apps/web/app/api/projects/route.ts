import { NextResponse } from 'next/server'
import { repo, IDENTITY_EXTENSION, type Project } from '@th/db'
import { BROWSER_HEADER } from '@/lib/browserAuth'
import { isAuthed } from '@/lib/auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': `content-type, x-ingest-key, ${BROWSER_HEADER}`,
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS })
}

// Keep browser order (first board is the default). A revoked browser cannot fall back to a key.
export function GET(req: Request) {
  const params = new URL(req.url).searchParams
  const token = req.headers.get(BROWSER_HEADER) || params.get('browser') || params.get('browserToken')
  const rows: Project[] = []
  if (token) {
    const browser = repo.browserUserByToken(token)
    if (!browser) return NextResponse.json({ ok: false, error: 'browser_revoked' }, { status: 401, headers: CORS })
    for (const id of browser.projects) {
      const project = repo.getProjectById(id)
      if (project) rows.push(project)
    }
  } else {
    const key = req.headers.get('x-ingest-key') || params.get('ingestKey')
    const project = key && repo.getProjectByKey(key)
    if (!project) return NextResponse.json({ ok: false, error: 'bad_key' }, { status: 401, headers: CORS })
    rows.push(project)
  }

  const roster = repo.listAgents({ activeOnly: true }).filter((a) =>
    a.handle !== IDENTITY_EXTENSION && rows.some((p) => a.boards.includes(p.id)))
  const agents = roster.map(({ handle, title, role }) => ({ handle, title, role }))
  const projects = rows.map(({ id, name }) => {
    const members = roster.filter((a) => a.boards.includes(id)).map((a) => a.handle)
    return { id, name, assignable: members, onBoard: members }
  })
  return NextResponse.json({ ok: true, projects, agents, defaultId: rows[0]?.id ?? null }, { headers: CORS })
}

/** Two boards whose names differ only by case or padding are one board to a human — matching that way is what
 *  makes this endpoint safe to run twice. */
const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * Create a board and hand back BOTH of its keys: `{ "name": "…" }` → `{ ok, created, project }`.
 *
 * Deliberately owner-cookie only, and deliberately NOT under the CORS block above: this is the one route in the
 * app that returns `readKey` and `ingestKey`, and until now those existed only inside a cookie-gated HTML page.
 * An ingest key must not be able to mint a board with fresh keys, so the extension's auth is not accepted here.
 * Sign in first with POST /api/session and send the th_auth cookie back.
 *
 * Idempotent by name, because the caller is a setup script that is expected to be re-run: an existing board is
 * returned as-is with `created: false` rather than silently duplicated under the same name — two boards with one
 * name is a trap the owner would only find later, when half the tickets are on the wrong one.
 */
export async function POST(req: Request) {
  if (!(await isAuthed())) {
    return NextResponse.json(
      {
        ok: false,
        error: 'unauthorized',
        message:
          'Creating a board mints its keys, so it is the owner\'s call: POST /api/session {"password": …} first and send the th_auth cookie back. An ingest or read key is not accepted here.',
      },
      { status: 401 },
    )
  }

  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ ok: false, error: 'bad_json', message: 'Send a JSON body: {"name": "<board name>"}.' }, { status: 400 })
  }

  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name) {
    return NextResponse.json(
      { ok: false, error: 'name_required', message: 'Send "name": how the board is called on the dashboard, e.g. "erental".' },
      { status: 400 },
    )
  }

  const existing = repo.listProjects().find((p) => sameName(p.name, name))
  const project: Project = existing ?? repo.createProject(name)
  return NextResponse.json({
    ok: true,
    created: !existing,
    project: { id: project.id, name: project.name, readKey: project.readKey, ingestKey: project.ingestKey },
  })
}
