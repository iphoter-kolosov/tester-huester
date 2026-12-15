// Paired browsers against a real database file: pairing, the token, the owner's project list, and switching off.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.SQLITE_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'th-browsers-')), 'th.db')
const { repo, normalizePairCode } = await import('./db.ts')

const a = repo.createProject('Поиск ресурсов')
const b = repo.createProject('photoking-web')

// Unknown project ids are dropped, order is kept: the first ticked board is the default.
const u = repo.createBrowserUser('Тестер', [a.id, 'nope', a.id])
assert.deepEqual(u.projects, [a.id])
assert.ok(u.pairCode && u.pairCode.length === 8, 'a fresh user gets a pairing code')

// Each browser needs a fresh code, even when both belong to the same person.
assert.equal(u.pairExpires! - u.createdAt, 86_400_000)
const code = u.pairCode!
assert.equal(normalizePairCode(code.slice(0, 4).toLowerCase() + '-' + code.slice(4)), code)
const one = repo.pairBrowser(code.slice(0, 4) + ' ' + code.slice(4), 'Chrome')!
assert.equal(one.user.pairCode, null)
assert.equal(repo.pairBrowser(code, 'Brave'), null)
const fresh = repo.updateBrowserUser(u.id, { newCode: true })!
const two = repo.pairBrowser(fresh.pairCode!, 'Brave')!
assert.ok(one.token.startsWith('thb_') && one.token !== two.token)
assert.equal(repo.getBrowserUser(u.id)!.browsers, 2)
assert.equal(repo.pairBrowser('AAAAAAAA', null), null)

// The token resolves to the user and their projects; the owner's later change is what the next capture sees.
assert.equal(repo.browserUserByToken(one.token)!.name, 'Тестер')
repo.updateBrowserUser(u.id, { projects: [b.id, a.id] })
assert.deepEqual(repo.browserUserByToken(one.token)!.projects, [b.id, a.id])

// A reissued code kills the old one but not the browsers already paired.
repo.updateBrowserUser(u.id, { newCode: true })
assert.equal(repo.pairBrowser(code, null), null)
assert.ok(repo.browserUserByToken(two.token))

// Switched off → no browser of this user can post; revoked → tokens gone for good.
repo.updateBrowserUser(u.id, { active: false })
assert.equal(repo.browserUserByToken(one.token), null)
repo.updateBrowserUser(u.id, { active: true, revokeBrowsers: true })
assert.equal(repo.browserUserByToken(one.token), null)
assert.equal(repo.getBrowserUser(u.id)!.browsers, 0)

// A report remembers which browser filed it.
const r = repo.createReport({ projectId: a.id, note: 'x', browserUser: u.id, reporter: 'Тестер' })
assert.equal(repo.getReport(r.id)!.browserUser, u.id)
assert.equal(repo.listBrowserUsers()[0]!.reports, 1)

assert.ok(repo.deleteBrowserUser(u.id))
console.log('browsers: ok')
