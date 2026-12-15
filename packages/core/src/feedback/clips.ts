import { spanSeconds, trimClip, type RREvent } from './replay'
import type { Draft, DraftVideo } from './draft'
import type { Labels } from './labels'
import type { renderFeedback } from './view'

type Replayerish = {
  play: (offset?: number) => void
  pause: (offset?: number) => void
  destroy?: () => void
  getMetaData: () => { totalTime: number }
}

export type ReplaySource = {
  snapshot(): RREvent[]
  player(events: RREvent[], root: HTMLElement): Promise<Replayerish>
}

export const fmtT = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export function bindClips(q: ReturnType<typeof renderFeedback>, t: Labels, replay: ReplaySource | undefined,
  videoSrc: (url: string) => Promise<string>, persist: () => void, tell: (text: string, style?: string) => void) {
  const root = q('dialog')
  const card = q('.wrap')
  let video: DraftVideo | null = null
  let trim: Draft['trim'] = null
  let attach = true
  let frozen: RREvent[] | null = null
  const replaySource = () => frozen ?? replay?.snapshot() ?? []
  const spanOf = spanSeconds
  const recstEl = q<HTMLElement>('.recst')
  const clipBox = q<HTMLElement>('.clip')
  const clipQ = q<HTMLElement>('.clipq')
  const clipSt = q<HTMLElement>('.clipst')
  const edStage = q<HTMLElement>('.edstage')
  const edPlay = q<HTMLButtonElement>('.edplay')
  const edSeek = q<HTMLInputElement>('.edseek')
  const edSel = q<HTMLElement>('.edsel')
  const edCur = q<HTMLElement>('.edcur')
  const edTot = q<HTMLElement>('.edtot')
  const edSum = q<HTMLElement>('.edsum')

  function selectedClip(): { events: RREvent[]; trim?: { from: number; to: number } } {
    if (!attach) return { events: [] }
    const evs = replaySource()
    const total = spanOf(evs)
    if (!trim || total < 1) return { events: evs }
    const res = trimClip(evs, trim.from, trim.to)
    return { events: res.events, trim: { from: Math.max(0, trim.from - res.from), to: Math.max(0, trim.to - res.from) } }
  }


  function updateClipPanel() {
    const total = video?.seconds ?? spanOf(replaySource())
    const available = !!video || total >= 1
    clipBox.classList.toggle('on', available)
    q('.vdrop').hidden = !video
    const name = video ? t.video : t.replay
    recstEl.className = 'recst ' + (available && attach ? 'ok' : 'warn')
    recstEl.textContent = !available ? '⚠ ' + t.noRecording : attach ? `🎬 ${name} ${fmtT(total)}` : t.excluded
    clipQ.textContent = name + ' · ' + fmtT(total) + (video ? ` · ${(video.bytes / 1e6).toFixed(1)} MB` : '')
    clipSt.className = attach ? 'clipst' : 'clipst off'
    clipSt.textContent = !attach ? t.excluded : trim ? fmtT(trim.from) + ' – ' + fmtT(trim.to) : t.all
  }

  function restore(d: Partial<Draft>) {
    video = d.video ?? null
    trim = video ? d.trim : null
    attach = d.attach ?? true
    frozen = null
    updateClipPanel()
  }
  q('.vdrop').onclick = () => {
    if (!confirm(t.dropAsk)) return
    restore({ attach: false })
    persist()
  }
  root.querySelectorAll('[data-clip]').forEach((el) =>
    el.addEventListener('click', () => {
      const act = (el as HTMLElement).dataset.clip
      if (act === 'none') { attach = false; trim = null; frozen = null; updateClipPanel(); persist() }
      else if (act === 'all') { attach = true; trim = null; frozen = null; updateClipPanel(); persist() }
      else if (act === 'edit') void openEditor().catch(() => { closeEditor(); tell(t.playFailed, 'err') })
    }),
  )

  let rep: Replayerish | null = null
  let objectURL: string | undefined
  let vid: HTMLVideoElement | null = null // the <video> when trimming a real recording
  let isVideoEditor = false
  let edFit: (() => void) | null = null
  let edTimer: ReturnType<typeof setInterval> | null = null
  let edTotal = 0
  let edIn = 0
  let edOut = 0
  let edPlaying = false
  let edStartWall = 0
  let edStartOff = 0
  let edPreviewTo = 0 // when previewing the selection, stop here

  const edPos = () =>
    isVideoEditor
      ? (vid?.currentTime ?? 0)
      : edPlaying
        ? Math.min(edTotal, edStartOff + (performance.now() - edStartWall) / 1000)
        : (Number(edSeek.value) / 1000) * edTotal

  function edPaint() {
    const pos = edPos()
    edSeek.value = String(edTotal ? Math.round((pos / edTotal) * 1000) : 0)
    edCur.textContent = fmtT(pos)
    edTot.textContent = fmtT(edTotal)
    const l = edTotal ? (edIn / edTotal) * 100 : 0
    const w = edTotal ? ((edOut - edIn) / edTotal) * 100 : 100
    edSel.style.left = `calc(${l}% )`
    edSel.style.width = `calc(${w}% )`
    edSum.innerHTML = `<b>${fmtT(edIn)} – ${fmtT(edOut)}</b> · ${fmtT(Math.max(0, edOut - edIn))}`
  }

  function edSeekTo(sec: number, keepPlaying = false) {
    const s = Math.max(0, Math.min(edTotal, sec))
    if (isVideoEditor) {
      if (vid) vid.currentTime = s
      edSeek.value = String(edTotal ? Math.round((s / edTotal) * 1000) : 0)
      edPaint()
      return
    }
    if (keepPlaying && edPlaying) { edStartOff = s; edStartWall = performance.now(); rep?.play(s * 1000) }
    else { edPlaying = false; edPlay.textContent = '▶'; rep?.pause(s * 1000); edSeek.value = String(edTotal ? Math.round((s / edTotal) * 1000) : 0) }
    edPaint()
  }

  function edToggle(from?: number, until?: number) {
    if (isVideoEditor) {
      if (!vid) return
      if (!vid.paused) { vid.pause(); return }
      if (from != null) vid.currentTime = from
      else if (vid.currentTime >= edTotal - 0.15) vid.currentTime = 0
      edPreviewTo = until ?? 0
      void vid.play().catch(() => { closeEditor(); tell(t.playFailed, 'warn') })
      return
    }
    if (edPlaying) { edPlaying = false; edPlay.textContent = '▶'; rep?.pause(edPos() * 1000); return }
    const start = from ?? (edPos() >= edTotal - 0.15 ? 0 : edPos())
    edPreviewTo = until ?? 0
    edStartOff = start
    edStartWall = performance.now()
    edPlaying = true
    edPlay.textContent = '⏸'
    rep?.play(start * 1000)
  }

  // Trim the RECORDED VIDEO: a plain <video> with in/out marks. The editor used to show the DOM replay even
  // after a video was recorded — two different mechanisms, and the DOM one is exactly the thing that plays
  // back without the page's content. What you trim here is what you watched.
  async function openVideoEditor() {
    if (!video) return
    card.classList.add('editing')

    edStage.innerHTML = ''
    const v = document.createElement('video')
    const url = video.blob ? (objectURL = URL.createObjectURL(video.blob)) : await videoSrc(video.url)
    if (!card.classList.contains('editing')) return
    v.src = url
    v.addEventListener('error', () => { closeEditor(); tell(t.playFailed, 'warn') })
    v.preload = 'metadata'
    v.playsInline = true
    v.style.cssText = 'display:block; width:100%; height:100%; object-fit:contain; background:#000;'
    edStage.appendChild(v)
    tell('')

    edTotal = video.seconds || 0
    edIn = trim ? trim.from : 0
    edOut = trim ? trim.to : edTotal
    isVideoEditor = true
    vid = v

    v.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(v.duration) && v.duration > 0) edTotal = v.duration
      edOut = trim ? trim.to : edTotal
      edPaint()
    })
    v.addEventListener('timeupdate', () => {
      if (edPreviewTo && v.currentTime >= edPreviewTo) { v.pause(); edPreviewTo = 0 }
      edPaint()
    })
    v.addEventListener('play', () => { edPlaying = true; edPlay.textContent = '⏸' })
    v.addEventListener('pause', () => { edPlaying = false; edPlay.textContent = '▶' })
    edPaint()
  }

  async function openEditor() {
    if (video) return openVideoEditor() // a real recording beats the DOM buffer
    const evs = replaySource()
    if (!replay || spanOf(evs) < 1) return
    frozen = evs
    isVideoEditor = false
    card.classList.add('editing')

    edTotal = spanOf(evs)
    edIn = trim ? trim.from : 0
    edOut = trim ? trim.to : edTotal
    edStage.innerHTML = ''
    tell('')

    try {
      rep = await replay.player(evs, edStage)
      if (!card.classList.contains('editing')) { rep.destroy?.(); return }
      rep.pause(0)
      // rrweb renders at the recorded viewport; scale it into the editor stage.
      const meta = evs.find((e) => e.type === 4) as { data?: { width?: number; height?: number } } | undefined
      const w = meta?.data?.width || 1280
      const h = meta?.data?.height || 720
      const wrap = edStage.querySelector('.replayer-wrapper') as HTMLElement | null
      // Fit BOTH axes: scaling by width alone let a tall page overflow the stage, so the tester saw only the
      // top-left part of what they were trimming. The stage is then sized to the scaled frame exactly (and
      // centred), so there is no dead space and nothing is cropped.
      // Scale the recorded frame to whatever the stage actually is (CSS flex gives it the leftover space) and
      // centre it. Reads the live box each time, so it stays correct on resize.
      edFit = () => {
        const wr = wrap ?? (edStage.querySelector('.replayer-wrapper') as HTMLElement | null)
        if (!wr) return
        const availW = edStage.clientWidth || 900
        const availH = edStage.clientHeight || 400
        const scale = Math.min(availW / w, availH / h) // may exceed 1: a small recording should fill the stage
        wr.style.transform = `translate(-50%, -50%) scale(${scale})`
      }
      edFit()
      // rrweb finishes laying the iframe out asynchronously; re-fit right after so the first frame is never
      // left at the wrong size, and keep fitting while the editor is open.
      requestAnimationFrame(() => edFit?.())
      setTimeout(() => edFit?.(), 200)
      window.addEventListener('resize', edFit)
      edPaint()
      if (edTimer) clearInterval(edTimer)
      edTimer = setInterval(() => {
        if (!edPlaying) return
        const pos = edPos()
        if ((edPreviewTo && pos >= edPreviewTo) || pos >= edTotal) { edPlaying = false; edPlay.textContent = '▶'; rep?.pause((edPreviewTo || edTotal) * 1000); edPreviewTo = 0 }
        edPaint()
      }, 100)
    } catch (e) {
      tell(t.playFailed, 'err')
      closeEditor()
    }
  }

  function closeEditor() {
    if (edTimer) { clearInterval(edTimer); edTimer = null }
    if (edFit) { window.removeEventListener('resize', edFit); edFit = null }
    edPlaying = false
    edPreviewTo = 0
    try { vid?.pause() } catch {}
    vid = null
    if (objectURL) URL.revokeObjectURL(objectURL)
    objectURL = undefined
    isVideoEditor = false
    try { rep?.pause(); rep?.destroy?.() } catch {}
    rep = null
    if (!trim) frozen = null
    edSeek.value = '0'
    edPlay.textContent = '▶'
    edStage.removeAttribute('style')
    edStage.innerHTML = ''
    card.classList.remove('editing')
    updateClipPanel()
  }

  edPlay.addEventListener('click', () => edToggle())
  edSeek.addEventListener('input', () => edSeekTo((Number(edSeek.value) / 1000) * edTotal, true))
  root.querySelectorAll('[data-ed]').forEach((el) =>
    el.addEventListener('click', () => {
      const act = (el as HTMLElement).dataset.ed
      if (act === 'in') { edIn = Math.max(0, Math.min(edPos(), edOut - 0.5)); edPaint() }
      else if (act === 'out') { edOut = Math.min(edTotal, Math.max(edPos(), edIn + 0.5)); edPaint() }
      else if (act === 'preview') { edSeekTo(edIn); edToggle(edIn, edOut) }
      else if (act === 'reset') { edIn = 0; edOut = edTotal; edPaint() }
      else if (act === 'cancel') closeEditor()
      else if (act === 'drop') { attach = false; trim = null; closeEditor(); persist() }
      else if (act === 'save') {
        attach = true
        trim = edIn <= 0.2 && edOut >= edTotal - 0.2 ? null : { from: edIn, to: edOut }
        closeEditor()
        persist()
      }
    }),
  )

  const timer = replay && setInterval(updateClipPanel, 1500)
  return {
    restore,
    draft: () => ({ video, attach, trim }),
    selected: () => video ? { events: [], trim: undefined } : selectedClip(),
    dispose() {
      if (timer) clearInterval(timer)
      closeEditor()
    },
  }
}
