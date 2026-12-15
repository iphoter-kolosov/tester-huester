import type { ReproBundle } from '../index'
import { bindClips, type ReplaySource } from './clips'
import { hasContent, type Draft, type DraftStore } from './draft'
import { bindFrames } from './frames'
import type { Labels } from './labels'
import { REPLAY_BLOCK_CLASS, type RREvent } from './replay'
import type { ReportType } from './report'
import { captureBar, type Recording } from './session'
import { elementsUnder } from './targets'
import { bindTools, type LayoutStore } from './tools'
import { renderFeedback } from './view'

export type FeedbackReport = {
  note: string
  type: ReportType
  pageUrl: string
  context: ReproBundle | null
  screenshot: string
  attachments: { image: string; caption: string }[]
  video: Draft['video']
  videoTrim?: Draft['trim']
  attach: boolean
  replay: { events: RREvent[]; trim?: Draft['trim'] }
}

export type FeedbackOptions = {
  t: Labels
  origin: string
  pageUrl: string
  draft: Draft | null
  shot: string
  context: ReproBundle | null
  drafts: DraftStore
  layout: LayoutStore
  standalone?: boolean
  replay?: ReplaySource
  shadow?: ShadowRoot
  capture(): Promise<string>
  snapshot(): Promise<ReproBundle | null>
  record(stop: () => void): Promise<Recording>
  videoSrc(url: string): Promise<string>
  openWindow?(): Promise<void>
  onTemporaryDraft?(): void
  send(report: FeedbackReport): Promise<{ id: string; warning?: string; link?: string }>
  onClose(sentId?: string): void
  decorate?(element: HTMLElement): void
}

const viewport = () => [innerWidth, innerHeight, scrollX, scrollY].join('/')

