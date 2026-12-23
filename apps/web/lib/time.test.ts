// Время на доске — по Будапешту, а не по поясу сервера (UTC).
// Run: npx tsx apps/web/lib/time.test.ts
import assert from 'node:assert/strict'
import { exact } from './time.ts'

// 23.12.2026 02:12:43 UTC = 03:12:43 по Будапешту (зима, +1 ч).
assert.match(exact(Date.UTC(2026, 11, 23, 2, 12, 43)), /23\.12\.2026, 03:12:43/)
// Лето: +2 ч.
assert.match(exact(Date.UTC(2026, 6, 1, 10, 0, 0)), /01\.07\.2026, 12:00:00/)
console.log('time.test: 2 passed')
