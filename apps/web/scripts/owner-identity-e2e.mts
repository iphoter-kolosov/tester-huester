import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { NextRequest } from 'next/server.js'
import { mintPassToken } from '@th/embed/server'

// Same isolation as embed-e2e. Exercise real cookies, route handlers, SQLite rows and files.
const dir = mkdtempSync(join(tmpdir(), 'th-owner-'))
process.env.SQLITE_FILE = join(dir, 'board.db')
process.env.UPLOAD_DIR = join(dir, 'uploads')
const password = randomBytes(32).toString('hex')
const delegate = randomBytes(32).toString('hex')
const digestKey = randomBytes(32).toString('hex')
process.env.DASH_PASSWORD = password
process.env.OWNER_DELEGATE_KEY = delegate
process.env.TH_DIGEST_KEY = digestKey

const { repo } = await import('@th/db')
const session = await import('../app/api/session/route')
const tokens = await import('../app/api/extension/owner-token/route')
const ingest = await import('../app/api/ingest/route')
const reports = await import('../app/api/reports/route')
const report = await import('../app/api/reports/[id]/route')
const agents = await import('../app/api/agents/route')
const updates = await import('../app/api/updates/route')
const projects = await import('../app/api/projects/route')
const pair = await import('../app/api/browser/pair/route')
const image = await import('../app/api/upload/image/route')
const video = await import('../app/api/upload/video/route')
const digest = await import('../app/api/manager/digest/route')

