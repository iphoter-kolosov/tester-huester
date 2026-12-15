import type { FeedbackReport } from '@th/core/feedback'
import { sendReport, uploadMedia } from './passClient'

export function embedPayload(report: FeedbackReport) {
  const { note, type, screenshot, attachments, video, videoTrim, context, pageUrl } = report
  return {
    note, type, screenshot, attachments, context, pageUrl, proj: null,
    viewport: context?.env.viewport, userAgent: context?.env.userAgent,
    videoTrim, videoSeconds: video?.seconds, videoFrames: video?.frames,
  }
}

// A retry with the same clip can reuse its successful upload, never its pass.
const uploaded = new WeakMap<Blob, string>()
export async function sendFeedback(request: typeof fetch, endpoint: string, report: FeedbackReport, takePass: () => Promise<string>) {
  const body = embedPayload(report)
  const clip = report.video?.blob
  let videoUrl: string | undefined
  if (clip) {
    videoUrl = uploaded.get(clip) ?? await uploadMedia(request, endpoint, clip, takePass)
    uploaded.set(clip, videoUrl)
  }
  // Inline small attachments. Move larger sets out of the 12 MiB JSON budget, one fresh pass per file.
  const attachments: ({ image: string; caption: string } | { url: string; caption: string })[] = []
  let budget = 11 * 1024 * 1024 - JSON.stringify({ ...body, attachments: [] }).length
  for (const { image, caption } of body.attachments) {
    if (image.length < budget) {
      budget -= image.length
      attachments.push({ image, caption })
    } else {
      const bytes = Uint8Array.from(atob(image.slice(image.indexOf(',') + 1)), char => char.charCodeAt(0))
      const blob = new Blob([bytes], { type: 'image/jpeg' }) // feedback/frames flattens every attachment as JPEG
      attachments.push({ url: await uploadMedia(request, endpoint, blob, takePass), caption })
    }
  }
  return sendReport(request, endpoint, { ...body, attachments, videoUrl }, takePass)
}
