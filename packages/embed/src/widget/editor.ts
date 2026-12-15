import { ImageAnnotator, isSensitiveField, type ReproBundle } from '@th/core'
import { toPng } from 'html-to-image'
import { isolateKeys } from '../../../../apps/extension/lib/keys'
import { elementsUnder } from './capture'
import type { Labels } from './labels'

const css = `
  :host { all:initial; color-scheme:light; }
  * { box-sizing:border-box; }
  [hidden] { display:none !important; }
  button, textarea, dialog { font:500 14px/1.4 system-ui,sans-serif; color:#17293b; }
  button { padding:8px 13px; border:1px solid #c8d3df; background:#fff; border-radius:8px; cursor:pointer; }
  button:hover { background:#edf3fa; }
  button:disabled { opacity:.55; cursor:default; }
  button[aria-pressed=true] { border-color:#175c9e; background:#e2f0ff; color:#144a81; }
  .primary { color:white; background:#175c9e; border-color:#175c9e; font-weight:650; }
  .primary:hover { background:#124c86; }
  .launcher { position:fixed; z-index:2147483647; bottom:20px; right:20px; border-radius:24px;
    box-shadow:0 4px 16px #13233840; padding:11px 18px; }
  .toast { position:fixed; z-index:2147483647; right:20px; bottom:20px; pointer-events:none;
    font:600 14px/1.4 system-ui,sans-serif; padding:12px 18px; border-radius:10px;
    color:white; background:#126149; box-shadow:0 4px 16px #13233840; }
  .launcher:not([hidden]) + .toast { bottom:76px; }
  dialog { width:min(1120px,96vw); max-width:none; height:92vh; height:92dvh; max-height:none; margin:auto;
    padding:16px; border:0; border-radius:16px; background:white; box-shadow:0 18px 70px #102e5455; }
  dialog[open] { display:flex; flex-direction:column; gap:12px; }
  dialog::backdrop { background:#142333a6; }
  header, footer, nav { display:flex; gap:8px; flex-wrap:wrap; align-items:center; }
  header { justify-content:space-between; }
  strong { font-size:17px; }
  section { min-height:0; flex:1; display:grid; place-items:center; grid-template: minmax(0,1fr) / minmax(0,1fr);
    background:#e8eef5; border-radius:8px; overflow:hidden; }
  canvas { display:block; max-width:100%; max-height:100%; cursor:crosshair; touch-action:none;
    pointer-events:auto; user-select:none; }
  textarea { width:100%; min-height:50px; border-radius:8px; padding:10px; border:1px solid #aebfd1; resize:vertical; }
  output { margin-right:auto; overflow-wrap:anywhere; }
  output[data-error] { color:#b82820; }
  @media(max-width:600px) {
    dialog { padding:10px; gap:8px; } button { padding:7px 9px; font-size:13px; }
    nav { gap:4px; } textarea { font-size:16px; }
  }
`

type Options = {
  t: Labels
  button: boolean
  snapshot: () => ReproBundle
  send: (body: object) => Promise<string>
}

