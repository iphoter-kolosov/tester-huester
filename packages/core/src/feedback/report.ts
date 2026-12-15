import type { ReproBundle } from '../index'

// Shared contract with the collector + dashboard (track A). Keep these names/values exact — /api/ingest
// validates them and writes reports.type / reports.severity.
export type ReportType = 'feature' | 'bug' | 'fix' | 'text' // RU labels in UI: Фича / Баг / Правка / Текст
export type Severity = 'low' | 'med' | 'high' | 'crit'

export const DEFAULT_TYPE: ReportType = 'bug'
export const DEFAULT_SEVERITY: Severity = 'med'

// The exact JSON the collector's /api/ingest expects. Kept pure (no chrome/DOM) so it is unit-testable and
// so the content script and any other client build reports identically.
export type ReportPayload = {
  ingestKey: string
  // The paired person's token (lib/config.ts) — the board decides the projects from it, not from `project`.
  browserToken?: string
  note: string
  type: ReportType
  severity: Severity
  screenshot?: string
  pageUrl: string
  viewport: string
  userAgent: string
  context?: ReproBundle
  projectId?: string // overlay project picker — routes the report to this project (else the ingest key's own)
  // Overlay ИСПОЛНИТЕЛЬ picker — the handle the ticket is FOR. Absent means unaddressed, which is a legitimate
  // capture: /api/ingest treats null and a missing field alike and only refuses a handle it cannot honour.
  assignee?: string
}

export function buildReport(o: {
  ingestKey: string
  browserToken?: string | null
  note: string
  type?: ReportType
  severity?: Severity | null
  screenshot?: string
  pageUrl: string
  innerWidth: number
  innerHeight: number
  userAgent: string
  context?: ReproBundle | null
  projectId?: string | null
  assignee?: string | null
}): ReportPayload {
  return {
    ingestKey: o.ingestKey,
    browserToken: o.browserToken || undefined,
    note: o.note.trim(),
    type: o.type ?? DEFAULT_TYPE,
    severity: o.severity ?? DEFAULT_SEVERITY,
    screenshot: o.screenshot,
    pageUrl: o.pageUrl,
    viewport: `${o.innerWidth}x${o.innerHeight}`,
    userAgent: o.userAgent,
    context: o.context ?? undefined,
    projectId: o.projectId || undefined,
    assignee: o.assignee || undefined,
  }
}
