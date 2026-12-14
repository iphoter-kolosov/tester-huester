import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { NextResponse } from 'next/server'
import { latestRelease } from '@/lib/extensionRelease'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Served directly (not a redirect) under the versioned file name: on Windows the browser saves it as
// tester-huester-<version>.zip, and «Извлечь всё» proposes a folder with the version in it.
export async function GET() {
  const latest = await latestRelease()
  if (!latest || !/^[\w.-]+\.zip$/.test(latest.file)) {
    return NextResponse.json({ ok: false, error: 'no_release' }, { status: 404 })
  }
  const bytes = await readFile(path.join(process.cwd(), 'public', 'extension', latest.file))
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${latest.file}"`,
      'cache-control': 'no-store',
      'x-extension-version': latest.version,
    },
  })
}
