import { startCapture } from './capture'
import { createEditor } from './editor'
import { labels } from './labels'
import { matchesHotkey, readPass } from './passClient'

function boot(script: HTMLScriptElement) {
  const { site, passUrl = '/api/huester-pass', hotkey = 'ctrl+shift+y', button = 'off', lang } = script.dataset
  if (!site || !script.src) return
  const endpoint = new URL('/api/embed/ingest', script.src).href
  const t = labels(lang || navigator.language)
  // Bypass our own network capture. Neither the pass endpoint nor a report about a previous report is a repro step.
  const request = window.fetch.bind(window)
  let pass: ReturnType<typeof readPass> = null
  let pending: Promise<void> | undefined
  let timer: number | undefined
  let capture: ReturnType<typeof startCapture> | undefined
  let editor: ReturnType<typeof createEditor> | undefined
  let subject: string | undefined

  function onKey(e: KeyboardEvent) {
    if (!matchesHotkey(e, hotkey)) return
    if (!pass || pass.expires <= Date.now()) {
      void refresh()
      return
    }
    e.stopImmediatePropagation()
    e.preventDefault()
    editor?.open()
  }

  function update(next: ReturnType<typeof readPass>) {
    pass = next
    window.clearTimeout(timer)
    if (!next || next.sub !== subject) {
      window.removeEventListener('keydown', onKey, true)
      capture?.stop()
      capture = undefined
      editor?.setEnabled(false)
      if (!next) return
      // Session switched accounts. Never share a previous account's draft or action history.
      editor?.destroy()
      editor = undefined
      subject = next.sub
    }
    capture ??= startCapture()
    editor ??= createEditor({ t, button: button === 'on', snapshot: () => capture!.snapshot(), send })
    editor.setEnabled(true)
    window.addEventListener('keydown', onKey, true)
    const remaining = next.expires - Date.now()
    // Very short passes cannot refresh a minute early. Renew halfway through those, without a tight loop.
    timer = window.setTimeout(refresh, remaining > 60_000 ? remaining - 60_000 : Math.max(1000, remaining / 2))
  }

  async function load() {
    let next: ReturnType<typeof readPass> = null
    try {
      const res = await request(passUrl, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(15_000) })
      if (res.status === 200) next = readPass((await res.json())?.token, site!)
    } catch {
      // A host without a pass service must remain completely untouched.
    }
    if (next || editor) update(next)
  }

  function refresh() {
    pending ??= load().finally(() => { pending = undefined })
    return pending
  }

  async function send(body: object) {
    const author = subject
    if (!pass || pass.expires <= Date.now() || pending) await refresh()
    if (!pass || author !== subject) throw new Error(t.access)
    const token = pass.token
    // A timeout or non-2xx reply may already have consumed the jti. Never reuse it, even on manual retry.
    pass = null
    window.clearTimeout(timer)
    try {
      const res = await request(endpoint, {
        method: 'POST', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(45_000),
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const text = await res.text()
      let data
      try {
        data = JSON.parse(text)
      } catch {
        throw new Error(text.slice(0, 250) || 'HTTP ' + res.status)
      }
      if (!res.ok || !data?.ok || !data.id) throw new Error(data?.message || data?.error || 'HTTP ' + res.status)
      return String(data.shortId || data.id)
    } finally {
      void refresh()
    }
  }

  void refresh()
}

const script = document.currentScript
if (script instanceof HTMLScriptElement) boot(script)
