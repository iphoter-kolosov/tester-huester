import type { ReproBundle } from '@th/core'
import { mountFeedback, type FeedbackReport } from '@th/core/feedback'
import { hasContent } from '@th/core/feedback/draft'
import { REPLAY_BLOCK_CLASS } from '@th/core/feedback/replay'
import type { Labels } from './labels'
import { screenshot } from './screenshot'
import { drafts, layoutFor } from './storage'
import { recordViewport } from './video'

type Options = {
  t: Labels
  scope: string
  button: boolean
  snapshot: () => ReproBundle
  send: (report: FeedbackReport) => Promise<string>
}

export function createEditor({ t, scope, button, snapshot, send }: Options) {
  const host = document.createElement('div')
  host.className = REPLAY_BLOCK_CLASS
  const shadow = host.attachShadow({ mode: 'closed' })
  shadow.innerHTML = `<style>
    :host { all:initial }
    .launcher,.toast { position:fixed; z-index:2147483647; right:20px; bottom:20px; padding:11px 18px;
      font:600 14px/1.4 system-ui,sans-serif; color:white; background:#175c9e; border:0; border-radius:24px;
      box-shadow:0 4px 16px #13233840; cursor:pointer }
    .toast { background:#126149; pointer-events:none; border-radius:10px }
    .launcher:not([hidden]) + .toast { bottom:76px }
    .toast[data-error] { background:#a52624 }
  </style><button class="launcher" hidden></button><output class="toast" aria-live="polite" hidden></output>`
  document.documentElement.append(host)
  const launcher = shadow.querySelector('button')!
  launcher.textContent = t.title
  const toast = shadow.querySelector<HTMLOutputElement>('.toast')!
  let timer: number | undefined
  let enabled = false
  let generation = 0
  let opening = false
  let requested = false
  let editor: ReturnType<typeof mountFeedback> | undefined

  function notify(message: string, error = false) {
    clearTimeout(timer)
    toast.hidden = false
    toast.toggleAttribute('data-error', error)
    toast.textContent = message
    timer = window.setTimeout(() => { toast.hidden = true }, 4000)
  }

  async function submit(report: FeedbackReport) {
    if (!enabled) throw new Error(t.access)
    try {
      return { id: await send(report) }
    } catch (e) {
      if (e instanceof TypeError || e instanceof DOMException) throw new Error(t.sendFailed)
      if (e instanceof Error && e.message === 'too_large') throw new Error(t.tooLarge)
      if (e instanceof Error && e.message === t.access) throw e
      const code = e instanceof Error && /^[a-z_]+$/.test(e.message) ? ' (' + e.message + ')' : ''
      throw new Error(t.rejected + code)
    }
  }

  async function open(automatic = false) {
    if (editor) { editor.focus(); return }
    if (!enabled) return
    if (!automatic) requested = true
    if (opening) return
    const run = generation
    opening = true
    try {
      const draft = await drafts.loadDraft(scope).catch(() => null)
      if (run !== generation) return
      const context = snapshot()
      if (!requested && (!draft?.open || !hasContent(draft) || draft.pageUrl !== context.env.url)) return
      launcher.textContent = t.title
      launcher.hidden = true
      notify(t.loading)
      const shot = (hasContent(draft) && draft?.shot?.dataUrl) || await screenshot()
      if (run !== generation) return
      toast.hidden = true
      editor = mountFeedback({
        t, origin: scope, shadow, drafts, draft, shot, pageUrl: context.env.url, context, layout: layoutFor(scope),
        capture: screenshot, record: recordViewport, snapshot: async () => snapshot(), videoSrc: async url => url,
        send: submit,
        onTemporaryDraft: () => notify(t.temporary, true),
        onClose(id) {
          editor = undefined
          launcher.hidden = !enabled || !button
          if (id && enabled) notify(t.sent + id)
        },
      })
      await editor.ready
    } catch {
      if (run !== generation) return
      editor?.destroy()
      notify(t.failed, true)
      launcher.textContent = t.retry
      launcher.hidden = false
    } finally { requested = opening = false }
  }
  launcher.onclick = () => open()
  return {
    open: () => open(),
    setEnabled(value: boolean) {
      const wasEnabled = enabled
      enabled = value
      if (!enabled) {
        generation++
        editor?.destroy()
        toast.hidden = true
      }
      launcher.hidden = !enabled || !button || !!editor
      if (enabled && !wasEnabled) void open(true)
    },
    destroy() {
      generation++
      enabled = false
      clearTimeout(timer)
      editor?.destroy()
      host.remove()
    },
  }
}
