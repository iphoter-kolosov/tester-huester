import { record } from 'rrweb'
import { REPLAY_BLOCK_CLASS, sliceRecentEvents, spanSeconds, type RREvent } from '@th/core/feedback/replay'
export * from '@th/core/feedback/replay'

// Continuous rrweb DOM-replay recorder with a circular buffer — we always hold roughly the last ~2 minutes
// so a captured report can carry a replayable reconstruction of the moments leading to the bug. Not a video:
// it's a compact DOM event stream (one capture, two consumers — a human watches, an agent reads the timeline).
// Privacy-first: maskAllInputs is ON, so field values never enter the recording.

const CHECKOUT_MS = 60_000 // a fresh full snapshot every minute → clean trim boundaries
// Explicit clips:每 checkpoint is a whole new DOM snapshot, and a clip stitched from many of them replays
// badly (rrweb rebuilds the tree at each one; scrubbing across them can land on an empty frame). Two minutes
// keeps a typical repro to a SINGLE snapshot — playback fidelity beats fine-grained left-edge trimming.
const CLIP_CHECKPOINT_MS = 120_000
// The retrospective buffer is bounded by TIME, not by segment count: an idle tab produces few events, so
// four segments could span seven minutes and claim to be "the last 2 minutes". It is now a small safety net
// for CONTEXT only (the action trail lives elsewhere) — video comes from an explicit tab recording, so there
// is no reason to keep minutes of DOM events in every tab.
const RETENTION_MS = 30_000
const MAX_SEGMENTS = 4 // bound memory: keep at most ~4 minutes retained
const META = 4 // rrweb EventType.Meta

const RECORD_OPTS = {
  maskAllInputs: true,
  recordCanvas: false,
  collectFonts: false,
  sampling: { mousemove: 100, scroll: 150, media: 800, input: 'last' },
  blockClass: REPLAY_BLOCK_CLASS,
}

let matrix: RREvent[][] = [[]]
let stopFn: (() => void) | null = null
let lastError = '' // why the recorder isn't running, if it isn't — surfaced in the overlay and in the report

// Self-report of the recorder's actual state. Attached to reports so a capture that arrives without a replay
// explains ITSELF, instead of leaving us to guess from the absence of data.
export function recorderDiag(): Record<string, unknown> {
  const flat = matrix.flat()
  return {
    recording: !!stopFn,
    clipRecording: !!clipStopFn,
    bufferedEvents: flat.length,
    bufferedSeconds: Math.round(spanSeconds(flat)),
    segments: matrix.length,
    clipEvents: clipEvents?.length ?? 0,
    lastError: lastError || null,
  }
}

export function startReplay(): void {
  if (stopFn) return
  try {
    const stop = record({
      emit(event: RREvent, isCheckout?: boolean) {
        // Start a new ring segment on the checkout's META only. rrweb flags BOTH the Meta and the FullSnapshot
        // of a checkout with isCheckout, so splitting on every flagged event would put them in different
        // segments — halving the retained window and, worse, letting the ring drop a segment BETWEEN a snapshot
        // and its own mutations (the clip then boots from a snapshot whose node ids the mutations don't match,
        // and rrweb silently discards them → a frozen replay). One checkout = one segment keeps every segment
        // self-contained: [Meta, FullSnapshot, ...incrementals].
        if (isCheckout && event.type === META) {
          matrix.push([])
          if (matrix.length > MAX_SEGMENTS) matrix.shift()
          // Drop whole segments that fell out of the retention window, so the buffer really is "the last
          // ~2 minutes" and not however long four idle segments happen to cover.
          while (matrix.length > 1) {
            const seg = matrix[0]!
            const last = seg[seg.length - 1]
            if (last && event.timestamp - last.timestamp > RETENTION_MS) matrix.shift()
            else break
          }
        }
        matrix[matrix.length - 1]!.push(event)
      },
      checkoutEveryNms: CHECKOUT_MS,
      ...RECORD_OPTS,
    } as Parameters<typeof record>[0])
    stopFn = (stop as (() => void) | undefined) ?? null
    if (!stopFn) lastError = 'rrweb record() returned no stop handle'
    else lastError = ''
  } catch (e) {
    // A hostile/complex page can break instrumentation — never let it break the extension, but never fail
    // silently either: this string is what tells us why a report came back with no replay.
    stopFn = null
    lastError = 'record() threw: ' + String((e as Error)?.message || e).slice(0, 200)
    console.warn('[th] replay recorder failed to start:', e)
  }
}

