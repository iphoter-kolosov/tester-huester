import { repo, type BrowserUser, type Report } from '@th/db'

/** Header a paired browser sends its token in (the body field `browserToken` works too, for the ingest POST). */
export const BROWSER_HEADER = 'x-th-browser'

export type BrowserScope = { id: string; name: string; projects: { id: string; name: string }[] }

/** The projects a browser user may reach, resolved to names, in the owner's order (first = default). */
export function scopeOf(u: Pick<BrowserUser, 'id' | 'name' | 'projects'>): BrowserScope {
  const names = new Map(repo.listProjects().map((p) => [p.id, p.name]))
  return {
    id: u.id,
    name: u.name,
    projects: u.projects.filter((id) => names.has(id)).map((id) => ({ id, name: names.get(id)! })),
  }
}

/** Scope of the browser that filed a report; null for the owner's own extension and for agents. */
export function browserScope(userId: string | null | undefined): BrowserScope | null {
  if (!userId) return null
  const u = repo.getBrowserUser(userId)
  return u ? scopeOf(u) : null
}

// The hub already routes by this scope. A later move must obey both the signed capture and the
// owner's current permissions, even if the original pass or the site has since been revoked.
export function reportScope(report: Report): BrowserScope | null {
  if (report.via !== 'embed') return browserScope(report.browserUser)
  const id = /^site:([^/]+)\//.exec(report.creator ?? '')?.[1] ?? ''
  const site = repo.getEmbedSite(id)
  const projects = site && site.revokedAt === null
    ? site.projects.filter((p) => report.embedProjects?.includes(p))
    : []
  return scopeOf({ id, name: site?.name ?? id, projects })
}

/** The paired browser behind a request (header or `?browser=`), or null. */
export function browserFromRequest(req: Request): BrowserUser | null {
  const token = req.headers.get(BROWSER_HEADER) || new URL(req.url).searchParams.get('browser') || ''
  return token ? repo.browserUserByToken(token) : null
}
