import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NextRequest } from 'next/server.js'
import { mintPassToken } from '@th/embed/server'

// Real Next handlers, cookies, SQLite and asset files. No running server, shared .next tree or dev DB.
const dir = mkdtempSync(join(tmpdir(), 'th-embed-'))
process.env.SQLITE_FILE = join(dir, 'board.db')
process.env.UPLOAD_DIR = join(dir, 'uploads')
const password = randomBytes(32).toString('hex')
const delegate = randomBytes(32).toString('hex')
process.env.DASH_PASSWORD = password
process.env.OWNER_DELEGATE_KEY = delegate

const { repo } = await import('@th/db')
const session = await import('../app/api/session/route')
const sites = await import('../app/api/embed/sites/route')
const one = await import('../app/api/embed/sites/[id]/route')
const embed = await import('../app/api/embed/ingest/route')
const ingest = await import('../app/api/ingest/route')
const reports = await import('../app/api/reports/route')
const report = await import('../app/api/reports/[id]/route')
const asset = await import('../app/api/asset/[name]/route')

const origin = 'https://store.example'
const board = 'https://board.example'
const endpoint = board + '/api/embed/ingest'
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const json = (body: object) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
async function check(res: Response, status = 200, error?: string) {
  assert.equal(res.status, status)
  const data = await res.json()
  if (error) assert.equal(data.error, error)
  else assert.equal(data.ok, true)
  return data
}

