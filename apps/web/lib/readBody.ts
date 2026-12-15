// Content-Length may be missing on streamed requests. Count bytes before decoding any JSON.
export async function readBytes(req: Request, maxBytes: number): Promise<Buffer | 'too_large' | null> {
  if (Number(req.headers.get('content-length')) > maxBytes) return 'too_large'
  if (!req.body) return null
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxBytes) {
        void reader.cancel()
        return 'too_large'
      }
      chunks.push(value)
    }
    return Buffer.concat(chunks, size)
  } catch {
    return null
  } finally {
    reader.releaseLock()
  }
}

export async function readJson(req: Request, maxBytes: number): Promise<Record<string, unknown> | 'too_large' | 'bad_json'> {
  const bytes = await readBytes(req, maxBytes)
  if (bytes === 'too_large') return bytes
  if (!bytes) return 'bad_json'
  try {
    const body = JSON.parse(bytes.toString('utf8'))
    return body && typeof body === 'object' && !Array.isArray(body) ? body : 'bad_json'
  } catch {
    return 'bad_json'
  }
}
