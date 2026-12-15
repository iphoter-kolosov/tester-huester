import { ImageAnnotator, type Prim } from '../annotator'
import type { Draft } from './draft'
import type { Labels } from './labels'
import type { renderFeedback } from './view'

// The collector stores at most this many attachments per report (MAX_ATTACHMENTS in @th/db). Refusing the
// eleventh here, out loud, beats letting the tester annotate one the server would silently drop.
const MAX_ATTACHMENTS = 10
// Images larger than this are downscaled and recompressed. A pasted 4K PNG is ~8 MB of base64 in the draft,
// and ten of them would turn every autosave into a multi-second write.
const NORMALIZE_ABOVE_BYTES = 900_000
const MAX_IMAGE_EDGE = 2560
const STORE_QUALITY = 0.9 // higher than the export quality on purpose: this copy is re-encoded once more
const EXPORT_QUALITY = 0.9
// One entry per image in the strip. items[0] is the report's main screenshot; items[1..] are its attachments
// in the order the reader will see them numbered. `base` is the backdrop WITHOUT markup and `prims` is the
// markup, split for the same reason the draft splits them: a crop replaces the backdrop.
type Item = { id: string; base: string; prims: Prim[]; caption: string }

const uid = (): string => 'a' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4)
function decode(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const im = new Image()
    im.onload = () => resolve(im)
    im.onerror = () => reject(new Error('image decode failed'))
    im.src = dataUrl
  })
}

// Bound what one attachment costs in storage and on the wire. Small images are kept byte for byte, so a crisp
// PNG of a dialog stays crisp; only genuinely large captures are downscaled and re-encoded.
async function normalizeImage(dataUrl: string): Promise<string> {
  if (dataUrl.length < NORMALIZE_ABOVE_BYTES) return dataUrl
  const im = await decode(dataUrl)
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(im.naturalWidth, im.naturalHeight))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(im.naturalWidth * scale))
  c.height = Math.max(1, Math.round(im.naturalHeight * scale))
  c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', STORE_QUALITY)
}

function fileToDataUrl(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(new Error('file read failed'))
    r.readAsDataURL(f)
  })
}

