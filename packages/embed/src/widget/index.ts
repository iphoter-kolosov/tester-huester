import { startCapture } from './capture'
import { createEditor } from './editor'
import { bufferErrors } from './errors'
import { labels } from './labels'
import type { FeedbackReport } from '@th/core/feedback'
import { matchesHotkey, readPass } from './passClient'
import { sendFeedback } from './report'

function boot(script: HTMLScriptElement) {
  const { site, passUrl = '/api/huester-pass', hotkey = 'ctrl+shift+y', button = 'off', lang } = script.dataset
  if (!site || !script.src) return
  const endpoint = new URL('/api/embed/ingest', script.src).href
  const t = labels(lang || navigator.language)
  // Bypass our own network capture. Neither the pass endpoint nor a report about a previous report is a repro step.
  const request = window.fetch.bind(window)
  let early: ReturnType<typeof bufferErrors> | undefined = bufferErrors()
  let pass: ReturnType<typeof readPass> = null
  let pending: Promise<void> | undefined
  let timer: number | undefined
  let capture: ReturnType<typeof startCapture> | undefined
  let editor: ReturnType<typeof createEditor> | undefined
  let subject: string | undefined

  function onKey(e: KeyboardEvent) {
    if (!matchesHotkey(e, hotkey)) return
    e.stopImmediatePropagation()
    e.preventDefault()
    if (!pass || pass.expires <= Date.now()) {
      void refresh().then(() => { if (pass) void editor?.open() })
    } else void editor?.open()
  }

  function update(next: ReturnType<typeof readPass>) {
    pass = next
    window.clearTimeout(timer)
    if (!next || next.sub !== subject) {
      window.removeEventListener('keydown', onKey, true)
      capture?.stop()
      capture = undefined
      editor?.setEnabled(false)
      if (!next) {
        if (early) timer = window.setTimeout(() => {
          early?.().clear()
          early = undefined
        }, 60_000)
        return
      }
      // Session switched accounts. Never share a previous account's draft or action history.
      editor?.destroy()
      editor = undefined
      subject = next.sub
    }
    capture ??= startCapture(early?.())
    early = undefined
    editor ??= createEditor({ t, scope: JSON.stringify([site, next.sub]), button: button === 'on', snapshot: () => capture!.snapshot(), send })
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
      // Missing or unreachable pass services get the same cleanup as an explicit refusal.
    }
    update(next)
  }

  function refresh() {
    pending ??= load().finally(() => { pending = undefined })
    return pending
  }

  async function send(report: FeedbackReport) {
    const author = subject
    const id = await sendFeedback(request, endpoint, report, async () => {
      if (!pass || pass.expires <= Date.now() || pending) await refresh()
      if (!pass || author !== subject) throw new Error(t.access)
      const token = pass.token
      // Even a timeout may have consumed the jti. Never reuse it, including on manual retry.
      pass = null
      window.clearTimeout(timer)
      return token
    })
    void refresh()
    return id
  }

  void refresh()
}

const script = document.currentScript
if (script instanceof HTMLScriptElement) boot(script)
