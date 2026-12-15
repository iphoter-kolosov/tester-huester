import { IDENTITY_OWNER, normalizeIdentity } from '@th/db'

// Old clients are attributed to the board. Even a board named "Owner" must never grant that identity.
export function boardSpeaker(project: { name: string; id: string }): string {
  const name = normalizeIdentity(project.name)
  return name && name !== IDENTITY_OWNER ? name : project.id
}

/**
 * How a REST caller says WHICH agent it is. The body field (`agent`, or `creator` on ingest) has always worked; the
 * header exists for clients that keep their identity in one place — a curl wrapper, an HTTP client preset — the
 * same way TH_AGENT does for the MCP server. Ticket 85b795cf: an agent working with curl had no idea the body
 * field existed and was judged as the board itself.
 *
 * The body wins for ordinary names. ownerProof rejects unverified owner claims in either source.
 */
export const AGENT_HEADER = 'x-th-agent'

export function declaredAgent(fromBody: unknown, req: Request): unknown {
  if (typeof fromBody === 'string' && fromBody.trim()) return fromBody
  return req.headers.get(AGENT_HEADER) ?? fromBody
}

/** Appended to a refusal when the caller never named itself, so the next attempt is the right one. */
export const NAME_YOURSELF_HINT =
  ' You did not name yourself, so you were judged as the board. Send "agent": "<your handle>" in the body ' +
  `(or the ${AGENT_HEADER} header) — the same handle you filed the ticket under.`
