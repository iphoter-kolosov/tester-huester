import { REPLAY_BLOCK_CLASS } from './replay'
import type { DraftVideo } from './draft'
import type { Labels } from './labels'
import { BAR_CSS } from './view'
import { fmtT } from './clips'

export type Recording = { stop(): Promise<DraftVideo> }

// Keep the live page interactive while preparing a frame or reproducing the issue.
// The bar always lives on the target page, even if the dialog has moved to a popup.
export function captureBar(doc: Document, t: Labels, recording: boolean, signal: AbortSignal) {
  const bar = doc.createElement('div')
  bar.className = REPLAY_BLOCK_CLASS
  bar.style.cssText = 'all:initial;position:fixed;z-index:2147483647;left:50%;bottom:22px;transform:translateX(-50%)'
  const root = bar.attachShadow({ mode: 'open' })
  root.innerHTML = `<style>${BAR_CSS}</style><div class="bar">${recording
    ? `<span class="dot"></span><span class="lbl">${t.recording}</span><span class="tm">0:00</span><button class="stop">⏹ ${t.stop} (Esc)</button>`
    : `<span class="lbl">${t.prepare}</span><button class="stop" style="background:#0a84ff">${t.capture} (Enter)</button><button class="stop cancel">${t.cancel} (Esc)</button>`}</div>`
  doc.documentElement.append(bar)
  const start = Date.now()
  return new Promise<boolean>((resolve) => {
    const clock = root.querySelector('.tm')
    const timer = clock && setInterval(() => {
      clock.textContent = fmtT((Date.now() - start) / 1000)
      if (Date.now() - start >= 300_000) finish(true)
    }, 250)
    function finish(capture: boolean) {
      if (timer) clearInterval(timer)
      doc.removeEventListener('keydown', onKey, true)
      signal.removeEventListener('abort', abort)
      bar.remove()
      resolve(capture)
    }
    const abort = () => finish(false)
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape' && (recording || e.key !== 'Enter')) return
      e.preventDefault()
      e.stopImmediatePropagation()
      finish(recording || e.key === 'Enter')
    }
    doc.addEventListener('keydown', onKey, true)
    signal.addEventListener('abort', abort)
    root.querySelector('.stop')!.addEventListener('click', () => finish(true))
    root.querySelector('.cancel')?.addEventListener('click', abort)
  })
}