// The extension overlay, the standalone extension page and Embed run the same editor.
// Only tab access, authorization, storage and transport live in the host adapters.
export function mountFeedback(o: FeedbackOptions) {
  const { t, drafts, origin } = o
  const host = (o.shadow?.host ?? document.createElement('div')) as HTMLElement
  host.classList.add(REPLAY_BLOCK_CLASS)
  const root = o.shadow ?? host.attachShadow({ mode: 'open' })
  const container = document.createElement('div')
  root.append(container)
  if (!o.shadow) document.documentElement.append(host)
  const q = renderFeedback(container, t)
  const dialog = q<HTMLDialogElement>('dialog')
  const note = q<HTMLTextAreaElement>('.note')
  const type = q<HTMLSelectElement>('.type')
  const msg = q('output')
  const send = q<HTMLButtonElement>('.send')
  const restored = hasContent(o.draft) ? o.draft : null
  let pageUrl = restored?.pageUrl || o.pageUrl
  let context = (restored?.context as ReproBundle | null) ?? o.context
  let live: { viewport: string; scale: number } | null = null
  let closed = false
  let accepted = false
  let busy = true
  let popup: Window | null = null
  let active: AbortController | null = null
  const tools = bindTools(q, t, o.layout, () => frames.changed(), collapse)
  const frames = bindFrames(q, tools.ann, t, persist, tell)
  const clips = bindClips(q, t, o.replay, o.videoSrc, persist, tell)

  function tell(message: string, style = '') {
    msg.textContent = message
    msg.className = 'msg ' + style
    msg.toggleAttribute('data-error', style === 'err')
    msg.title = message
  }

  function showContext() {
    q('.target').textContent = o.standalone ? pageUrl : ''
    const bits = []
    if (context?.actions?.length) bits.push(context.actions.length + ' ' + t.steps)
    if (context?.console?.length) bits.push(context.console.length + ' ' + t.logs)
    const errors = context?.console?.filter(c => c.level === 'error').length
    if (errors) bits.push(errors + ' ' + t.errors)
    bits.push((context?.network?.length ?? 0) + ' ' + t.net)
    q('.ctxhint').textContent = bits.join(' · ')
  }

  function patch(open: boolean): Omit<Draft, 'version' | 'origin' | 'updatedAt'> {
    return {
      pageUrl, open, note: note.value, type: type.value as ReportType, severity: 'med',
      assignee: null, projectId: null, context, ...clips.draft(),
      shot: frames.main.base ? { dataUrl: frames.main.base } : null,
      prims: frames.main.prims, attachments: frames.attachments, cropped: frames.cropped,
    }
  }

  function persist(immediate = true, open = !o.standalone && !popup) {
    if (accepted || closed || !origin || !frames.main) return
    const saved = drafts.saveDraft(origin, patch(open))
    void saved.catch(() => tell(t.notSaved, 'warn'))
    if (immediate) void drafts.flushDrafts()
    return saved
  }

  function markLive(at: string) {
    live = o.standalone ? null : { viewport: at, scale: q<HTMLCanvasElement>('canvas').width / Number(at.split('/')[0]) }
  }

  function withMarks(): ReproBundle | null {
    if (!context) return null
    const next = { ...context }
    // A handoff can retain selectors already measured on the source tab. Never recompute
    // them on a restored, cropped or otherwise unrelated page.
    if (!live && restored?.context === context && !frames.cropped &&
        JSON.stringify(restored.prims) === JSON.stringify(frames.main.prims)) return next
    delete next.marks
    if (!live || frames.cropped || !frames.main.prims.length || live.viewport !== viewport()) return next
    // A modal makes the page inert, including for elementsFromPoint. Restore it before the next paint.
    const modal = dialog.open && dialog.ownerDocument === document
    if (modal) dialog.close()
    try {
      next.marks = elementsUnder(frames.main.prims, live.scale, host)
    } catch { /* A missing selector must not lose the report. */ }
    finally { if (modal) dialog.showModal() }
    return next
  }

  function close(id?: string) {
    if (closed) return
    closed = true
    active?.abort()
    tools.unsubscribe?.()
    clips.dispose()
    window.removeEventListener('pagehide', pageHide)
    dialog.close()
    container.remove()
    if (!o.shadow) host.remove()
    if (popup) {
      document.documentElement.append(host)
      popup.close()
    }
    o.onClose(id)
  }

  function pageHide() {
    persist()
    active?.abort()
    if (popup) popup.close()
  }
  window.addEventListener('pagehide', pageHide)

  async function takeover() {
    if (closed || busy || frames.busy) throw new Error(t.notSaved)
    busy = true
    try {
      context = withMarks()
      dialog.inert = true
      await persist(true, false)
      close()
    } finally {
      busy = dialog.inert = false
    }
  }

  function collapse() {
    if (busy || closed || frames.busy) return
    void takeover().catch(() => {
      if (closed) return
      if (!o.onTemporaryDraft) { tell(t.notSaved, 'warn'); return }
      drafts.keepOnPage(origin, patch(false))
      close()
      o.onTemporaryDraft()
    })
  }
  dialog.oncancel = (e) => { e.preventDefault(); collapse() }
  q('.x').onclick = collapse
  note.oninput = () => persist(false)
  type.onchange = () => { persist(); q('canvas').focus() }
  q('.discard').onclick = async () => {
    if (busy || frames.busy || (hasContent(patch(false)) && !confirm(t.discardAsk))) return
    busy = dialog.inert = true
    try {
      await drafts.clearDraft(origin)
      close()
    } catch {
      busy = dialog.inert = false
      if (confirm(t.deleteFailed)) close()
    }
  }

  q('.toed').hidden = !!o.standalone
  q('.toed').onclick = () => {
    if (busy || frames.busy) return
    if (o.openWindow) {
      void o.openWindow().catch(() => tell(t.blocked, 'err'))
      return
    }
    // Move the existing shadow tree. No token, screenshot or note goes through a URL or postMessage.
    popup = window.open('', '_blank', 'popup,width=1200,height=850')
    if (!popup) { tell(t.blocked, 'err'); return }
    popup.document.title = t.title
    dialog.close()
    popup.document.body.append(host)
    q('.toed').hidden = true
    dialog.showModal()
    popup.addEventListener('pagehide', () => {
      if (closed) return
      popup = null
      dialog.close()
      document.documentElement.append(host)
      q('.toed').hidden = false
      if (!active) dialog.showModal()
      collapse()
    }, { once: true })
    persist()
    note.focus()
  }

  // Retaking only replaces the main image. A recorded repro keeps any annotated frame as evidence.
  async function capture(mode: 'retake' | 'extra' | 'record' | 'restart') {
    if (busy || frames.busy || closed) return
    if (mode === 'retake' && frames.main.prims.length && !confirm(t.retakeAsk)) return
    if (mode === 'restart' && !confirm(t.discardAsk)) return
    busy = true
    const controller = active = new AbortController()
    const { signal } = controller
    dialog.close()
    if (popup) window.focus()
    let recording: Recording | undefined
    let recordingDone = false
    try {
      if (mode === 'record') {
        recording = await o.record(() => controller.abort())
        if (closed) { await recording.stop(); return }
      }
      const target = o.standalone ? dialog.ownerDocument : document
      const take = mode === 'restart' || (o.standalone && !recording) ||
        (!signal.aborted && await captureBar(target, t, !!recording, signal))
      if (recording) {
        const video = await recording.stop()
        recordingDone = true
        if (closed) return
        clips.restore({ video, attach: true })
        persist()
        tell(video.capped ? t.capped : '', 'warn')
      } else if (!take) return
      if (closed) return
      // Give captureVisibleTab a chance to paint the page without our controls.
      await new Promise(resolve => setTimeout(resolve, 60))
      const at = viewport()
      const ctx = await o.snapshot()
      const shot = await o.capture()
      if (closed) return
      if (!shot) throw new Error(t.failed)
      if (ctx) context = ctx
      if (mode === 'restart') {
        note.value = ''
        type.value = 'bug'
        clips.restore({})
        q('.rest').classList.remove('on')
        await frames.restore(null, shot)
      } else if (mode === 'extra' || (recording && (frames.main.prims.length || frames.cropped || o.standalone))) {
        // An extra frame may come from another scroll position. Never associate the main
        // frame's marks with elements at the end of the reproduction.
        live = null
        await frames.add(shot, recording ? t.finalFrame : '')
        showContext()
        persist()
        return
      } else await frames.replace(shot)
      markLive(at)
      pageUrl = ctx?.env?.url ?? o.pageUrl
      showContext()
      persist()
      if (!recording) tell('')
    } catch {
      tell(mode === 'record' && !recordingDone ? t.recordFailed : t.failed, 'err')
    } finally {
      active = null
      busy = false
      if (!closed) {
        dialog.showModal()
        popup?.focus()
        note.focus()
      }
    }
  }
  q('.rec').onclick = () => capture('record')
  q('.reshot').onclick = () => capture('retake')
  q('[data-add="shot"]').onclick = () => capture('extra')
  q('.restx').onclick = () => capture('restart')

  send.onclick = async () => {
    if (busy || frames.busy || closed) return
    if (!note.value.trim() && !frames.main.base) { tell(t.empty, 'err'); return }
    if (live && !frames.cropped && frames.main.prims.length && live.viewport !== viewport()) {
      tell(t.changed, 'err')
      return
    }
    busy = send.disabled = true
    tell(t.sending)
    try {
      const current = withMarks()
      dialog.inert = true
      const screenshot = await frames.flatten(frames.main)
      const attachments = []
      for (const item of frames.attachments) attachments.push({ image: await frames.flatten(item), caption: item.caption.trim() })
      const { video, attach, trim } = clips.draft()
      if (closed) return
      const result = await o.send({
        context: current, note: note.value, type: type.value as ReportType, pageUrl,
        screenshot, attachments, attach, video: attach ? video : null,
        videoTrim: attach && video ? trim : null, replay: clips.selected(),
      })
      // Never retry an accepted report because cleanup failed.
      accepted = true
      await drafts.clearDraft(origin).catch(() => { result.warning = t.notSaved })
      if (result.warning) {
        tell(t.sent + result.id + ' · ' + result.warning, 'warn')
        setTimeout(() => close(result.id), 3500)
      } else if (result.link) {
        tell(t.sent + result.id, 'ok')
        const link = document.createElement('a')
        link.href = result.link
        link.textContent = ' ↗'
        link.target = '_blank'
        link.rel = 'noopener'
        msg.append(link)
        dialog.inert = false
        q('.body .main').inert = q('.railscroll').inert = q('.head').inert = true
        setTimeout(() => close(result.id), 1400)
      } else close(result.id)
    } catch (e) {
      tell(e instanceof Error && !(e instanceof TypeError) ? e.message : t.sendFailed, 'err')
      busy = dialog.inert = send.disabled = false
      note.focus()
    }
  }

  const ready = (async () => {
    const at = viewport()
    note.value = restored?.note || ''
    type.value = restored?.type || 'bug'
    clips.restore(restored ?? {})
    await frames.restore(restored, restored?.shot?.dataUrl || o.shot)
    if (closed) return
    if (!restored?.shot && o.shot) markLive(at)
    if (restored) {
      q('.restt').textContent = '↩ ' + t.restored
      q('.rest').classList.add('on')
    }
    showContext()
    o.decorate?.(container)
    busy = false
    dialog.showModal()
    note.focus()
    persist()
  })()
  return {
    ready, takeover,
    destroy: () => close(),
    notify: tell,
    focus: () => popup?.focus(),
    async addShot(shot: string) {
      await ready
      if (closed || busy) return
      await frames.add(shot)
      context = await o.snapshot() ?? context
      showContext()
      persist()
    },
  }
}