export function createEditor({ t, button, snapshot, send }: Options) {
  const host = document.createElement('div')
  const root = host.attachShadow({ mode: 'closed' })
  const style = document.createElement('style')
  style.textContent = css
  root.append(style)
  const add = <K extends keyof HTMLElementTagNameMap>(parent: ShadowRoot | HTMLElement, tag: K, text = '') => {
    const el = document.createElement(tag)
    el.textContent = text
    parent.append(el)
    return el
  }
  const launcher = add(root, 'button', t.title)
  launcher.className = 'primary launcher'
  launcher.hidden = !button
  const toast = add(root, 'output')
  toast.className = 'toast'
  toast.hidden = true
  toast.setAttribute('aria-live', 'polite')
  let toastTimer: number | undefined
  const dialog = add(root, 'dialog')
  dialog.setAttribute('aria-label', t.title)
  const head = add(dialog, 'header')
  add(head, 'strong', t.title)
  const tools = add(head, 'nav')
  const stage = add(dialog, 'section')
  const canvas = add(stage, 'canvas')
  const note = add(dialog, 'textarea')
  note.maxLength = 5000
  note.placeholder = t.note
  note.setAttribute('aria-label', t.note)
  const foot = add(dialog, 'footer')
  const status = add(foot, 'output')
  status.setAttribute('aria-live', 'polite')
  const cancel = add(foot, 'button', t.cancel)
  const submit = add(foot, 'button', t.send)
  submit.className = 'primary'
  let annotator = new ImageAnnotator(canvas)
  const buttons = (['rect', 'arrow', 'draw'] as const).map((tool) => {
    const btn = add(tools, 'button', t[tool])
    btn.onclick = () => {
      annotator.setTool(tool)
      for (const other of buttons) other.setAttribute('aria-pressed', String(other === btn))
    }
    return btn
  })
  add(tools, 'button', t.undo).onclick = () => annotator.undo()
  // Capture keeps a drag alive outside the image. Drawing and committing it must also work without capture.
  let pointer: number | undefined
  canvas.addEventListener('pointerdown', (e) => {
    if (pointer !== undefined || e.button !== 0 || submit.disabled) return
    e.preventDefault()
    pointer = e.pointerId
    annotator.pointerDown(e.clientX, e.clientY)
    try { canvas.setPointerCapture(e.pointerId) } catch { /* pointerleave ends an uncaptured drag */ }
  })
  canvas.addEventListener('pointermove', (e) => {
    if (pointer === e.pointerId) annotator.pointerMove(e.clientX, e.clientY)
  })
  function finish(e: PointerEvent) {
    if (pointer !== e.pointerId) return
    pointer = undefined
    annotator.pointerUp()
  }
  canvas.addEventListener('pointerup', finish)
  canvas.addEventListener('pointercancel', finish)
  canvas.addEventListener('pointerleave', finish)
  canvas.addEventListener('lostpointercapture', finish)

  // Inside a closed root only the dialog sees the real input in composedPath. Stop button keys here too.
  isolateKeys(dialog)
  for (const key of ['keydown', 'keypress', 'keyup']) dialog.addEventListener(key, (e) => e.stopPropagation())
  document.documentElement.append(host)
  let generation = 0
  let sending = false
  let enabled = true
  const tell = (message: string, error = false) => {
    status.textContent = message
    status.toggleAttribute('data-error', error)
  }
  function close() {
    generation++
    dialog.close()
    // Release the image, the submit closure's context and its marks as soon as the draft is closed.
    submit.onclick = null
    pointer = undefined
    canvas.width = canvas.height = 1
    annotator = new ImageAnnotator(canvas)
    note.value = ''
    launcher.hidden = !enabled || !button
  }
  cancel.onclick = close
  dialog.oncancel = (e) => {
    e.preventDefault()
    if (!sending) close()
  }

  async function capture() {
    if (!enabled) {
      tell(t.access, true)
      return
    }
    const run = ++generation
    const context = snapshot()
    const { innerWidth: width, innerHeight: height, scrollX: x, scrollY: y } = window
    launcher.hidden = true
    submit.textContent = t.send
    submit.disabled = true
    canvas.hidden = tools.hidden = true
    tell(t.loading)
    if (!dialog.open) dialog.showModal()
    try {
      const png = await toPng(document.documentElement, {
        width, height, pixelRatio: Math.min(2, devicePixelRatio), backgroundColor: '#ffffff',
        style: { transform: `translate(${-x}px, ${-y}px)`, transformOrigin: 'top left', overflow: 'visible' },
        filter: (el: HTMLElement) => el !== host && !(el instanceof Element && (
          el.matches('script, [data-huester-private]') || (el.matches('input,textarea,select') && isSensitiveField(el))
        )),
      })
      if (run !== generation) return
      await annotator.setImage(png)
      if (run !== generation) return
    } catch (e) {
      if (run !== generation) return
      tell(t.failed + (e instanceof Error ? ' · ' + e.message : ''), true)
      submit.disabled = false
      submit.textContent = t.retry
      submit.onclick = capture
      return
    }
    tell('')
    canvas.hidden = tools.hidden = false
    buttons[0]!.click()
    submit.disabled = false
    note.focus()
    submit.onclick = async () => {
      if (sending) return
      const prims = annotator.getPrims()
      if (prims.length && (width !== innerWidth || height !== innerHeight || x !== scrollX || y !== scrollY)) {
        tell(t.changed, true)
        submit.textContent = t.retry
        submit.onclick = capture
        return
      }
      sending = cancel.disabled = submit.disabled = note.disabled = true
      tools.inert = true
      try {
        // A modal makes the page inert. Lift it synchronously for hit testing, before another paint.
        if (prims.length) {
          dialog.close()
          try {
            context.marks = elementsUnder(prims, canvas.width / width, host)
          } finally {
            dialog.showModal()
          }
        } else {
          delete context.marks
        }
        const id = await send({
          note: note.value, screenshot: annotator.toPNG(), context, proj: null,
          pageUrl: context.env.url, viewport: context.env.viewport, userAgent: context.env.userAgent,
        })
        if (run !== generation) return
        close()
        window.clearTimeout(toastTimer)
        toast.hidden = false
        toast.textContent = t.sent + id
        toastTimer = window.setTimeout(() => { toast.hidden = true }, 4000)
      } catch (e) {
        // fetch() rejects with a browser-specific TypeError ("Failed to fetch", "Load failed") on CORS or network loss;
        // the reader of a localized window needs its language and a next step, not the engine's English.
        if (run === generation) tell(e instanceof TypeError ? t.sendFailed : e instanceof Error ? e.message : String(e), true)
      } finally {
        sending = cancel.disabled = submit.disabled = note.disabled = tools.inert = false
      }
    }
  }

  function open() {
    if (enabled && !dialog.open) void capture()
  }
  launcher.onclick = open
  return {
    open,
    setEnabled(value: boolean) {
      enabled = value
      launcher.hidden = !enabled || !button || dialog.open
      if (!enabled && dialog.open && !sending) tell(t.access, true)
    },
    destroy() {
      window.clearTimeout(toastTimer)
      close()
      host.remove()
    },
  }
}
