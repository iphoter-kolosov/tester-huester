import assert from 'node:assert/strict'
import { buildReport } from './report'

// 1. Pure shape: trimming + viewport formatting + key pass-through.
const ingestKey = process.env.TH_INGEST_KEY || ''
const p = buildReport({
  ingestKey, note: '  hi  ', screenshot: 'data:image/png;base64,AAA',
  pageUrl: 'https://x.com', innerWidth: 1440, innerHeight: 900, userAgent: 'ua',
})
assert.equal(p.note, 'hi')
assert.equal(p.viewport, '1440x900')
assert.equal(p.ingestKey, ingestKey)
assert.equal(p.screenshot, 'data:image/png;base64,AAA')

// 1a. type/severity default to bug/med when omitted (back-compat for old callers).
assert.equal(p.type, 'bug')
assert.equal(p.severity, 'med')

// 1b. explicit type/severity pass through; null severity falls back to the default.
const p2 = buildReport({
  ingestKey: 'k', note: 'x', type: 'feature', severity: 'crit',
  pageUrl: 'https://x.com', innerWidth: 800, innerHeight: 600, userAgent: 'ua',
})
assert.equal(p2.type, 'feature')
assert.equal(p2.severity, 'crit')
const p3 = buildReport({
  ingestKey: 'k', note: 'x', severity: null,
  pageUrl: 'https://x.com', innerWidth: 800, innerHeight: 600, userAgent: 'ua',
})
assert.equal(p3.severity, 'med')

// 2. Integration: post a report exactly as the extension would, to the running collector.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const url = process.env.COLLECTOR || 'http://localhost:4319'
if (ingestKey) {
  const res = await fetch(url + '/api/ingest', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(buildReport({
      ingestKey, note: 'extension → collector e2e', screenshot: PNG,
      pageUrl: 'https://some-other-site.example/deep/page', innerWidth: 1280, innerHeight: 720,
      userAgent: 'th-extension-test',
    })),
  })
  const j = (await res.json()) as { ok?: boolean; id?: string }
  assert.ok(j.ok && j.id, 'collector accepted the report')
  console.log('extension → collector OK, report id:', j.id)
}
console.log('extension: report tests passed ✓')
