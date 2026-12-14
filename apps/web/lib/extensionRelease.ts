import { readFile } from 'node:fs/promises'
import path from 'node:path'

/** The newest extension build this board hands out — written by scripts/release-extension.sh. */
export type Latest = { version: string; file: string; notes: string[]; releasedAt: string }

export async function latestRelease(): Promise<Latest | null> {
  try {
    return JSON.parse(await readFile(path.join(process.cwd(), 'public', 'extension', 'latest.json'), 'utf8')) as Latest
  } catch (e) {
    console.error('[extension] latest.json unreadable', e)
    return null
  }
}

/** Permanent download address: always the newest zip, so a link sent to a tester never goes stale. */
export const LATEST_ZIP_PATH = '/extension/latest.zip'
export const INSTALL_PAGE_PATH = '/extension'
