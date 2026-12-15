import { NextResponse, type NextRequest } from 'next/server'
import { repo, type EmbedSiteInput } from '@th/db'
import { AUTH_COOKIE, verifyAuthCookie } from '@/lib/auth'

export const siteJson = (data: object, status = 200) =>
  NextResponse.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })

export function ownerOnly(req: NextRequest) {
  // An unconfigured dev board has no owner cookie. Never let it issue signing credentials.
  if (!verifyAuthCookie(req.cookies.get(AUTH_COOKIE)?.value)) return siteJson({ ok: false, error: 'unauthorized' }, 401)
  return null
}

export async function siteBody(req: Request): Promise<Record<string, unknown> | null> {
  if (req.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json') return null
  try {
    const value = await req.json()
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null
  } catch {
    return null
  }
}

function exactOrigin(value: unknown): value is string {
  if (typeof value !== 'string' || value.includes('*')) return false
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === value
  } catch {
    return false
  }
}

export function siteInput(body: Record<string, unknown> | null, current?: EmbedSiteInput): EmbedSiteInput | NextResponse {
  const fail = (error: string, message: string) => siteJson({ ok: false, error, message }, 400)
  if (!body) return fail('bad_json', 'Нужны настройки сайта в формате JSON.')
  const { name = current?.name, origins = current?.origins, projects = current?.projects } = body
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) return fail('bad_name', 'Укажите название до 80 символов.')
  if (!Array.isArray(origins) || !origins.length || !origins.every(exactOrigin)) {
    return fail('bad_origin', 'Укажите точные адреса без пути и последнего слеша, например https://erental.hu.')
  }
  if (!Array.isArray(projects) || !projects.length || repo.knownProjects(projects).length !== projects.length) {
    return fail('bad_projects', 'Выберите хотя бы один существующий проект. Повторы не допускаются.')
  }
  return { name: name.trim(), origins: [...new Set(origins)], projects }
}
