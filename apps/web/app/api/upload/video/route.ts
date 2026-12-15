import { preflight, upload } from '@/lib/upload'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export const OPTIONS = preflight

export function POST(req: Request) {
  return upload(req, 'video')
}
