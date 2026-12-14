import assert from 'node:assert/strict'
import { normalizeCode, describeProjects } from './pairing'

// People copy the code from a chat in any form; the board stores 8 characters without the dash.
assert.equal(normalizeCode('k7pm-3qxr'), 'K7PM3QXR')
assert.equal(normalizeCode(' K7PM 3QXR '), 'K7PM3QXR')
assert.equal(normalizeCode('K7PM-3QX'), null)
assert.equal(normalizeCode(''), null)

assert.match(describeProjects([{ name: 'Поиск ресурсов' }]), /Поиск ресурсов/)
assert.match(describeProjects([]), /не выбраны/)
console.log('pairing: ok')
