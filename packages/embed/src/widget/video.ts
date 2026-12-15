import type { DraftVideo } from '@th/core/feedback/draft'
import type { Recording } from '@th/core/feedback/session'
import { viewportCanvas } from './screenshot'

// Screen sharing would also capture passwords, private panels and unrelated tabs.
// Feed only the same filtered viewport used for a still into the browser's video encoder.
export async function recordViewport(autoStop: () => void): Promise<Recording> {
  const mimeType = ['video/webm', 'video/mp4'].find(type => MediaRecorder.isTypeSupported(type))
  if (!mimeType) throw new Error('MediaRecorder unsupported')
  const ratio = Math.min(1, 1280 / innerWidth, 900 / innerHeight)
  const first = await viewportCanvas(ratio)
  const canvas = document.createElement('canvas')
  canvas.width = first.width + first.width % 2
  canvas.height = first.height + first.height % 2
  const ctx = canvas.getContext('2d', { alpha: false })!
  const stream = canvas.captureStream(6)
  const chunks: Blob[] = []
  const frames: DraftVideo['frames'] = []
  let bytes = 0
  let capped = false
  let failed = false
  let timer: number | undefined
  let finish!: () => void
  const finished = new Promise<void>(resolve => { finish = resolve })
  const cleanup = () => {
    window.clearTimeout(timer)
    stream.getTracks().forEach(track => track.stop())
  }
  const start = performance.now()
  const elapsed = () => (performance.now() - start) / 1000
  let recorder: MediaRecorder
  try {
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 800_000 })
    recorder.ondataavailable = ({ data }) => {
      if (!data.size) return
      bytes += data.size
      chunks.push(data)
      // Reserve space for the final encoder chunk under the 40 MiB raw upload limit.
      if (bytes >= 38 * 1024 * 1024 && recorder.state === 'recording') {
        capped = true
        autoStop()
      }
    }
    recorder.onerror = () => { failed = true; autoStop() }
    recorder.onstop = () => { cleanup(); finish() }
    recorder.start(500)
  } catch (e) {
    cleanup()
    throw e
  }

  function paint(frame: HTMLCanvasElement) {
    ctx.drawImage(frame, 0, 0, canvas.width, canvas.height)
    if (frames.length < 8 && elapsed() >= frames.length * 3) {
      frames.push({ at: elapsed(), dataUrl: canvas.toDataURL('image/jpeg', 0.6) })
    }
  }
  async function next() {
    try {
      const frame = await viewportCanvas(ratio)
      if (recorder.state === 'inactive') return
      paint(frame)
      timer = window.setTimeout(next, 160)
    } catch {
      failed = true
      autoStop()
    }
  }
  try {
    paint(first)
    timer = window.setTimeout(next, 160)
  } catch (e) {
    recorder.stop()
    cleanup()
    throw e
  }
  return {
    async stop() {
      const seconds = elapsed()
      window.clearTimeout(timer)
      if (recorder.state !== 'inactive') recorder.stop()
      await finished
      if (failed || !bytes) throw new Error('Recording failed')
      const blob = new Blob(chunks, { type: mimeType })
      return { blob, seconds, bytes, capped, frames }
    },
  }
}
