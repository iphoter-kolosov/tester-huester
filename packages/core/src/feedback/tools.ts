import { DEFAULT_COLORS, ImageAnnotator, type Tool, type Width } from '../annotator'
import { TOOL_CURSORS } from './glyphs'
import { COLOR_CODE, colorKey, LAYOUT_DEFAULT, REDO_CODES, TOOL_ORDER, TOOL_LAYOUTS, UNDO_CODES, WIDTH_LAYOUTS, toolKey, toolKeysShort, widthKeys, type Layout } from './layout'
import { isolateKeys, editableTarget } from './keys'
import type { Labels } from './labels'
import type { renderFeedback } from './view'

export type LayoutStore = {
  loadLayout(): Promise<Layout>
  saveLayout(layout: Layout): Promise<void>
  onLayoutChange?(update: (layout: Layout) => void): () => void
}

export function bindTools(q: ReturnType<typeof renderFeedback>, t: Labels, store: LayoutStore, changed: () => void, collapse: () => void) {
  const root = q<HTMLDialogElement>('dialog')
  const canvas = q<HTMLCanvasElement>('.canvas')
  const toolsRow = q('.tools')
  const layoutEl = q<HTMLSelectElement>('.layout')
  const help = q('.kpop')
  const sendBtn = q<HTMLButtonElement>('.send')
  let pendingText: { x: number; y: number } | null = null
  let layout: Layout = LAYOUT_DEFAULT
  const tcur = q<HTMLElement>('.tcur')
  const tin = q<HTMLElement>('.tin')
  const tinInput = q<HTMLInputElement>('.tin input')
  const tmark = q<HTMLElement>('.tmark')
  const cbar = q<HTMLElement>('.cbar')
  const cknob = q<HTMLElement>('.cknob')
  const wbar = q<HTMLElement>('.wbar')
  const wknob = q<HTMLElement>('.wknob')

  const ann = new ImageAnnotator(canvas, { onChange: () => refresh(), onTextRequest: openTextInput })

  const undoBtn = q<HTMLButtonElement>('[data-act="undo"]')
  const redoBtn = q<HTMLButtonElement>('[data-act="redo"]')
  const clearBtn = q<HTMLButtonElement>('[data-act="clear"]')

  let ready = false
  function refresh(): void {
    undoBtn.disabled = !ann.canUndo()
    redoBtn.disabled = !ann.canRedo()
    clearBtn.disabled = !ann.canClear()
    root.querySelectorAll<HTMLElement>('.tb.tool').forEach(b => {
      const active = b.dataset.tool === ann.tool
      b.classList.toggle('on', active)
      b.setAttribute('aria-pressed', String(active))
    })
    paintCursor()
    if (ready) changed()
  }

  function paintCursor(): void {
    const t = ann.tool
    tcur.dataset.tool = t
    if (t === 'eraser') { tcur.classList.remove('on'); return }
    tcur.innerHTML = TOOL_CURSORS[t as Exclude<Tool, 'eraser'>]
  }

  canvas.addEventListener('pointerenter', () => { if (ann.tool !== 'eraser') tcur.classList.add('on') })
  canvas.addEventListener('pointerleave', () => { tcur.classList.remove('on'); ann.pointerUp() })
  canvas.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return
    canvas.focus({ preventScroll: true })
    if (ann.tool !== 'text') {
      try { canvas.setPointerCapture(e.pointerId) } catch { /* pointerleave still ends the stroke */ }
    }
    ann.pointerDown(e.clientX, e.clientY)
  })
  canvas.addEventListener('pointermove', (e) => {
    tcur.style.left = e.clientX + 'px'
    tcur.style.top = e.clientY + 'px'
    ann.pointerMove(e.clientX, e.clientY)
  })
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(event, () => ann.pointerUp())

  function openTextInput(clientX: number, clientY: number): void {
    pendingText = { x: clientX, y: clientY }
    tin.style.left = Math.min(clientX, root.ownerDocument.documentElement.clientWidth - 300) + 'px'
    tin.style.top = Math.min(clientY + 10, root.ownerDocument.documentElement.clientHeight - 92) + 'px'
    tin.style.display = 'flex'
    tmark.style.left = clientX + 'px'
    tmark.style.top = clientY + 'px'
    tmark.style.display = 'block'
    tinInput.value = ''
    setTimeout(() => { tinInput.focus(); tinInput.select() }, 0)
  }
  function hideTextInput(): void { tin.style.display = 'none'; tmark.style.display = 'none' }
  function commitTextInput(): void {
    const anchor = pendingText
    pendingText = null
    hideTextInput()
    if (anchor && tinInput.value.trim()) ann.addText(anchor.x, anchor.y, tinInput.value)
    if (anchor) canvas.focus({ preventScroll: true })
  }
  tinInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); commitTextInput() }
    else if (e.key === 'Escape') { e.preventDefault(); pendingText = null; hideTextInput(); canvas.focus() }
  })
  tinInput.addEventListener('blur', commitTextInput)
  root.querySelectorAll('.tinsz button').forEach((el) => {
    el.addEventListener('mousedown', (e) => e.preventDefault()) // keep the text input focused when picking a size
    el.addEventListener('click', () => {
      ann.setTextSize((el as HTMLElement).dataset.tsz as Width)
      root.querySelectorAll('.tinsz button').forEach((b) => b.classList.toggle('on', b === el))
    })
  })

  // ── toolbar ──────────────────────────────────────────────────────────────────────────────────────────────
  toolsRow.addEventListener('click', (e) => {
    canvas.focus()
    const b = (e.target as HTMLElement).closest('button') as HTMLElement | null
    if (!b) return
    if (b.dataset.tool) { ann.setTool(b.dataset.tool as Tool); return }
    if (b.dataset.act === 'undo') ann.undo()
    else if (b.dataset.act === 'redo') ann.redo()
    else if (b.dataset.act === 'clear') ann.clearAll()
  })

  function pickColor(c: string): void {
    ann.setColor(c)
    const i = Math.max(0, DEFAULT_COLORS.indexOf(c))
    cknob.style.left = `${((i + 0.5) / DEFAULT_COLORS.length) * 100}%`
    cknob.style.color = c
  }
  function pickWidth(w: Width): void {
    ann.setWidth(w)
    wknob.style.left = w === 'thin' ? '16%' : w === 'med' ? '50%' : '84%'
    wknob.style.width = w === 'thin' ? '12px' : w === 'med' ? '16px' : '22px'
    wknob.style.height = wknob.style.width
    wknob.style.marginLeft = `-${parseInt(wknob.style.width, 10) / 2}px`
    wknob.style.marginTop = `-${parseInt(wknob.style.width, 10) / 2}px`
  }
  // Pointer capture makes the knob follow the finger past the slider's own edges — the same reliability as a
  // native <input type=range>.
  function bindSlider(bar: HTMLElement, onPick: (x: number) => void): void {
    bar.addEventListener('pointerdown', (e) => {
      try { bar.setPointerCapture(e.pointerId) } catch { onPick(e.clientX); return }
      onPick(e.clientX)
      const move = (ev: PointerEvent) => onPick(ev.clientX)
      const up = () => {
        bar.removeEventListener('pointermove', move)
        bar.removeEventListener('pointerup', up)
        bar.removeEventListener('pointercancel', up)
      }
      bar.addEventListener('pointermove', move)
      bar.addEventListener('pointerup', up)
      bar.addEventListener('pointercancel', up)
    })
  }
  bindSlider(cbar, (x) => {
    const r = cbar.getBoundingClientRect()
    const t = Math.max(0, Math.min(1, (x - r.left) / (r.width || 1)))
    pickColor(DEFAULT_COLORS[Math.min(DEFAULT_COLORS.length - 1, Math.floor(t * DEFAULT_COLORS.length))]!)
  })
  bindSlider(wbar, (x) => {
    const r = wbar.getBoundingClientRect()
    const t = Math.max(0, Math.min(1, (x - r.left) / (r.width || 1)))
    pickWidth(t < 0.34 ? 'thin' : t < 0.67 ? 'med' : 'thick')
  })
  pickColor(DEFAULT_COLORS[0]!)
  pickWidth('med')
  ready = true

  function syncLayoutUI(l: Layout) {
    layout = l
    for (const option of layoutEl.options) option.selected = option.value === l
    const lines: string[] = []
    function shortcut(keys: string, name: string, btn?: HTMLElement) {
      if (btn) {
        btn.title = name + ' · ' + keys
        btn.setAttribute('aria-label', name)
      }
      lines.push(`<div><b>${keys}</b> ${name}</div>`)
    }
    for (const tool of TOOL_ORDER) shortcut(toolKey(l, tool), t[tool], q(`[data-tool="${tool}"].tool`))
    const aliases = (codes: string[], alt: string) => [...codes.map(c => c.slice(3)), alt].join(' / ')
    shortcut(aliases(UNDO_CODES[l], 'Ctrl+Z'), t.undo, undoBtn)
    shortcut(aliases(REDO_CODES[l], 'Ctrl+Y'), t.redo, redoBtn)
    shortcut('Shift+Del', t.clear, clearBtn)
    shortcut(colorKey + ' / Shift+' + colorKey, t.color)
    shortcut(widthKeys(l), t.width)
    shortcut('Ctrl+V', t.paste)
    shortcut('Ctrl+Enter', t.send)
    shortcut('Esc', t.collapse)
    q('.tkeys').textContent = toolKeysShort(l)
    q('.wkeys').textContent = widthKeys(l)
    help.innerHTML = `<h4>${t.help} · ${t[l]}</h4>` + lines.join('')
  }

  syncLayoutUI(layout)
  void store.loadLayout().then(syncLayoutUI).catch(() => {})
  const unsubscribe = store.onLayoutChange?.(syncLayoutUI)
  layoutEl.onchange = () => {
    syncLayoutUI(layoutEl.value as Layout)
    void store.saveLayout(layout).catch(() => {})
    canvas.focus()
  }
  q('.kbtn').onclick = () => { help.hidden = !help.hidden }
  isolateKeys(root)
  for (const key of ['keydown', 'keypress', 'keyup']) root.addEventListener(key, e => e.stopPropagation())
  root.addEventListener('keydown', (e) => {
    if (e.isComposing || e.target === tinInput) return
    if (q('.wrap').classList.contains('editing')) {
      if (e.key === 'Escape') { e.preventDefault(); q('[data-ed="cancel"]').click() }
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      if (!help.hidden) help.hidden = true
      else collapse()
      return
    }
    const typing = editableTarget(e) || (e.target as Element)?.tagName === 'SELECT'
    const mod = e.ctrlKey || e.metaKey
    const code = e.code

    if (mod && (code === 'Enter' || code === 'NumpadEnter')) { e.preventDefault(); sendBtn.click(); return }
    if (mod && code === 'KeyZ') { if (typing) return; e.preventDefault(); if (e.shiftKey) ann.redo(); else ann.undo(); return }
    if (mod && code === 'KeyY') { if (typing) return; e.preventDefault(); ann.redo(); return }
    if (mod) return // Ctrl+V and every other browser combo belongs to the browser

    if (typing || e.altKey) return
    if (e.key === '?' || (code === 'Slash' && e.shiftKey)) { e.preventDefault(); help.hidden = !help.hidden; return }
    if (UNDO_CODES[layout].includes(code)) { e.preventDefault(); ann.undo(); return }
    if (REDO_CODES[layout].includes(code)) { e.preventDefault(); ann.redo(); return }
    if (e.shiftKey && (code === 'Delete' || code === 'Backspace')) { e.preventDefault(); ann.clearAll(); return }
    const tool = TOOL_LAYOUTS[layout][code]
    if (tool) { e.preventDefault(); ann.setTool(tool); return }
    const w = WIDTH_LAYOUTS[layout][code]
    if (w) { e.preventDefault(); pickWidth(w); return }
    if (code === COLOR_CODE) {
      e.preventDefault()
      const cur = DEFAULT_COLORS.indexOf(ann.color)
      pickColor(DEFAULT_COLORS[(cur + (e.shiftKey ? -1 : 1) + DEFAULT_COLORS.length) % DEFAULT_COLORS.length]!)
    }
  })

  return { ann, unsubscribe }
}
