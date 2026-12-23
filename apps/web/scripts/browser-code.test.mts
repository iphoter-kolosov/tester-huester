import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Vitest, or the same tsx --test runner as embed-submit.test.mts in a stock checkout.
const runner = await import(process.env.VITEST ? 'vitest' : 'node:test')
const { test } = runner
const afterAll = runner.afterAll ?? runner.after
const parent = fileURLToPath(new URL('../.data/', import.meta.url))
mkdirSync(parent, { recursive: true })
const dir = mkdtempSync(join(parent, 'browser-code-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
process.env.SQLITE_FILE = join(dir, 'board.db')
const { repo } = await import('@th/db')
const { GET, POST, OPTIONS, PUT, PATCH, DELETE } = await import('../app/api/browser/code/route')

test('a project can replace a code, list its status and pair exactly once', () => {
  const project = repo.createProject('Alpha')
  const other = repo.createProject('Beta')
  const user = repo.createBrowserUser('Тестер', [other.id, project.id])
  repo.createBrowserUser('Другой', [other.id])
  const issued = repo.issueBrowserCode(project.id, user.id)
  assert.ok(issued.ok)
  assert.deepEqual(issued.user, { id: user.id, name: user.name })
  assert.equal(issued.code.length, 8)
  assert.ok(Math.abs(issued.expires - Date.now() - 86_400_000) < 60_000)
  assert.ok(issued.code !== user.pairCode)
  assert.ok(!repo.pairBrowser(user.pairCode!, null))
  const row = { ...issued.user, active: true, browsers: 0, codeLive: true, codeExpires: issued.expires }
  assert.deepEqual(repo.listBrowserUsersOfProject(project.id), [row])
  assert.ok(repo.pairBrowser(issued.code, 'Chrome'))
  assert.ok(!repo.pairBrowser(issued.code, 'Brave'))
  assert.deepEqual(repo.listBrowserUsersOfProject(project.id), [{ ...row, browsers: 1, codeLive: false, codeExpires: null }])
})

test('refused requests leave the pending code alone', () => {
  const project = repo.createProject('Gamma')
  const user = repo.createBrowserUser('Тестер', [project.id])
  assert.deepEqual(repo.issueBrowserCode(project.id, 'missing'), { ok: false, error: 'unknown_user' })
  assert.deepEqual(repo.issueBrowserCode(repo.createProject('Delta').id, user.id), { ok: false, error: 'not_your_user' })
  repo.updateBrowserUser(user.id, { active: false })
  assert.deepEqual(repo.issueBrowserCode(project.id, user.id), { ok: false, error: 'inactive_user' })
  assert.ok(repo.getBrowserUser(user.id)?.pairCode === user.pairCode)
  assert.equal(repo.listBrowserUsersOfProject(project.id)[0]?.codeLive, false)
})

async function request(key: string, status: number, body?: object) {
  const req = new Request('http://localhost/api/browser/code', {
    method: body ? 'POST' : 'GET',
    headers: key ? { 'x-ingest-key': key } : {},
    body: JSON.stringify(body),
  })
  const res = body ? await POST(req) : GET(req)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.equal(res.status, status)
  return res.json()
}

test('GET and POST require a project write key and enforce project scope', async () => {
  const project = repo.createProject('Board')
  const other = repo.createProject('Elsewhere')
  const user = repo.createBrowserUser('Мария', [other.id])
  for (const body of [undefined, { userId: user.id }]) {
    assert.equal((await request('', 401, body)).error, 'unauthorized')
    assert.equal((await request(project.readKey, 403, body)).error, 'bad_project_key')
    assert.equal((await request('invalid', 403, body)).error, 'bad_project_key')
  }
  const key = project.ingestKey
  assert.deepEqual(await request(key, 200), { ok: true, project: { id: project.id, name: project.name }, users: [] })
  assert.equal((await request(key, 403, { userId: user.id })).error, 'not_your_user')
  assert.equal((await request(key, 404, { name: user.name })).error, 'unknown_user')
  assert.equal((await request(key, 404, { userId: 'missing' })).error, 'unknown_user')
  assert.ok(repo.getBrowserUser(user.id)?.pairCode === user.pairCode)
})

test('only the header authenticates a request, and even errors are non-cacheable', async () => {
  const { ingestKey } = repo.createProject('Header')
  const url = 'http://localhost/api/browser/code'
  const inBody = await POST(new Request(url, { method: 'POST', body: JSON.stringify({ ingestKey }) }))
  const invalid = await POST(new Request(url, { method: 'POST', headers: { 'x-ingest-key': ingestKey }, body: '[' }))
  const responses = [inBody, invalid, OPTIONS(), PUT(), PATCH(), DELETE()]
  assert.deepEqual(responses.map((r) => r.status), [401, 400, 204, 405, 405, 405])
  for (const response of responses) assert.equal(response.headers.get('cache-control'), 'no-store')
})

test('POST resolves exact names within the project, including Cyrillic, and accepts ids for duplicates', async () => {
  const { id, ingestKey } = repo.createProject('Names')
  const user = repo.createBrowserUser('Аня', [id])
  repo.createBrowserUser('АНЯ', [repo.createProject('Separate').id])
  assert.equal((await request(ingestKey, 404, { name: 'Ан' })).error, 'unknown_user')
  const result = await request(ingestKey, 200, { name: 'анЯ' })
  assert.equal(result.ok, true)
  assert.deepEqual(result.user, { id: user.id, name: user.name })
  assert.ok(result.code === repo.getBrowserUser(user.id)?.pairCode)
  assert.deepEqual((await request(ingestKey, 200)).users, [
    { ...result.user, active: true, browsers: 0, codeLive: true, codeExpires: result.expires },
  ])
  repo.createBrowserUser('АНЯ', [id])
  assert.equal((await request(ingestKey, 409, { name: 'Аня' })).error, 'ambiguous_name')
  const byId = await request(ingestKey, 200, { userId: user.id })
  assert.ok(repo.pairBrowser(byId.code, null))
  repo.updateBrowserUser(user.id, { active: false })
  assert.equal((await request(ingestKey, 409, { userId: user.id })).error, 'inactive_user')
})
