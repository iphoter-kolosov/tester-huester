import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { mintPassToken } from '../server'
import { matchesHotkey, readPass } from './passClient'
import { labels } from './labels'
import { drafts } from './storage'

test('the widget only activates on a current pass for its own site', () => {
  const token = mintPassToken(randomBytes(32).toString('hex'), { site: 'one', sub: 'Эва', trust: 'staff' })
  const pass = readPass(token, 'one')
  assert.equal(pass?.sub, 'Эва')
  assert.equal(readPass(token, 'other'), null)
  assert.equal(readPass(token, 'one', pass!.expires), null)
  for (const bad of [undefined, {}, '', 'v1.invalid', 'v1.%.1234']) assert.equal(readPass(bad, 'one'), null)
})
test('hotkey follows physical key on Cyrillic layout and supports custom combinations', () => {
  const key = { code: 'KeyY', key: 'Н', ctrlKey: true, shiftKey: true, altKey: false, metaKey: false } as KeyboardEvent
  assert.ok(matchesHotkey(key, 'ctrl+shift+y'))
  assert.ok(!matchesHotkey(key, 'ctrl+y'))
  assert.ok(!matchesHotkey(key, 'ctrl+shift+z'))
  assert.ok(matchesHotkey({ ...key, ctrlKey: false, altKey: true }, 'Alt+Shift+Y'))
  assert.equal(labels('hu-HU').send, 'Küldés')
  assert.equal(labels('ru').send, 'Отправить')
  assert.equal(labels('en-US').send, 'Send')
  assert.equal(labels('ru-RU').sent, 'Отправлено · №')
  assert.equal(labels('hu').sent, 'Elküldve · #')
  assert.equal(labels('en').sent, 'Sent · #')
})

test('all feedback controls and errors have translations', () => {
  const keys = Object.keys(labels('ru')).sort()
  for (const language of ['en', 'hu', 'ru']) {
    const t = labels(language)
    assert.deepEqual(Object.keys(t).sort(), keys)
    for (const message of Object.values(t)) assert.ok(message.trim())
    if (language !== 'ru') assert.doesNotMatch(Object.values(t).join(' '), /[а-яё]/i)
  }
})

test('without IndexedDB, a collapsed draft stays on this page and belongs only to its author', async () => {
  const scope = JSON.stringify(['site', 'staff-1'])
  const edit = { note: 'Правка перед Esc', open: true }
  const saved = drafts.saveDraft(scope, edit)
  await Promise.all([assert.rejects(saved, /indexedDB/), drafts.flushDrafts()])
  drafts.keepOnPage(scope, edit)
  assert.equal((await drafts.loadDraft(scope))?.note, edit.note)
  assert.equal((await drafts.loadDraft(scope))?.open, false)
  await assert.rejects(drafts.loadDraft(JSON.stringify(['site', 'staff-2'])), /indexedDB/)
  await assert.rejects(drafts.clearDraft(scope), /indexedDB/)
  await assert.rejects(drafts.loadDraft(scope), /indexedDB/)
})
