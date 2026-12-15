import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { mintPassToken } from '@th/embed/server'
import { sendReport } from '../../../packages/embed/src/widget/passClient'

// Exercise the widget client against the real Next handler without requiring a listening socket.
test('retry once on a rejected pass, never duplicate a stored report', async (t) => {
  const parent = fileURLToPath(new URL('../.data/', import.meta.url))
  mkdirSync(parent, { recursive: true })
  const dir = mkdtempSync(join(parent, 'embed-submit-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  process.env.SQLITE_FILE = join(dir, 'board.db')
  process.env.UPLOAD_DIR = join(dir, 'uploads')
  const { repo } = await import('@th/db')
  const { POST } = await import('../app/api/embed/ingest/route')
  const origin = 'https://shop.example'
  const project = repo.createProject('Shop')
  const other = repo.createProject('Other')
  const { site, secret } = repo.createEmbedSite({ name: 'Shop', origins: [origin], projects: [project.id] })
  const mint = (key: string, projects?: string[]) => mintPassToken(key, { site: site.id, sub: 'staff-1', trust: 'staff', projects })
  const stale = mint(secret)
  const current = repo.rotateEmbedSecret(site.id)!
  const valid = () => mint(current)
  const denied = () => mint(current, [other.id])
  const statuses: number[] = []
  const submit = (body: object, issue: () => string) => sendReport(async (url, init) => {
    const req = new Request(url, init)
    req.headers.set('origin', origin)
    const result = await POST(req)
    statuses.push(result.status)
    return result
  }, 'https://board.example/api/embed/ingest', body, async () => issue())

  const used = valid()
  const id = await submit({ note: 'First report' }, () => used)
  assert.equal(id, repo.listReports()[0]!.shortId)
  for (const [status, token] of [[401, stale], [403, denied()], [409, used]] as const) {
    statuses.length = 0
    const before = repo.listReports().length
    const note = 'Retry ' + status
    const shortId = await submit({ note }, () => statuses.length ? valid() : token)
    assert.deepEqual(statuses, [status, 200])
    const rows = repo.listReports()
    assert.equal(rows.length, before + 1)
    const row = rows.find((r) => r.shortId === shortId)!
    assert.equal(row.note, note)
    assert.equal(row.via, 'embed')
    assert.equal(row.trust, 'staff')
  }
  statuses.length = 0
  await assert.rejects(submit({ note: 'Not allowed' }, denied), /no_projects/)
  assert.deepEqual(statuses, [403, 403])
  statuses.length = 0
  await assert.rejects(submit({}, valid), /empty/)
  assert.deepEqual(statuses, [400])
  assert.equal(repo.listReports().length, 4)
})
