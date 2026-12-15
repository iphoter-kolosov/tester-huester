import { readJson } from '@/lib/readBody'
import { NextResponse } from 'next/server'
import { repo, checkAssignee, checkHandover, resolveSpeaker, IDENTITY_EXTENSION, IDENTITY_OWNER } from '@th/db'
import { ingestCore } from '@/lib/ingestCore'
import { declaredAgent, AGENT_HEADER } from '@/lib/agentHeader'
import { DELEGATE_HEADER, OWNER_HEADER, ownerProof } from '@/lib/ownerProof'
import { BROWSER_HEADER } from '@/lib/browserAuth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Capture clients can run on any origin. Credentials determine the author and project.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': `content-type, x-ingest-key, ${AGENT_HEADER}, ${BROWSER_HEADER}, ${OWNER_HEADER}, ${DELEGATE_HEADER}`,
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS })
}

export async function POST(req: Request) {
  // MV3 caps a single capture message at 64 MiB. Count chunked input before JSON decoding too.
  const body = await readJson(req, 64 * 1024 * 1024)
  if (typeof body === 'string') {
    return NextResponse.json({ ok: false, error: body }, { status: body === 'too_large' ? 413 : 400, headers: CORS })
  }

  const proof = ownerProof(req, body, true)
  if ('error' in proof) return NextResponse.json({ ok: false, error: proof.error }, { status: proof.status, headers: CORS })

  // A PAIRED browser (a tester the owner let in, see /browsers) authenticates with its own token and may only reach
  // the projects the owner ticked for it — whatever project the payload asks for. A token that no longer works is
  // refused outright rather than falling back to the ingest key: the owner switched that browser off on purpose.
  const browserToken = String(body.browserToken || req.headers.get(BROWSER_HEADER) || '')
  const browser = browserToken ? repo.browserUserByToken(browserToken) : null
  if (browserToken && !browser) {
    return NextResponse.json({ ok: false, error: 'browser_revoked', message: 'Этот браузер отключён на доске. Попросите новый код подключения.' }, { status: 401, headers: CORS })
  }
  let targetProjectId: string
  let guest = ''
  if (browser) {
    if (!browser.projects.length) {
      return NextResponse.json({ ok: false, error: 'no_projects', message: 'Для этого браузера не выбран ни один проект.' }, { status: 403, headers: CORS })
    }
    const asked = typeof body.proj === 'string' ? body.proj : typeof body.projectId === 'string' ? body.projectId : ''
    targetProjectId = browser.projects.includes(asked) ? asked : browser.projects[0]!
  } else if (proof.owner && !body.ingestKey && !req.headers.get('x-ingest-key')) {
    // An owner can connect without a project key. Use the first board as the default inbox.
    const asked = body.proj ?? body.projectId
    const project = typeof asked === 'string' && asked ? repo.getProjectById(asked) : repo.listProjects()[0]
    if (!project) return NextResponse.json({ ok: false, error: 'no_projects' }, { status: 403, headers: CORS })
    targetProjectId = project.id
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
    guest = `guest:${proj.name}`
  }

  // A paired browser cannot choose an agent identity. A key alone never authenticates the owner.
  const filer = resolveSpeaker(declaredAgent(body.creator || body.agent, req), guest)
  const creator = proof.owner ? IDENTITY_OWNER : browser ? `browser:${browser.id}` : filer.identity
  const handle = proof.owner ? IDENTITY_OWNER : browser ? null : filer.rosterHandle
  if (handle) repo.touchAgent(handle, targetProjectId)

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
    via: !browser && filer.rosterHandle ? null : IDENTITY_EXTENSION,
    reporter: browser ? browser.name : typeof body.reporter === 'string' ? body.reporter.slice(0, 200) : null,
    browserUser: browser?.id,
    trust: proof.owner ? 'owner' : browser ? 'tester' : 'unknown',
    session: typeof body.session === 'string' ? body.session.trim() || null : null,
  }, CORS)
}
