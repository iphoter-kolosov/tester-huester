import { NextResponse } from 'next/server'
import { repo } from '@th/db'
import { scopeOf, BROWSER_HEADER } from '@/lib/browserAuth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// The extension popup calls this from its own origin (chrome-extension://…), so it is CORS-open; the pairing code
// is the only credential, and it only mints a token for the user the owner created it for.
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': `content-type, ${BROWSER_HEADER}`,
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS })
}

// A wrong guess costs the guesser a pause; 31^8 codes make guessing hopeless anyway, this just keeps logs quiet.
const FAIL_DELAY_MS = 700

/** POST {code} → { ok, token, user: { name, projects[] } }. */
export async function POST(req: Request) {
  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ ok: false, error: 'bad_json' }, { status: 400, headers: CORS })
  }
  const paired = repo.pairBrowser(String(body.code ?? ''), req.headers.get('user-agent'))
  if (!paired) {
    await new Promise((r) => setTimeout(r, FAIL_DELAY_MS))
    return NextResponse.json(
      { ok: false, error: 'bad_code', message: 'Код не подошёл: проверьте буквы или попросите новый код (он одноразовый и действует 24 часа).' },
      { status: 401, headers: CORS },
    )
  }
  return NextResponse.json({ ok: true, token: paired.token, user: scopeOf(paired.user) }, { headers: CORS })
}

/** GET with the token header → who this browser is now (the owner may have changed its projects). */
export async function GET(req: Request) {
  const token = req.headers.get(BROWSER_HEADER) || ''
  const u = token ? repo.browserUserByToken(token) : null
  if (!u) return NextResponse.json({ ok: false, error: 'browser_revoked' }, { status: 401, headers: CORS })
  return NextResponse.json({ ok: true, user: scopeOf(u) }, { headers: CORS })
}