try {
  const a = repo.createProject('Alpha')
  const b = repo.createProject('Beta')
  const c = repo.createProject('Gamma')
  const login = await session.POST(new Request(board + '/api/session', json({ password })))
  const cookie = login.headers.get('set-cookie')?.split(';')[0]
  assert.ok(cookie)
  const ownerRequest = (method: string, id = '', body?: object, signed = true) => new NextRequest(
    board + '/api/embed/sites' + (id ? '/' + id : ''), {
      method, headers: { 'content-type': 'application/json', cookie: signed ? cookie : '' }, body: JSON.stringify(body),
    },
  )
  const input = { name: 'Store', origins: [origin], projects: [a.id, b.id] }
  await check(sites.GET(ownerRequest('GET', '', undefined, false)), 401, 'unauthorized')
  await check(await sites.POST(ownerRequest('POST', '', input, false)), 401, 'unauthorized')
  for (const invalid of [origin + '/path', 'https://*.example', 'null']) {
    await check(await sites.POST(ownerRequest('POST', '', { ...input, origins: [invalid] })), 400, 'bad_origin')
  }
  const created = await sites.POST(ownerRequest('POST', '', input))
  assert.match(created.headers.get('cache-control') ?? '', /no-store/)
  const { site, secret } = await check(created)
  assert.match(site.id, /^site_[a-z2-7]{16}$/)
  assert.ok(secret && !JSON.stringify(site).includes(secret))
  const id = site.id
  const get = () => one.GET(ownerRequest('GET', id), ctx(id))
  await check(await one.GET(ownerRequest('GET', id, undefined, false), ctx(id)), 401, 'unauthorized')
  await check(await one.PATCH(ownerRequest('PATCH', id, input, false), ctx(id)), 401, 'unauthorized')
  await check(await one.DELETE(ownerRequest('DELETE', id, undefined, false), ctx(id)), 401, 'unauthorized')
  for (const r of [sites.GET(ownerRequest('GET')), await get()]) {
    const data = await check(r)
    assert.ok(!JSON.stringify(data).includes(secret) && !/secret/i.test(JSON.stringify(data)))
  }
  await check(await one.PATCH(ownerRequest('PATCH', id, { projects: ['missing'] }), ctx(id)), 400, 'bad_projects')
  const edited = await check(await one.PATCH(ownerRequest('PATCH', id, { name: 'Store QA' }), ctx(id)))
  assert.equal(edited.site.name, 'Store QA')
  assert.deepEqual(edited.site.projects, input.projects)
  console.log('✓ Owner cookie, validation, creation, one-time reveal, GET and PATCH')

  const mint = (projects?: string[], key = secret) =>
    mintPassToken(key, { site: id, sub: 'User42', name: 'Éva', trust: 'customer', projects })
  const post = (token: string, body: object = {}, from = origin) => embed.POST(new Request(endpoint, {
    ...json({ note: 'Не открывается меню', ...body }),
    headers: {
      ...(from ? { origin: from } : {}), authorization: 'Bearer ' + token, 'content-type': 'application/json',
      'x-th-agent': 'owner', 'x-th-owner-delegate': delegate,
    },
  }))
  const options = (from: string) => embed.OPTIONS(new Request(endpoint, { method: 'OPTIONS', headers: { origin: from } }))
  assert.equal(options(origin).status, 204)
  assert.equal(options(origin).headers.get('access-control-allow-origin'), origin)
  assert.equal(options(origin).headers.get('access-control-allow-headers'), 'authorization, content-type')
  assert.equal(options(origin + '.evil').headers.has('access-control-allow-origin'), false)

  const image = readFileSync(new URL('../public/extension/guide/ru/2-loaded.png', import.meta.url))
  const screenshot = 'data:image/png;base64,' + image.toString('base64')
  const pass = mint()
  const response = await post(pass, {
    screenshot, attachments: [{ image: screenshot, caption: 'Меню' }], context: { env: { url: origin }, marks: [{ n: 1 }] },
    creator: 'owner', agent: 'owner', reporter: 'owner', trust: 'staff', via: 'extension', session: 'owner',
    assignee: 'owner', browserToken: 'invalid', ingestKey: b.ingestKey,
  })
  assert.equal(response.headers.get('access-control-allow-origin'), origin)
  const ticket = await check(response)
  const creator = 'site:' + id + '/User42'
  const row = repo.getReport(ticket.id)!
  assert.equal(row.creator, creator)
  assert.equal(row.trust, 'customer')
  assert.equal(row.reporter, 'Éva')
  assert.equal(row.via, 'embed')
  assert.equal(row.projectId, a.id)
  assert.equal(row.assignee, null)
  assert.equal(row.attachments.length, 1)
  assert.ok(row.screenshotUrl)
  const name = row.screenshotUrl.split('/').pop()!
  const file = await asset.GET(new Request(board + row.screenshotUrl), { params: Promise.resolve({ name }) })
  assert.equal(file.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), image)
  const event = repo.eventsSince(a.id, 0)[0]!
  assert.equal(event.actor, creator)
  assert.equal(event.session, null)
  const url = board + '/api/reports/' + ticket.id + '?projectKey=' + a.readKey
  const read = await check(await report.GET(new Request(url), ctx(ticket.id)))
  assert.equal(read.report.trust, 'customer')
  assert.equal(read.report.reporterTrust, 'customer')
  assert.equal(read.report.context.marks[0].n, 1)
  assert.deepEqual(read.browser.projects.map((p: { id: string }) => p.id), [a.id, b.id])
  const list = await check(await reports.GET(new Request(board + '/api/reports?projectKey=' + a.readKey)))
  assert.equal(list.reports[0].trust, 'customer')
  const move = (toProjectKey: string) => report.PATCH(new Request(url, { ...json({ toProjectKey }), method: 'PATCH' }), ctx(ticket.id))
  await check(await move(c.readKey), 403, 'browser_scope')
  await check(await move(b.readKey))
  assert.equal(repo.getReport(ticket.id)?.projectId, b.id)
  console.log('✓ Embed → SQLite, attachments, asset bytes, journal, REST trust, scoped hub move')

  await check(await post(pass), 409, 'replayed')
  const fresh = mint()
  await check(await post(fresh, {}, ''), 403, 'bad_origin')
  await check(await post(fresh, {}, origin + '.evil'), 403, 'bad_origin')
  const other = 'https://different.example'
  repo.createEmbedSite({ name: 'Other', origins: [other], projects: [a.id] })
  assert.equal(options(other).headers.get('access-control-allow-origin'), other)
  await check(await post(fresh, {}, other), 403, 'bad_origin')
  const results = await Promise.all([post(fresh), post(fresh)])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409])
  await check(await post(mint(undefined, randomBytes(32).toString('hex'))), 401, 'bad_sig')
  const expired = JSON.parse(Buffer.from(mint().split('.')[1]!, 'base64url').toString())
  expired.iat -= 1200
  expired.exp -= 1200
  const payload = 'v1.' + Buffer.from(JSON.stringify(expired)).toString('base64url')
  await check(await post(payload + '.' + createHmac('sha256', secret).update(payload).digest('base64url')), 401, 'expired')
  await check(await post(mint(), { note: 'я'.repeat(6 * 1024 * 1024) }), 413, 'too_large')
  await check(await embed.POST(new Request(endpoint, { method: 'POST', headers: {
    origin, authorization: 'Bearer ' + mint(), 'content-length': String(12 * 1024 * 1024 + 1),
  } })), 413, 'too_large')
  const ttl = Math.floor(Date.now() / 1000)
  assert.ok(repo.claimJti('old', id, ttl - 1))
  assert.ok(repo.claimJti('old', id, ttl + 60))
  assert.ok(!repo.claimJti('old', id, ttl + 60))
  console.log('✓ CORS, missing/foreign origin, replay race, signature, expiry, nonce cleanup, streamed 413')

  for (const [asked, allowed, expected] of [[c.id, undefined, a.id], [b.id, undefined, b.id], [b.id, [a.id], a.id], [a.id, [b.id], b.id]] as const) {
    const result = await check(await post(mint(allowed && [...allowed]), { proj: asked }))
    assert.equal(repo.getReport(result.id)?.projectId, expected)
  }
  await check(await post(mint([c.id])), 403, 'no_projects')
  const ordinary = (body: object) => ingest.POST(new Request(board + '/api/ingest', json({ ingestKey: a.ingestKey, note: 'Снимок', ...body })))
  for (const fields of [{ proj: b.id }, { projectId: b.id }, { projectId: a.id, proj: b.id }]) {
    await check(await ordinary(fields), 403, 'wrong_project')
  }
  const extension = repo.getReport((await check(await ordinary({ projectId: null, proj: null }))).id)!
  assert.equal(extension.trust, 'unknown')
  assert.equal(extension.creator, 'guest:Alpha')
  assert.equal(extension.via, 'extension')
  const agent = repo.getReport((await check(await ordinary({ projectId: a.id, creator: 'hub' }))).id)!
  assert.equal(agent.creator, 'hub')
  assert.equal(agent.trust, 'unknown')
  const user = repo.createBrowserUser('QA', [b.id])
  const paired = repo.pairBrowser(user.pairCode!, null)!
  const browser = repo.getReport((await check(await ordinary({ browserToken: paired.token, projectId: a.id }))).id)!
  assert.equal(browser.trust, 'tester')
  assert.equal(browser.projectId, b.id)
  assert.equal(repo.createReport({ projectId: a.id, note: 'legacy' }).trust, null)
  console.log('✓ Project restrictions, ingest keys, unpaired extension, MCP-style creator, paired browser, legacy null')

  const rotate = (signed: boolean) => one.POST(ownerRequest('POST', id, { op: 'rotate' }, signed), ctx(id))
  await check(await rotate(false), 401, 'unauthorized')
  const rotated = await check(await rotate(true))
  assert.ok(rotated.secret && rotated.secret !== secret)
  await check(await post(mint()), 401, 'bad_sig')
  await check(await post(mint(undefined, rotated.secret)))
  await check(await one.DELETE(ownerRequest('DELETE', id), ctx(id)))
  await check(await post(mint(undefined, rotated.secret)), 403, 'site_revoked')
  assert.equal(options(origin).headers.has('access-control-allow-origin'), false)
  assert.ok(!JSON.stringify(await check(await get())).includes(rotated.secret))
  console.log('✓ Rotation, old pass rejected, revocation, CORS removed')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
