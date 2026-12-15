import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { NextResponse } from 'next/server'
import { repo } from '@th/db'
import { BROWSER_HEADER } from './browserAuth'
import { claimEmbedPass } from './embedAuth'
import { OWNER_HEADER } from './ownerProof'
import { readBytes } from './readBody'
import { ASSET_DIR, ASSET_BASE } from './storage'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': `content-type, authorization, x-ingest-key, ${BROWSER_HEADER}, ${OWNER_HEADER}`,
}

export function preflight() {
  return new NextResponse(null, { status: 204, headers: CORS })
}

function authorize(req: Request) {
  const owner = req.headers.get(OWNER_HEADER)
  const browser = req.headers.get(BROWSER_HEADER)
  const key = req.headers.get('x-ingest-key')
  if (req.headers.has('authorization')) {
    const pass = claimEmbedPass(req)
    return 'error' in pass ? pass : null
  }
  if (owner) return repo.useOwnerToken(owner) ? null : { status: 401, error: 'owner_revoked' }
  if (browser) {
    const user = repo.browserUserByToken(browser)
    if (!user) return { status: 401, error: 'browser_revoked' }
    return user.projects.length ? null : { status: 403, error: 'no_projects' }
  }
  return key && repo.getProjectByKey(key) ? null : { status: 401, error: 'unauthorized' }
}

const imageTypes = new Map([
  ['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/jpg', 'jpg'], ['image/webp', 'webp'],
])
const videoTypes = new Map([['video/webm', 'webm'], ['video/mp4', 'mp4']])

export async function upload(req: Request, kind: 'image' | 'video') {
  const fail = (status: number, error: string, extra?: object) =>
    NextResponse.json({ ok: false, error, ...extra }, { status, headers: CORS })
  const denied = authorize(req)
  if (denied) return fail(denied.status, denied.error)
  const types = kind === 'image' ? imageTypes : videoTypes
  const mime = req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
  const ext = mime && types.get(mime)
  if (!ext) return fail(400, 'bad_type', { accepted: [...types.keys()] })

  const maxBytes = (kind === 'image' ? 12 : 40) * 1024 * 1024
  const bytes = await readBytes(req, maxBytes)
  if (bytes === 'too_large') return fail(413, 'too_large', { maxBytes })
  if (!bytes) return fail(400, 'no_body')
  if (bytes.length < (kind === 'image' ? 128 : 512)) return fail(400, 'empty')
  const name = `${crypto.randomUUID()}.${ext}`
  await fs.mkdir(ASSET_DIR, { recursive: true })
  await fs.writeFile(path.join(ASSET_DIR, name), bytes)
  return NextResponse.json({ ok: true, url: `${ASSET_BASE}/${name}`, bytes: bytes.length }, { headers: CORS })
}
