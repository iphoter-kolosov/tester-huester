import { NextResponse } from 'next/server'
import { repo, checkAssignee, checkHandover, resolveSpeaker, IDENTITY_EXTENSION, IDENTITY_OWNER } from '@th/db'
import { ingestCore } from '@/lib/ingestCore'
import { declaredAgent, AGENT_HEADER } from '@/lib/agentHeader'
import { BROWSER_HEADER } from '@/lib/browserAuth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// The extension posts from a content script running on ANY origin, so this endpoint is CORS-open and
// answers the preflight. Auth is the project's ingest key, not the origin.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': `content-type, x-ingest-key, ${AGENT_HEADER}, ${BROWSER_HEADER}`,
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS })
}

export async function POST(req: Request) {
  let body: Record<string, unknown>
  try {
    body = await req.json()
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new TypeError('bad_json')
  } catch {
    return NextResponse.json({ ok: false, error: 'bad_json' }, { status: 400, headers: CORS })
  }

  // A PAIRED browser (a tester the owner let in, see /browsers) authenticates with its own token and may only reach
  // the projects the owner ticked for it — whatever project the payload asks for. A token that no longer works is
  // refused outright rather than falling back to the ingest key: the owner switched that browser off on purpose.
  const browserToken = String(body.browserToken || req.headers.get(BROWSER_HEADER) || '')
  const browser = browserToken ? repo.browserUserByToken(browserToken) : null
  if (browserToken && !browser) {
    return NextResponse.json({ ok: false, error: 'browser_revoked', message: 'Этот браузер отключён на доске. Попросите новый код подключения.' }, { status: 401, headers: CORS })
  }
  let targetProjectId: string
  if (browser) {
    if (!browser.projects.length) {
      return NextResponse.json({ ok: false, error: 'no_projects', message: 'Для этого браузера не выбран ни один проект.' }, { status: 403, headers: CORS })
    }
    const asked = typeof body.proj === 'string' ? body.proj : typeof body.projectId === 'string' ? body.projectId : ''
    targetProjectId = browser.projects.includes(asked) ? asked : browser.projects[0]!
  } else {
    const key = String(body.ingestKey || req.headers.get('x-ingest-key') || '')
    if (!key) return NextResponse.json({ ok: false, error: 'no_key' }, { status: 401, headers: CORS })
    const proj = repo.getProjectByKey(key)
    if (!proj) return NextResponse.json({ ok: false, error: 'bad_key' }, { status: 401, headers: CORS })
    // MCP explicitly sends projectId to catch a mismatched pair of read and ingest keys. Check both
    // spellings even when a client supplies both, so one can never hide a conflicting destination.
    if ([body.proj, body.projectId].some((id) => id != null && id !== proj.id)) {
      return NextResponse.json({ ok: false, error: 'wrong_project' }, { status: 403, headers: CORS })
    }
    targetProjectId = proj.id
  }

  // WHO filed this, as a structured identity, and who it is FOR. An agent filing a ticket for another agent
  // declares both. A capture that declares no filer is the OWNER's — he is the one holding the extension and
  // pressing the button, so he is recorded as the filer, which is what lets him VERIFY his own ticket (only the
  // filer or the owner may). The channel it came through is not lost: `via` below records the extension. The old
  // fallback made the filer 'extension', an identity nobody can act as, which is why owner captures sat unclosable.
  const filer = resolveSpeaker(declaredAgent(body.creator, req), IDENTITY_OWNER)
  const creator = filer.identity
  // Registered before the address is judged, so an agent filing its first task is already on the roster and may
  // address the ticket back to itself.
  if (filer.rosterHandle) repo.touchAgent(filer.rosterHandle, targetProjectId)

  // Refused rather than dropped, and refused HERE — before any screenshot, video or replay is written to storage,
  // so a misaddressed task costs nothing. This is the moment an agent is actually asking "who is there to take
  // this", and answering it with the roster is what turns addressing from a field nobody filled into a habit.
  const roster = repo.listAgents()
  const addressed = checkAssignee(body.assignee, roster)
  if (!addressed.ok) return NextResponse.json({ ok: false, ...addressed.err }, { status: 400, headers: CORS })
  const assignee = addressed.assignee
  // Filing work FOR somebody costs a declared role, for the same reason and at the same moment: the executor sends
  // its questions and its finished report back to whoever filed this, so the filer has to be an agent the board can
  // look up. A capture that addresses nobody — the extension's entire traffic — hands work to no one and is untouched.
  const handover = checkHandover(creator, assignee, roster)
  if (!handover.ok) return NextResponse.json({ ok: false, ...handover.err }, { status: 400, headers: CORS })

  return ingestCore(body, {
    projectId: targetProjectId,
    creator,
    assignee,
    via: filer.rosterHandle ? null : IDENTITY_EXTENSION,
    reporter: browser ? browser.name : typeof body.reporter === 'string' ? body.reporter.slice(0, 200) : null,
    browserUser: browser?.id,
    trust: browser ? 'tester' : 'staff',
    session: typeof body.session === 'string' ? body.session.trim() || null : null,
  }, CORS)
}