// Record only the tab the tester is actually looking at. A bug is reproduced in the foreground, so recording
// every background tab buys nothing and costs a MutationObserver + listeners in each of them. Hidden → stop,
// visible again → start fresh (a new snapshot, so the buffer stays self-consistent).
export function bindVisibility(doc: Document = document): void {
  const onVis = () => {
    if (isClipRecording()) return // an explicit recording owns the page; never interrupt it
    if (doc.visibilityState === 'hidden') stopReplay()
    else startReplay()
  }
  doc.addEventListener('visibilitychange', onVis)
  if (doc.visibilityState === 'hidden') stopReplay()
}

export function stopReplay(): void {
  if (stopFn) {
    try {
      stopFn()
    } catch {}
    stopFn = null
  }
}

export function isRecording(): boolean {
  return !!stopFn
}

export function snapshotReplay(): RREvent[] {
  return sliceRecentEvents(matrix)
}

// ─────────────────────────── EXPLICIT repro recording ───────────────────────────
// A dedicated recorder, NOT a slice of the ring buffer. Slicing can only ever produce a clip that is as
// consistent as the buffer's segment boundaries; a fresh `record()` run emits its own FullSnapshot followed by
// an unbroken mutation stream, so the clip is self-contained by construction — the only way to guarantee that
// what the tester reproduced is exactly what plays back. The retrospective recorder is paused meanwhile
// (rrweb's mirror is process-wide; two concurrent recorders would fight over node ids) and resumed on stop.

let clipEvents: RREvent[] | null = null
let clipStopFn: (() => void) | null = null

export function isClipRecording(): boolean {
  return !!clipStopFn
}

// Seconds captured so far in the explicit clip (0 if not recording).
export function clipSeconds(): number {
  return clipEvents ? spanSeconds(clipEvents) : 0
}

export function startExplicitClip(): boolean {
  if (clipStopFn) return true
  stopReplay() // hand the page over to the dedicated recorder
  clipEvents = []
  try {
    const stop = record({
      emit(event: RREvent) {
        clipEvents!.push(event)
      },
      // Periodic checkpoints exist so the tester can TRIM the clip afterwards: a trim must start at a
      // Meta+FullSnapshot pair (otherwise the mutations have nothing to apply to), so checkpoints are the
      // possible left-hand cut points. 30s balances trim granularity against the size of an extra snapshot.
      checkoutEveryNms: CLIP_CHECKPOINT_MS,
      ...RECORD_OPTS,
    } as Parameters<typeof record>[0])
    clipStopFn = (stop as (() => void) | undefined) ?? null
    if (!clipStopFn) throw new Error('recorder did not start')
    lastError = ''
    return true
  } catch (e) {
    lastError = 'clip record() threw: ' + String((e as Error)?.message || e).slice(0, 200)
    console.warn('[th] explicit clip recorder failed to start:', e)
    clipEvents = null
    clipStopFn = null
    startReplay() // restore the retrospective buffer
    return false
  }
}

// Stop the explicit recording and return its events; the retrospective buffer resumes from a clean state.
export function stopExplicitClip(): RREvent[] {
  const events = clipEvents ?? []
  if (clipStopFn) {
    try {
      clipStopFn()
    } catch {}
  }
  clipStopFn = null
  clipEvents = null
  matrix = [[]] // the ring's old segments predate this recorder's mirror — never mix them with new events
  startReplay()
  return events
}