const base = 'https://board.example/api/'
const extension = 'chrome-extension://' + 'a'.repeat(32)
const other = 'https://other.example'
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const request = (path: string, method: string, headers: Record<string, string> = {}, body?: object) =>
  new NextRequest(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
async function check(answer: Response | Promise<Response>, status = 200, error?: string) {
  const response = await answer
  assert.equal(response.status, status)
  const data = await response.json()
  if (error) assert.equal(data.error, error)
  return data
}

try {
  const a = repo.createProject('Alpha')
  const b = repo.createProject('Beta')
  const read = { 'x-project-key': a.readKey }
  const key = { 'x-ingest-key': a.ingestKey }
  const hub = { 'x-th-owner-delegate': delegate }
  const ownerPath = 'extension/owner-token'
  const login = await session.POST(request('session', 'POST', {}, { password }))
  const cookie = login.headers.get('set-cookie')?.split(';')[0]
  assert.ok(cookie)
  const auth = { cookie, origin: extension }
  await check(tokens.POST(request(ownerPath, 'POST', { origin: extension })), 401)
  await check(tokens.GET(request(ownerPath, 'GET')), 401)
  await check(tokens.DELETE(request(ownerPath, 'DELETE')), 401)
  await check(tokens.POST(request(ownerPath, 'POST', { cookie: cookie + 'a' })), 401)
  await check(tokens.POST(request(ownerPath, 'POST', { cookie, origin: other })), 403)
  const allowed = tokens.OPTIONS(request(ownerPath, 'OPTIONS', { origin: extension }))
  assert.equal(allowed.headers.get('access-control-allow-origin'), extension)
  assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true')
  assert.equal(tokens.OPTIONS(request(ownerPath, 'OPTIONS', { origin: other })).headers.has('access-control-allow-origin'), false)
  const created = await tokens.POST(request(ownerPath, 'POST', auth, { label: 'Office' }))
  assert.match(created.headers.get('cache-control') ?? '', /no-store/)
  const { token, label } = await check(created)
  assert.ok(/^tho_[A-Za-z0-9_-]{43}$/.test(token))
  assert.equal(label, 'Office')
  const list = async () => (await check(tokens.GET(request(ownerPath, 'GET', { cookie })))).tokens
  const devices = await list()
  assert.equal(devices.length, 1)
  assert.deepEqual(Object.keys(devices[0]).sort(), ['createdAt', 'id', 'label', 'lastUsedAt', 'revokedAt'])
  assert.equal(devices[0].lastUsedAt, null)
  console.log('✓ Signed login required, extension CORS and private token list')

  const capture = (body: object, headers: Record<string, string> = {}) =>
    ingest.POST(request('ingest', 'POST', headers, { note: 'Замечание', ...body }))
  const guest = await check(capture({ reporter: 'owner', reporterTrust: 'owner', via: 'embed', pageUrl: 'javascript:void(0)' }, key))
  assert.equal(guest.creator, 'guest:Alpha')
  const guestRow = repo.getReport(guest.id)!
  assert.equal(guestRow.reporterTrust, 'unknown')
  assert.equal(guestRow.pageUrl, null)
  assert.equal(guestRow.via, 'extension')
  const asOwner = await check(capture({ ownerToken: token, pageUrl: 'https://shop.example/cart' }))
  assert.equal(asOwner.creator, 'owner')
  assert.equal(repo.getReport(asOwner.id)?.projectId, a.id)
  assert.equal((await check(capture({}, { ...key, 'x-th-owner-token': token }))).creator, 'owner')
  assert.equal((await check(capture({ creator: 'owner' }, { ...key, ...hub }))).creator, 'owner')
  assert.equal((await check(capture({ agent: 'Hub' }, key))).creator, 'hub')
  assert.ok((await list())[0].lastUsedAt)
  const path = 'reports/' + asOwner.id
  const detail = await check(report.GET(request(path, 'GET', read), ctx(asOwner.id)))
  assert.equal(detail.report.reporterTrust, 'owner')
  assert.equal(detail.report.via, 'extension')
  assert.equal(detail.report.pageUrl, 'https://shop.example/cart')
  const all = await check(reports.GET(request('reports?projectKey=' + a.readKey, 'GET')))
  assert.equal(all.reports.find((r: { id: string }) => r.id === guest.id).reporterTrust, 'unknown')
  await check(reports.GET(request('reports?projectKey=' + a.readKey, 'GET', { 'x-project-key': 'invalid' })), 403)
  console.log('✓ Anonymous guest, owner token in body/header, delegate, named agent and both REST read paths')

  for (const body of [{ creator: ' O\u0000wner ' }, { agent: 'OWNER' }, { agent: 'hub', creator: 'owner' }]) {
    await check(capture(body, key), 403, 'owner_needs_proof')
    await check(report.PATCH(request(path, 'PATCH', read, { status: 'taken', ...body }), ctx(asOwner.id)), 403, 'owner_needs_proof')
    await check(agents.POST(request('agents', 'POST', read, body)), 403, 'owner_needs_proof')
    await check(updates.POST(request('updates', 'POST', read, { cursor: 9, ...body })), 403, 'owner_needs_proof')
  }
  await check(agents.POST(request('agents', 'POST', {}, { agent: 'owner' })), 403, 'owner_needs_proof')
  await check(report.PATCH(request(path, 'PATCH', {}, { agent: 'owner', status: 'taken' }), ctx(asOwner.id)), 403, 'owner_needs_proof')
  await check(agents.POST(request('agents', 'POST', { cookie }, { agent: 'owner' })))
  await check(report.PATCH(request(path, 'PATCH', { cookie }, { note: 'Правка владельца' }), ctx(asOwner.id)))
  assert.equal(repo.getReport(asOwner.id)?.note, 'Правка владельца')
  const self = { ...read, 'x-th-agent': 'owner' }
  await check(capture({ creator: 'other' }, { ...key, ...self }), 403, 'owner_needs_proof')
  await check(report.PATCH(request(path, 'PATCH', self, { status: 'taken' }), ctx(asOwner.id)), 403, 'owner_needs_proof')
  await check(agents.POST(request('agents', 'POST', self, {})), 403, 'owner_needs_proof')
  await check(updates.POST(request('updates', 'POST', self, { cursor: 9 })), 403, 'owner_needs_proof')
  await check(updates.POST(request('updates?agent=owner', 'POST', read, { cursor: 9 })), 403, 'owner_needs_proof')
  assert.equal(repo.getCursor(a.id, 'owner'), 0)
  await check(updates.POST(request('updates', 'POST', { ...self, ...hub }, { cursor: 1 })))
  assert.equal(repo.getCursor(a.id, 'owner'), 1)
  await check(capture({}, { ...key, 'x-th-owner-delegate': 'invalid' }), 403, 'bad_owner_delegate')
  console.log('✓ Self-declared owner denied before writes, delegated ack succeeds')

  const user = repo.createBrowserUser('QA', [b.id])
  const exchange = () => pair.POST(request('browser/pair', 'POST', {}, { code: user.pairCode }))
  const paired = await check(exchange())
  await check(exchange(), 401, 'bad_code')
  const browser = { 'x-th-browser': paired.token }
  const ticket = await check(capture({ browserToken: paired.token, agent: 'hub', projectId: a.id }))
  assert.equal(ticket.creator, 'browser:' + user.id)
  const row = repo.getReport(ticket.id)!
  assert.equal(row.reporterTrust, 'tester')
  assert.equal(row.via, 'extension')
  assert.equal(row.projectId, b.id)
  await check(capture({ creator: 'owner' }, browser), 403, 'owner_needs_proof')
  repo.upsertAgent({ handle: 'beta', board: b.id })
  const scope = async (headers: Record<string, string>) => check(projects.GET(request('projects', 'GET', headers)))
  const onlyA = await scope(key)
  assert.deepEqual(onlyA.projects.map((p: { id: string }) => p.id), [a.id])
  assert.ok(!JSON.stringify(onlyA).includes('beta'))
  const onlyB = await scope({ ...key, ...browser })
  assert.equal(onlyB.defaultId, b.id)
  assert.equal(onlyB.projects.length, 1)
  assert.deepEqual(onlyB.projects[0].assignable, ['beta'])
  assert.deepEqual(onlyB.agents.map((p: { handle: string }) => p.handle), ['beta'])
  console.log('✓ One-use browser code, tester identity, scoped projects and agent directory')

  const bytes = readFileSync(new URL('../public/extension/guide/ru/2-loaded.png', import.meta.url))
  const upload = (kind: 'image' | 'video', headers: Record<string, string>, body?: Uint8Array) =>
    (kind === 'image' ? image : video).POST(new Request(base + 'upload/' + kind, {
      method: 'POST', headers: { 'content-type': kind === 'image' ? 'image/png' : 'video/webm', ...headers },
      body: body && new Uint8Array(body),
    }))
  for (const kind of ['image', 'video'] as const) {
    await check(upload(kind, {}), 401)
    const limit = (kind === 'image' ? 12 : 40) * 1024 * 1024
    await check(upload(kind, { ...key, 'content-length': String(limit + 1) }), 413, 'too_large')
    await check(upload(kind, browser, new Uint8Array(limit + 1)), 413, 'too_large')
  }
  const { site, secret } = repo.createEmbedSite({ name: 'Site', origins: [other], projects: [a.id] })
  const pass = mintPassToken(secret, { site: site.id, sub: 'u', trust: 'tester' })
  const embed = { origin: other, authorization: 'Bearer ' + pass }
  for (const headers of [key, browser, { 'x-th-owner-token': token }, embed]) {
    const saved = await check(upload('image', headers, bytes))
    assert.ok(readFileSync(join(dir, 'uploads', basename(saved.url))).equals(bytes))
  }
  await check(upload('image', embed, bytes), 409, 'replayed')
  await check(capture({ replayGz: Buffer.alloc(4 * 1024 * 1024 + 1).toString('base64') }, key), 413)
  await check(capture({ replayGz: gzipSync(Buffer.alloc(32 * 1024 * 1024 + 1)).toString('base64') }, key), 413)
  const replay = await check(capture({ replayGz: gzipSync('[{},{}]').toString('base64'), pageUrl: '/relative' }, key))
  assert.ok(repo.getReport(replay.id)?.replayUrl)
  assert.equal(repo.getReport(replay.id)?.pageUrl, null)
  console.log('✓ Upload authentication and saved bytes, both size checks, gzip limits and absolute URL validation')

  const getDigest = (query: string, headers: Record<string, string> = {}) => digest.GET(request('manager/digest' + query, 'GET', headers))
  await check(getDigest(''), 401)
  await check(getDigest('', { 'x-th-digest-key': digestKey }))
  await check(getDigest('?key=' + digestKey))
  repo.setMeta('digest_header_since', String(Date.now() - 14 * 86_400_000))
  await check(getDigest('?key=' + digestKey), 401)
  await check(getDigest('', { cookie }))
  await check(tokens.DELETE(request(ownerPath + '?id=' + devices[0].id, 'DELETE', { cookie })))
  assert.ok((await list())[0].revokedAt)
  await check(capture({ ownerToken: token }, key), 401, 'owner_revoked')
  await check(upload('image', { ...key, 'x-th-owner-token': token }, bytes), 401, 'owner_revoked')
  console.log('✓ Digest grace period and revocation without fallback to a valid ingest key')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
