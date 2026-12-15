import { mountFeedback } from '@th/core/feedback'
import { extensionOptions } from '@/lib/feedback'
import { listenForOwner } from '@/lib/owner'
import { getConfig } from '@/lib/config'
import { requestBundle } from '@/lib/bridge'
import { loadDraft, hasContent, type Draft } from '@/lib/draft'
import { startReplay, bindVisibility, snapshotReplay, recorderDiag } from '@/lib/replay'

// The in-page overlay. Lives in a shadow root so the host site's CSS can't touch it. Background hands us a
// screenshot; we let the tester draw / annotate / note, then post it (via background) to the collector.
export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  main() {
    // Idempotent load guard: the declarative injection and the background warm-up / on-demand injection can
    // both target the same frame (they share this isolated-world global). Run the setup exactly once so we
    // never end up with two rrweb recorders or two overlay listeners.
    const g = globalThis as unknown as { __thLoaded?: boolean }
    if (g.__thLoaded) return
    g.__thLoaded = true

    // Start buffering the last ~2 min of DOM replay immediately (opt-out via popup). Runs in the isolated
    // world but observes the shared DOM, which is all rrweb needs.
    getConfig()
      .then((c) => {
        // Login may navigate to /extension/owner without loading a new document.
        if (window === window.top && location.origin === new URL(c.collectorUrl).origin) listenForOwner()
        if (!c.recordReplay) return
        startReplay()
        bindVisibility() // only the foreground tab records — background tabs cost nothing
      })
      .catch(() => {})

    let open = false
    let liveTakeover: (() => Promise<void>) | null = null
    const origin = location.origin

    // One path to a mounted overlay, so the shortcut and the automatic post-reload restore are wired
    // identically. The `open` flag is raised synchronously, before the first await, so two triggers landing
    // back-to-back cannot mount two overlays.
    const openOverlay = async (shot: string, draft: Draft | null): Promise<void> => {
      if (open) return
      open = true
      // Snapshot the repro bundle (action trail/console/net) at trigger — before the overlay mounts — so the
      // tester's own clicks on our UI don't pollute it. The REPLAY, however, is snapshotted at SEND time (the
      // overlay is block-classed out of the recording): this way a recorder that only just started on a freshly
      // injected tab still has produced frames by the time the report is sent, instead of an empty capture.
      const context = await requestBundle().catch(() => null)
      const editor = mountFeedback({
        ...extensionOptions(() => undefined, recorderDiag),
        origin, pageUrl: location.href, shot, context, draft,
        snapshot: requestBundle,
        replay: {
          snapshot: snapshotReplay,
          async player(events, root) {
            const { Replayer } = await import('rrweb')
            return new Replayer(events as never, { root, skipInactive: false, mouseTail: false })
          },
        },
        async openWindow() {
          const res = await chrome.runtime.sendMessage({ type: 'TH_EDITOR_OPEN', fresh: false })
          if (!res?.ok) throw new Error(res?.error)
        },
        onClose() { liveTakeover = null; open = false },
      })
      liveTakeover = editor.takeover
      await editor.ready.catch(() => editor.destroy())
    }

    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg?.type === 'TH_OPEN' && !open) {
        void loadDraft(origin)
          .catch(() => null)
          .then((draft) => openOverlay(msg.shot as string, draft))
        return undefined
      }
      // The editor window has no access to the page's MAIN-world probe; this content script owns that bridge,
      // so it answers on the window's behalf.
      if (msg?.type === 'TH_CTX') {
        requestBundle()
          .then((bundle) => sendResponse({ ok: true, bundle }))
          .catch((e) => sendResponse({ ok: false, error: String(e) }))
        return true
      }
      // The standalone window is about to open: whatever is on screen here must be in the draft first, and
      // this overlay must stop writing to it afterwards.
      if (msg?.type === 'TH_ED_TAKEOVER') {
        const hand = liveTakeover
        if (!hand) { sendResponse({ ok: true, had: false }); return undefined }
        hand()
          .then(() => sendResponse({ ok: true, had: true }))
          .catch((e) => sendResponse({ ok: false, error: String(e) }))
        return true
      }
      return undefined
    })

    // A capture that was on screen when the page died comes BACK on its own. The site under test is a dev
    // server that reloads on every save; making the tester press the shortcut again would look exactly like
    // the work had been lost, which is the failure this whole store exists to remove. Top frame only — every
    // iframe runs this same script, and one overlay per page is one too many already.
    if (window.top === window) {
      void (async () => {
        const draft = await loadDraft(origin).catch(() => null)
        if (!draft?.open || !hasContent(draft)) return
        // Only the SAME page coming back counts as "the page died under me". Navigating elsewhere on the site
        // is a deliberate move, and having the overlay pop up on every page of the origin for the rest of the
        // day would be its own kind of broken — the draft is still there, one shortcut press away.
        if (draft.pageUrl !== location.href) return
        let shot = draft.shot?.dataUrl ?? ''
        if (!shot) {
          const res = await chrome.runtime.sendMessage({ type: 'TH_SHOT' }).catch(() => null)
          if (res?.ok && res.shot) shot = res.shot as string
        }
        await openOverlay(shot, draft)
      })()
    }
  },
})
