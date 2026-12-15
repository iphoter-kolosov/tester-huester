import { repo, type EmbedSite } from '@th/db'
import { CLOCK_SKEW_SEC, verifyPassToken } from '@th/embed'

// Each upload or ingest consumes its own pass. All endpoints share the same nonce table.
export function claimEmbedPass(req: Request) {
  const origin = req.headers.get('origin')
  const fail = (status: number, error: string) => ({ status, error })
  const token = /^Bearer ([^\s]+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  if (!token) return fail(401, 'malformed')
  const lookup: { site?: EmbedSite | null } = {}
  const verified = verifyPassToken(token, (id) => {
    const row = repo.getEmbedSiteForVerify(id)
    lookup.site = row
    return row?.secret
  })
  if (!verified.ok) return fail(401, verified.error)
  const { site } = lookup
  if (!site || site.revokedAt !== null) return fail(403, 'site_revoked')
  if (!origin || !site.origins.includes(origin)) return fail(403, 'bad_origin')
  const { claims } = verified
  // Keep the nonce for the full acceptance window, including the clock-skew grace period.
  if (!repo.claimJti(claims.jti, site.id, claims.exp + CLOCK_SKEW_SEC)) return fail(409, 'replayed')
  const projects = site.projects.filter((id) => !claims.projects || claims.projects.includes(id))
  if (!projects.length) return fail(403, 'no_projects')
  return { site, claims, projects }
}
