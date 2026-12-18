// Gate for every build/zip: run the built background.js the way Chrome's service worker does — no document, no
// window — and require that it registers the listeners the popup buttons and the shortcuts depend on.
// Why: on 18.12.2026 a page-only reference (`document.baseURI`, emitted by Vite for a bare `import.meta`) killed
// background.js on its first line. The popup still rendered "Owner ✓", so nothing looked broken until the owner
// pressed Capture, Open editor, Ctrl+Shift+Y and Ctrl+Shift+U and none of them did anything.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'

const dir = process.argv[2] || join(import.meta.dirname, '..', '.output', 'chrome-mv3')
const code = readFileSync(join(dir, 'background.js'), 'utf8')

const listeners = new Set()
// Any chrome.* path resolves; `.addListener` records the event name; calls return a never-settling promise so
// async setup (alarms.get, storage) simply waits instead of crashing the check on stub values.
function stub(path) {
  const fn = function () {}
  return new Proxy(fn, {
    get(_t, key) {
      if (key === 'then') return undefined
      if (key === 'addListener') return () => listeners.add(path)
      if (typeof key === 'symbol') return undefined
      return stub(path ? `${path}.${key}` : key)
    },
    apply() { return new Promise(() => {}) },
  })
}

const context = vm.createContext({
  chrome: stub(''), browser: stub(''), console, URL, setTimeout, clearTimeout, setInterval, clearInterval,
  fetch: () => new Promise(() => {}), navigator: { userAgent: 'check-worker' },
})
context.self = context.globalThis = context
try {
  vm.runInContext(code, context, { filename: 'background.js' })
} catch (e) {
  console.error(`✗ background.js crashed at start-up as a service worker: ${e instanceof Error ? e.message : e}`)
  process.exit(1)
}
const required = ['commands.onCommand', 'runtime.onMessage']
const missing = required.filter((name) => !listeners.has(name))
if (missing.length) {
  console.error(`✗ background.js did not register: ${missing.join(', ')} — popup buttons and shortcuts would be dead`)
  process.exit(1)
}
console.log(`✓ background.js starts without a page and listens to ${required.join(', ')}`)