export function bindFrames(q: ReturnType<typeof renderFeedback>, ann: ImageAnnotator, t: Labels,
  persist: (immediate?: boolean) => void, tell: (message: string, style?: string) => void) {
  const dialog = q<HTMLDialogElement>('dialog')
  const canvas = q<HTMLCanvasElement>('.canvas')
  const strip = q('.strip')
  const cntEl = q('.cnt')
  const capWrap = q('.capwrap')
  const capIn = q<HTMLInputElement>('.capin')
  const noimg = q('.noimg')
  const fileIn = q<HTMLInputElement>('.filein')
  const dropEl = q('.drop')
  let items: Item[] = []
  let sel = 0
  let activeDims = ''
  let cropped = false
  let hydrating = false
  let lastPrimSig = ''
  let pending = 0
  let queue = Promise.resolve()

  // Serialize decodes. A slow image must never land in the next thumbnail or replace a newer capture.
  function enqueue(task: () => Promise<void>) {
    pending++
    queue = queue.then(task).catch(() => tell(t.invalidImage, 'err')).finally(() => { pending-- })
    return queue
  }

  async function restore(draft: Draft | null, base: string) {
    items = [{ id: 'main', base, prims: (draft?.prims ?? []) as Prim[], caption: '' },
      ...(draft?.attachments ?? []).map(a => ({ ...a, prims: a.prims as Prim[] }))]
    cropped = !!draft?.cropped
    stripNodes.clear()
    await select(0)
  }

  async function replace(base: string) {
    items[0] = { id: 'main', base, prims: [], caption: '' }
    stripNodes.delete('main')
    cropped = false
    await select(0)
    persist()
  }

  async function addImage(url: string, caption = '') {
    if (items.length > MAX_ATTACHMENTS) { tell(t.limit, 'warn'); return }
    const base = await normalizeImage(url)
    await decode(base)
    if (!items[0]!.base) return replace(base)
    items.push({ id: uid(), base, prims: [], caption })
    await select(items.length - 1)
    persist()
  }

  function addFiles(list: FileList | File[]) {
    const files = [...list].filter(f => f.type.startsWith('image/'))
    if (!files.length) { tell(t.invalidImage, 'warn'); return }
    for (const file of files.slice(0, MAX_ATTACHMENTS + 1)) {
      void enqueue(async () => addImage(await fileToDataUrl(file)))
    }
  }

  // ── the strip ────────────────────────────────────────────────────────────────────────────────────────────
  // Thumbnails show the BASE image plus a count of the markup on it. Baking markup into every thumbnail would
  // mean re-rendering ten canvases on every stroke; the "✎ N" badge says the same thing for free and stays
  // truthful after a restore, before any item has been opened.
  //
  // Nodes are cached per item and reused: rebuilding the strip's innerHTML on every stroke would make the
  // browser re-decode up to eleven multi-megabyte data URLs each time.
  const stripNodes = new Map<string, HTMLElement>()

  function buildStripNode(it: Item, index: number): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'shitem'
    const pic = it.base ? `<img alt="" />` : '<span class="no">—</span>'
    const ops = index === 0
      ? ''
      : `<div class="shops">
           <button data-op="up" title="${t.up}">▲</button>
           <button data-op="down" title="${t.down}">▼</button>
           <button class="del" data-op="del" title="${t.remove}">✕</button>
         </div>`
    wrap.innerHTML = `<button class="sh" data-op="sel">${pic}<span class="n"></span><span class="marks"></span><span class="cap"></span></button>${ops}`
    const image = wrap.querySelector('img')
    if (image) image.src = it.base
    wrap.dataset.base = String(it.base.length)
    return wrap
  }

  function renderStrip(): void {
    const n = items.length - 1
    cntEl.textContent = `${n} / ${MAX_ATTACHMENTS}`
    cntEl.className = n >= MAX_ATTACHMENTS ? 'cnt full' : 'cnt'

    const live = new Set<string>()
    const frag = document.createDocumentFragment()
    items.forEach((it, i) => {
      live.add(it.id)
      let node = stripNodes.get(it.id)
      // A crop replaces the picture, so the cached <img> has to be rebuilt when the base changes.
      if (!node || node.dataset.base !== String(it.base.length) || (i === 0) !== !node.querySelector('.shops')) {
        node = buildStripNode(it, i)
        stripNodes.set(it.id, node)
      }
      const sh = node.querySelector('.sh') as HTMLElement
      sh.classList.toggle('on', i === sel)
      sh.title = i === 0 ? t.main : `${t.attachment} ${i}`
      ;(node.querySelector('.n') as HTMLElement).textContent = i === 0 ? t.main : String(i)
      const marks = node.querySelector('.marks') as HTMLElement
      marks.textContent = it.prims.length ? `✎ ${it.prims.length}` : ''
      marks.hidden = !it.prims.length
      const cap = node.querySelector('.cap') as HTMLElement
      cap.hidden = i === 0
      cap.textContent = it.caption.trim() || t.noCaption
      cap.classList.toggle('empty', !it.caption.trim())
      const ups = node.querySelectorAll<HTMLButtonElement>('[data-op="up"], [data-op="down"]')
      if (ups.length === 2) {
        ups[0]!.disabled = i <= 1
        ups[1]!.disabled = i >= items.length - 1
      }
      node.dataset.i = String(i)
      frag.appendChild(node)
    })
    for (const id of [...stripNodes.keys()]) if (!live.has(id)) stripNodes.delete(id)
    strip.replaceChildren(frag)
  }

  strip.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('[data-op]') as HTMLElement | null
    if (!btn) return
    const i = Number((btn.closest('.shitem') as HTMLElement | null)?.dataset.i)
    if (!Number.isFinite(i)) return
    if (pending) return
    const op = btn.dataset.op
    if (op === 'sel') { void enqueue(() => select(i)); return }
    if (op === 'up' && i > 1) { swap(i, i - 1); return }
    if (op === 'down' && i < items.length - 1) { swap(i, i + 1); return }
    if (op === 'del') void enqueue(() => removeItem(i))
  })

  function swap(a: number, b: number): void {
    const tmp = items[a]!
    items[a] = items[b]!
    items[b] = tmp
    if (sel === a) sel = b
    else if (sel === b) sel = a
    renderStrip()
    persist()
  }

  async function removeItem(i: number): Promise<void> {
    const it = items[i]
    if (!it || i === 0) return
    if (!confirm(t.removeAsk)) return
    items.splice(i, 1)
    stripNodes.delete(it.id)
    const next = Math.min(sel > i ? sel - 1 : sel, items.length - 1)
    await select(next)
    persist()
  }

  // ── selection ────────────────────────────────────────────────────────────────────────────────────────────
  async function select(i: number): Promise<void> {
    sel = Math.max(0, Math.min(items.length - 1, i))
    const it = items[sel]!
    hydrating = true
    if (it.base) {
      canvas.hidden = false
      noimg.classList.remove('on')
      try {
        await ann.setImage(it.base)
        ann.setPrims(it.prims)
      } catch {
        canvas.hidden = true
        noimg.classList.add('on')
        tell(t.invalidImage, 'err')
      }
      activeDims = `${canvas.width}x${canvas.height}`
    } else {
      canvas.hidden = true
      noimg.classList.add('on')
      activeDims = ''
    }
    hydrating = false
    lastPrimSig = activeDims + '|' + JSON.stringify(it.prims)
    capWrap.classList.toggle('on', sel > 0)
    capIn.value = it.caption
    renderStrip()
  }

  capIn.addEventListener('input', () => {
    const it = items[sel]
    if (!it || sel === 0) return
    it.caption = capIn.value
    persist(false)
  })
  // Repainting the strip on every keystroke would re-decode the thumbnails; the caption lands there on blur.
  capIn.addEventListener('change', () => renderStrip())
  capIn.addEventListener('blur', () => renderStrip())

  q<HTMLElement>('[data-add="file"]').addEventListener('click', () => fileIn.click())
  fileIn.addEventListener('change', () => {
    if (fileIn.files?.length) void addFiles(fileIn.files)
    fileIn.value = '' // so picking the same file twice in a row still fires change
  })
  dialog.addEventListener('paste', (e: ClipboardEvent) => {
    const cbItems = e.clipboardData?.items
    if (!cbItems) return
    const files: File[] = []
    for (let i = 0; i < cbItems.length; i++) {
      const it = cbItems[i]!
      if (it.kind !== 'file' || !it.type.startsWith('image/')) continue
      const f = it.getAsFile()
      if (f) files.push(f)
    }
    if (!files.length) return // a plain text paste must keep working in the note and caption fields
    e.preventDefault()
    void addFiles(files)
  })

  let dragDepth = 0
  dialog.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; dropEl.classList.add('on') })
  dialog.addEventListener('dragover', (e) => e.preventDefault())
  dialog.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) dropEl.classList.remove('on') })
  dialog.addEventListener('drop', (e) => {
    e.preventDefault()
    dragDepth = 0
    dropEl.classList.remove('on')
    const f = e.dataTransfer?.files
    if (f?.length) void addFiles(f)
  })

  function changed() {
    const it = items[sel]
    if (hydrating || !it?.base || canvas.hidden) return
    const dims = `${canvas.width}x${canvas.height}`
    const prims = ann.getPrims()
    const sig = dims + '|' + JSON.stringify(prims)
    if (sig === lastPrimSig) return
    lastPrimSig = sig
    if (activeDims !== dims) {
      activeDims = dims
      it.base = ann.toBaseDataURL(STORE_QUALITY)
      stripNodes.delete(it.id)
      if (!sel) cropped = true
    }
    it.prims = prims
    renderStrip()
    persist()
  }

  // Flatten offscreen so a rejected send leaves the active frame and its undo stack intact.
  async function flatten(it: Item) {
    if (!it.base) return ''
    const renderer = new ImageAnnotator(document.createElement('canvas'))
    await renderer.setImage(it.base)
    renderer.setPrims(it.prims)
    return renderer.toDataURL(EXPORT_QUALITY)
  }

  return {
    restore, replace, changed, flatten,
    add: (url: string, caption?: string) => enqueue(() => addImage(url, caption)),
    get main() { return items[0]! },
    get attachments() { return items.slice(1) },
    get cropped() { return cropped },
    get busy() { return pending > 0 },
  }
}
