import { randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// Ticket 85b795cf: an agent working with curl filed a task through /api/ingest, the executor brought it to
// needs_review, and the filer could not accept it — the ticket was born without a filer and every REST call was
// judged as the board itself. This walks the ticket's own acceptance list over real HTTP:
//   A files through REST naming itself → creator = A; B takes it to needs_review; B cannot accept; an unnamed
//   call cannot accept and is told how to name itself; A accepts; the owner can still accept anything; an
//   unsigned extension capture is a guest.
// Both ways of naming yourself are exercised: the body field and the X-TH-Agent header.
//
//   Set TH_E2E_DIRECT=1 to run the same requests against source handlers without a Next build or TCP listener.
const here = path.dirname(fileURLToPath(import.meta.url))
const webDir = path.resolve(here, '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'th-restid-'))
const dbFile = path.join(tmp, 'th.db')
const PORT = 4900 + Math.floor(Math.random() * 200)
const BASE = `http://127.0.0.1:${PORT}`
const DELEGATE_KEY = randomBytes(32).toString('hex')
const direct = process.env.TH_E2E_DIRECT === '1'
process.env.OWNER_DELEGATE_KEY = DELEGATE_KEY
process.env.UPLOAD_DIR = path.join(tmp, 'uploads')

process.env.SQLITE_FILE = dbFile
const { repo } = await import('@th/db')
const board = repo.createProject('photoking agents')
repo.upsertAgent({ handle: 'web-filer', title: 'Постановщик', role: 'Ставит задачи исполнителю и принимает работу.' })
repo.upsertAgent({ handle: 'web-doer', title: 'Исполнитель', role: 'Делает задачи и сдаёт на проверку.' })

let child: ChildProcess | null = null
let failed = 0
const results: string[] = []
async function check(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn()
    results.push(`✓ ${name}`)
  } catch (e) {
    failed++
    results.push(`✗ ${name}\n    ${String((e as Error).message ?? e).split('\n').join('\n    ')}`)
  }
}

type Answer = { status: number; body: Record<string, any> }
const send = async (method: string, p: string, body: unknown, headers: Record<string, string> = {}): Promise<Answer> => {
  const req = new Request(BASE + p, { method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
  const res = !direct ? await fetch(req) : method === 'POST'
    ? await (await import('../app/api/ingest/route')).POST(req)
    : await (await import('../app/api/reports/[id]/route')).PATCH(req, { params: Promise.resolve({ id: new URL(req.url).pathname.split('/').pop()! }) })
  return { status: res.status, body: (await res.json()) as Record<string, any> }
}
const report = (id: string | undefined) => `/api/reports/${id}?projectKey=${board.readKey}`
const work = {
  comment: 'Сделано: правка в шаблоне.',
  verifyUrl: 'https://example.com/screen',
  verifySteps: ['Открыть экран', 'Нажать кнопку'],
  evidence: 'тест прошёл',
}

try {
  if (!direct) {
    child = spawn(process.execPath, [path.join(webDir, 'node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(PORT)], {
      cwd: webDir,
      env: { ...process.env, SQLITE_FILE: dbFile, UPLOAD_DIR: path.join(tmp, 'uploads'), OWNER_DELEGATE_KEY: DELEGATE_KEY },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stderr?.on('data', (d: Buffer) => process.stderr.write(`[next] ${d}`))
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(`${BASE}/api/agents?projectKey=${board.readKey}`)).status < 500) break
      } catch {
        // not listening yet
      }
      await new Promise((r) => setTimeout(r, 500))
    }
  }

  const ids: Record<string, string> = {}
  const fileFor = async (label: string, naming: 'body' | 'header') => {
    const body: Record<string, unknown> = { ingestKey: board.ingestKey, note: `задача ${label}`, assignee: 'web-doer' }
    const headers: Record<string, string> = {}
    if (naming === 'body') body.creator = 'web-filer'
    else headers['x-th-agent'] = 'web-filer'
    const r = await send('POST', '/api/ingest', body, headers)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(r.body.creator, 'web-filer', 'the filer is the agent that named itself')
    assert.equal(repo.getReport(r.body.id)!.via, null, 'an agent filing through REST is not the extension')
    ids[label] = r.body.id
  }
  const toReview = async (label: string, naming: 'body' | 'header') => {
    const named: Record<string, string> = naming === 'body' ? { agent: 'web-doer' } : {}
    const h: Record<string, string> = naming === 'header' ? { 'x-th-agent': 'web-doer' } : {}
    let r = await send('PATCH', report(ids[label]), { status: 'taken', ...named }, h)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    r = await send('PATCH', report(ids[label]), { status: 'needs_review', ...work, ...named }, h)
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(r.body.agent, 'web-doer')
  }

  await check('1 A files through REST, naming itself in the body → creator = A', () => fileFor('body', 'body'))
  await check('2 A files through REST, naming itself with X-TH-Agent → creator = A', () => fileFor('header', 'header'))
  await check('3 B takes both to needs_review (body field and header)', async () => {
    await toReview('body', 'body')
    await toReview('header', 'header')
  })
  await check('4 B names itself and tries to accept → not_your_call', async () => {
    const r = await send('PATCH', report(ids.body), { status: 'verified', agent: 'web-doer' })
    assert.equal(r.status, 400)
    assert.equal(r.body.error, 'not_your_call')
    assert.ok(!/did not name yourself/.test(r.body.message), 'B did name itself — no hint')
  })
  await check('5 an unnamed call cannot accept and is told how to name itself', async () => {
    const r = await send('PATCH', report(ids.body), { status: 'verified' })
    assert.equal(r.body.error, 'not_your_call')
    assert.match(r.body.message, /did not name yourself.*x-th-agent/s)
  })
  await check('6 A accepts, naming itself in the body → verified', async () => {
    const r = await send('PATCH', report(ids.body), { status: 'verified', agent: 'web-filer' })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(r.body.status, 'verified')
  })
  await check('7 A accepts, naming itself with X-TH-Agent → verified', async () => {
    const r = await send('PATCH', report(ids.header), { status: 'verified' }, { 'x-th-agent': 'web-filer' })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(r.body.status, 'verified')
  })
  await check('8 the body wins over the header when both are sent', async () => {
    await fileFor('both', 'body')
    await toReview('both', 'body')
    const r = await send('PATCH', report(ids.both), { status: 'verified', agent: 'web-doer' }, { 'x-th-agent': 'web-filer' })
    assert.equal(r.body.error, 'not_your_call')
  })
  await check('9 the owner (hub delegate) accepts any ticket → verified', async () => {
    const r = await send('PATCH', report(ids.both), { status: 'verified' }, { 'x-th-owner-delegate': DELEGATE_KEY })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(r.body.status, 'verified')
  })
  await check('10 an anonymous key files as a guest, channel kept', async () => {
    const r = await send('POST', '/api/ingest', { ingestKey: board.ingestKey, note: 'снимок', reporter: 'Ihor' })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(r.body.creator, `guest:${board.name}`)
    assert.equal(repo.getReport(r.body.id)!.reporterTrust, 'unknown')
    assert.equal(repo.getReport(r.body.id)!.via, 'extension')
  })
  await check('11 the ingest preflight allows the X-TH-Agent header', async () => {
    const res = direct ? (await import('../app/api/ingest/route')).OPTIONS() : await fetch(`${BASE}/api/ingest`, { method: 'OPTIONS' })
    assert.match(res.headers.get('access-control-allow-headers') ?? '', /x-th-agent/)
  })
} finally {
  child?.kill()
  if (direct) fs.rmSync(tmp, { recursive: true, force: true })
}

console.log('')
for (const line of results) console.log(line)
console.log('')
if (failed) {
  console.error(`=== ${failed} check(s) FAILED ===`)
  process.exit(1)
}
console.log('=== every REST identity check passed ===')
process.exit(0)
