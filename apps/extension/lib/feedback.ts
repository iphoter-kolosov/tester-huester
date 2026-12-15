import type { ReproBundle } from '@th/core'
import type { FeedbackOptions, FeedbackReport } from '@th/core/feedback'
import { ru } from '@th/core/feedback/labels'
import { getConfig, uploadHeaders, type Config } from './config'
import { drafts, type DraftVideo } from './draft'
import { loadLayout, saveLayout, onLayoutChange } from './layout'
import { buildReport } from './report'
import { newerRelease } from './update'
import { spanSeconds } from '@th/core/feedback/replay'

const UPLOAD_MAX_BYTES = 12 * 1024 * 1024
const version = () => chrome.runtime.getManifest().version

function dataUrlToBlob(dataUrl: string): Blob {
  const [head, b64] = dataUrl.split(',')
  const mime = /data:([^;]+)/.exec(head ?? '')?.[1] ?? 'image/jpeg'
  const bin = atob(b64 ?? '')
  const buf = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i)
  return new Blob([buf], { type: mime })
}

// Upload the bytes and keep only the URL: ten inline images would make the ingest body tens of megabytes.
// Returns null on any failure so the caller can fall back to inlining rather than dropping the picture.
async function uploadImage(config: Config, dataUrl: string): Promise<string | null> {
  try {
    const blob = dataUrlToBlob(dataUrl)
    if (blob.size > UPLOAD_MAX_BYTES) return null
    const res = await fetch(config.collectorUrl.replace(/\/+$/, '') + '/api/upload/image', {
      method: 'POST',
      headers: { 'content-type': blob.type, ...uploadHeaders(config) },
      redirect: 'error',
      body: blob,
    })
    const j = (await res.json().catch(() => null)) as { ok?: boolean; url?: string } | null
    return res.ok && j?.ok && j.url ? j.url : null
  } catch {
    return null
  }
}

// Gzip a string to base64 using the platform's CompressionStream (Chrome 80+). Returns '' when unavailable or
// on failure, so the caller can fall back to the uncompressed path rather than losing the recording.
async function gzipToBase64(s: string): Promise<string> {
  try {
    const CS = (globalThis as { CompressionStream?: new (f: string) => GenericTransformStream }).CompressionStream
    if (!CS) return ''
    const stream = new Blob([s]).stream().pipeThrough(new CS('gzip'))
    const buf = new Uint8Array(await new Response(stream).arrayBuffer())
    let bin = ''
    const CHUNK = 0x8000 // chunked to avoid blowing the argument limit on multi-MB clips
    for (let i = 0; i < buf.length; i += CHUNK) bin += String.fromCharCode(...buf.subarray(i, i + CHUNK))
    return btoa(bin)
  } catch {
    return ''
  }
}

async function submit(report: FeedbackReport, diag?: () => Record<string, unknown>) {
  const cfg = await getConfig()
  const { video, replay, context } = report
  const attachments = []
  for (const { image, caption } of report.attachments) {
    const url = await uploadImage(cfg, image)
    attachments.push(url ? { url, caption } : { image, caption })
  }
  const events = replay.events
  const json = events.length > 1 ? JSON.stringify(events) : ''
  const gz = json && await gzipToBase64(json)
  const replayGz = gz && gz.length <= 4 * Math.floor(4 * 1024 * 1024 / 3) && new Blob([json]).size <= 32 * 1024 * 1024 ? gz : undefined
  const raw = !gz && json && json.length < 4_000_000 ? events : undefined
  const dropped = json && !raw && !replayGz ? 'Запись слишком велика и не приложена' : undefined
  const env = context?.env
  const [w, h] = (env?.viewport ?? '').split('x').map(Number)
  const payload = buildReport({
    ingestKey: cfg.ingestKey, browserToken: cfg.browserToken, note: report.note, type: report.type,
    screenshot: report.screenshot || undefined, pageUrl: report.pageUrl,
    innerWidth: w || innerWidth, innerHeight: h || innerHeight, userAgent: env?.userAgent || navigator.userAgent,
    context: {
      ...context,
      diag: {
        ...diag?.(), source: diag ? 'overlay' : 'editor-window', bridge: !!context, caps: 'gz+trim+clip+cmt',
        extVersion: version(), probeAge: (context as { probeAge?: number } | null)?.probeAge ?? null,
        clipSpan: Math.round(spanSeconds(events)), attach: report.attach, trimmed: !!(report.videoTrim || replay.trim),
        replayBytes: json.length, gzBytes: gz.length, gzErr: json && !gz ? 'compression unavailable' : null,
        dropped: dropped ?? null, attachments: attachments.length,
      },
    } as ReproBundle,
  })
  const res = await chrome.runtime.sendMessage({
    type: 'TH_SEND', collectorUrl: cfg.collectorUrl, payload: {
      ...payload, attachments, replay: raw, replayGz, replayTrim: replay.trim,
      replayEvents: events.length, replayBytes: json.length,
      videoUrl: video?.url, videoSeconds: video ? Math.round(video.seconds) : undefined,
      videoTrim: report.videoTrim ?? undefined, videoFrames: video?.frames?.length ? video.frames : undefined,
    },
  })
  if (!res?.ok) throw new Error(ru.sendFailed + ' ' + (res?.message || res?.error || ''))
  const warning = res.attachments < attachments.length ? `${ru.missing} ${res.attachments} / ${attachments.length}` : dropped
  const link = cfg.collectorUrl.replace(/\/+$/, '') + '/r/' + encodeURIComponent(res.id)
  return { id: String(res.shortId || res.id), warning, link }
}

export function extensionOptions(tab: () => number | undefined, diag?: () => Record<string, unknown>) {
  return {
    t: ru, drafts, layout: { loadLayout, saveLayout, onLayoutChange },
    async capture() {
      const res = await chrome.runtime.sendMessage({ type: 'TH_SHOT', tabId: tab() })
      if (!res?.ok) throw new Error(ru.failed)
      return res.shot as string
    },
    async record() {
      const { collectorUrl } = await getConfig()
      const start = await chrome.runtime.sendMessage({ type: 'TH_VIDEO_START', tabId: tab(), maxSeconds: 300, collectorUrl })
      if (!start?.ok) throw new Error(ru.recordFailed)
      return {
        async stop(): Promise<DraftVideo> {
          const res = await chrome.runtime.sendMessage({ type: 'TH_VIDEO_STOP' })
          if (!res?.ok || !res.url) throw new Error(ru.recordFailed)
          return { url: res.url, seconds: Number(res.seconds || 0), bytes: Number(res.bytes || 0),
            capped: !!res.capped, frames: Array.isArray(res.frames) ? res.frames : [] }
        },
      }
    },
    videoSrc: async (url: string) => (await getConfig()).collectorUrl.replace(/\/+$/, '') + url,
    send: (report: FeedbackReport) => submit(report, diag),
    decorate(root: HTMLElement) {
      root.querySelector('.ver')!.textContent = 'v' + version()
      void getConfig().then(c => newerRelease(c.collectorUrl, version())).then(rel => {
        if (!rel || !root.isConnected) return
        const a = root.querySelector<HTMLAnchorElement>('.upd')!
        a.href = rel.url
        a.textContent = `⬆ Новая версия ${rel.version} — скачать`
        a.title = rel.notes.join('\n') + '\n\nРаспакуйте поверх папки расширения и нажмите ⟳ на chrome://extensions'
        a.classList.add('on')
      }).catch(() => {})
    },
  } satisfies Pick<FeedbackOptions, 't' | 'drafts' | 'layout' | 'capture' | 'record' | 'videoSrc' | 'send' | 'decorate'>
}
