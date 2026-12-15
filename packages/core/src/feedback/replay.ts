import { replayHealth, replaySpanSeconds } from '../capture/replay-health'
export type RREvent = { type: number; timestamp: number; data?: unknown }
export const REPLAY_BLOCK_CLASS = 'th-replay-block'
const META = 4
const FULL_SNAPSHOT = 2
const KEEP_SEGMENTS = 3

// Shared with the web player via @th/core so "healthy clip" has exactly one definition on both sides.
export const spanSeconds = replaySpanSeconds
export const clipHealth = replayHealth

// Offsets (seconds from the clip start) at which a trim can begin: every Meta+FullSnapshot pair. A clip must
// open on one — mutations address a DOM the player builds from that snapshot — so these are the only honest
// left-hand cut points, and the UI snaps the handle to them.
export function trimPoints(events: RREvent[]): number[] {
  if (events.length < 2) return [0]
  const t0 = events[0]!.timestamp
  const out: number[] = []
  for (let i = 0; i < events.length - 1; i++) {
    if (events[i]!.type === META && events[i + 1]!.type === FULL_SNAPSHOT) out.push((events[i]!.timestamp - t0) / 1000)
  }
  return out.length ? out : [0]
}

// Cut a clip down to [fromSec, toSec]. The left edge snaps back to the latest checkpoint at or before fromSec
// (never forward — that would drop the snapshot the remaining mutations depend on); the right edge is exact,
// since dropping trailing events is always safe. Returns the events plus the range actually applied.
export function trimClip(events: RREvent[], fromSec: number, toSec: number): { events: RREvent[]; from: number; to: number } {
  if (events.length < 2) return { events, from: 0, to: 0 }
  const t0 = events[0]!.timestamp
  const total = replaySpanSeconds(events)
  const to = Math.min(Math.max(toSec, 0), total)

  let boot = 0
  let bootSec = 0
  for (let i = 0; i < events.length - 1; i++) {
    if (events[i]!.type === META && events[i + 1]!.type === FULL_SNAPSHOT) {
      const at = (events[i]!.timestamp - t0) / 1000
      if (at <= fromSec + 0.001 && at <= to) {
        boot = i
        bootSec = at
      }
    }
  }
  const cutTs = t0 + to * 1000
  const out: RREvent[] = []
  for (let i = boot; i < events.length; i++) {
    if (events[i]!.timestamp > cutTs) break
    out.push(events[i]!)
  }
  return { events: out, from: bootSec, to }
}

// Pure + unit-tested: flatten the retained window and return a slice that BOOTS a Replayer — i.e. starting at
// a Meta immediately followed by a FullSnapshot. With one-segment-per-checkout every segment is self-contained,
// so anchoring to the OLDEST boot pair in the window yields the longest consistent clip.
export function sliceRecentEvents(m: RREvent[][]): RREvent[] {
  const flat = m.slice(-KEEP_SEGMENTS).flat()
  for (let i = 0; i < flat.length - 1; i++) {
    if (flat[i]!.type === META && flat[i + 1]!.type === FULL_SNAPSHOT) return flat.slice(i)
  }
  const f = flat.findIndex((e) => e.type === FULL_SNAPSHOT)
  return f >= 0 ? flat.slice(f) : [] // no full snapshot in window → not replayable
}
