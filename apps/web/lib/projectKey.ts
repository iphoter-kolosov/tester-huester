import { NextResponse } from 'next/server'
import { repo, type Project } from '@th/db'

// Header wins, including over a stale key in a legacy URL.
export function projectReadKey(req: Request): string {
  return req.headers.get('x-project-key') ?? new URL(req.url).searchParams.get('projectKey') ?? ''
}

// Auth for the agent-facing REST read-API resolves to exactly one project and
// scopes every read to it. This is deliberately separate from the dashboard cookie (humans) and the ingest
// key (writes) — a read key is single-project, read-only, safe to hand to an agent.
export function resolveProjectKey(req: Request): { project: Project } | { error: NextResponse } {
  const key = projectReadKey(req)
  if (!key) {
    return { error: NextResponse.json({ ok: false, error: 'missing_project_key' }, { status: 401 }) }
  }
  const project = repo.getProjectByReadKey(key)
  if (!project) {
    return { error: NextResponse.json({ ok: false, error: 'bad_project_key' }, { status: 403 }) }
  }
  return { project }
}
