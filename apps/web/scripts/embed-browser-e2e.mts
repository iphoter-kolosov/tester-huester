import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Response } from '@playwright/test'
import type { ReproBundle } from '@th/core'
import { mintPassToken } from '@th/embed/server'
import next from 'next'

const web = fileURLToPath(new URL('../', import.meta.url))
const dev = !existsSync(join(web, '.next/BUILD_ID'))
const hostname = '127.0.0.1'
async function listen(server: Server) {
  server.listen(0, hostname)
  await once(server, 'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  return addr.port
}

// Keep the real closed shadow root. Inspect it only in this browser context, without changing hit testing.
declare global {
  interface Window {
    widgetRoot?: ShadowRoot
    originalError: Console['error']
    originalFetch: typeof fetch
  }
}

mkdirSync(join(web, '.data'), { recursive: true })
const dir = mkdtempSync(join(web, '.data', 'embed-e2e-'))
process.env.SQLITE_FILE = join(dir, 'board.db')
process.env.UPLOAD_DIR = join(dir, 'uploads')
process.env.NEXT_TELEMETRY_DISABLED = '1'
const board = createServer()
const host = createServer()
let app: ReturnType<typeof next> | undefined
let browser: Browser | undefined
try {
  const { repo } = await import('@th/db')
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  // Same widget preparation as the board's dev script. Production already has both files from its build.
  if (dev) execFileSync(process.execPath, ['../../packages/embed/widget.mjs'], { cwd: web, stdio: 'inherit' })
  const port = await listen(board)
  const base = `http://${hostname}:${port}`
  app = next({ dev, dir: web, hostname, port })
  await app.prepare()
  board.on('request', app.getRequestHandler())

  const origin = `http://${hostname}:${await listen(host)}`
  const project = repo.createProject('Browser QA')
  const other = repo.createProject('Out of scope')
  const { site, secret } = repo.createEmbedSite({ name: 'Shop', origins: [origin], projects: [project.id] })
  let authorized = false
  let issued = 0
  host.on('request', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const staff = req.headers.cookie?.split(/;\s*/).includes('role=staff')
    if (req.url === '/api/huester-pass') {
      if (!staff) {
        res.writeHead(401).end()
        return
      }
      issued++
      const token = mintPassToken(secret, {
        site: site.id, sub: 'staff-1', trust: 'staff', projects: [authorized ? project.id : other.id],
      })
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ token }))
      return
    }
    if (req.url !== '/') {
      res.writeHead(404).end()
      return
    }
    // Cover both supported installs. The async page needs the small listener before the inline error.
    const scripts = staff ? `
      <script src="${base}/embed-early.js"></script>
      <script>console.error('shop-before-embed')</script>
      <script async src="${base}/embed.js" data-site="${site.id}" data-lang="ru"></script>` : `
      <script src="${base}/embed.js" data-site="${site.id}" data-lang="ru"></script>`
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html>
      <html lang="ru"><head>
      <style>body{margin:0}main{height:65vh;background:#def}</style>
      ${scripts}
      </head><body><main data-testid="shop">Магазин</main></body></html>`)
  })

  const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1.5 })
  await page.addInitScript(() => {
    window.originalError = console.error
    window.originalFetch = window.fetch
    const attach = Element.prototype.attachShadow
    Element.prototype.attachShadow = function (options) {
      const root = attach.call(this, options)
      if (options.mode === 'closed') window.widgetRoot = root
      return root
    }
  })
  const statuses: number[] = []
  page.on('response', (res: Response) => {
    if (res.url() === base + '/api/embed/ingest' && res.request().method() === 'POST') statuses.push(res.status())
  })
  await page.clock.install()
  const denied = page.waitForResponse(origin + '/api/huester-pass')
  await page.goto(origin)
  const refusal = await denied
  assert.equal(refusal.status(), 401)
  await refusal.finished()
  await page.keyboard.press('Control+Shift+KeyY')
  assert.equal(await page.evaluate(() => !!window.widgetRoot?.querySelector('dialog[open]')), false)
  assert.ok(await page.evaluate(() => console.error !== window.originalError && window.fetch === window.originalFetch))
  await page.clock.fastForward(61_000)
  await page.waitForFunction(() => console.error === window.originalError)
  assert.deepEqual(statuses, [])
  assert.equal(repo.listReports().length, 0)
  console.log('✓ Гость без окна и отправки, перехват ошибок снят')

  await page.context().addCookies([{ url: origin, name: 'role', value: 'staff' }])
  await page.reload()
  await page.waitForFunction(() => !!window.widgetRoot?.querySelector('dialog'))
  await page.keyboard.press('Control+Shift+KeyY')
  await page.waitForFunction(() => !!window.widgetRoot?.querySelector('dialog[open] canvas:not([hidden])'))
  const bounds = (selector: string) => page.evaluate((s: string) => {
    const rect = window.widgetRoot!.querySelector(s)!.getBoundingClientRect()
    return { x: rect.x, y: rect.y, w: rect.width, h: rect.height }
  }, selector)
  async function click(selector: string) {
    const r = await bounds(selector)
    await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2)
  }
  const pixels = () => page.evaluate(() => {
    const canvas = window.widgetRoot!.querySelector('canvas')!
    const rgba = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
    let red = 0
    for (let i = 0; i < rgba.length; i += 4) {
      if (rgba[i]! > 230 && rgba[i + 1]! < 110 && rgba[i + 2]! < 110) red++
    }
    return red
  })
  const c = await bounds('canvas')
  assert.ok(c.w > 0 && c.h > 0)
  for (const [tool, y] of [0.15, 0.4, 0.72].entries()) {
    await click(`nav button:nth-child(${tool + 1})`)
    const before = await pixels()
    await page.mouse.move(c.x + c.w * 0.2, c.y + c.h * y)
    await page.mouse.down()
    await page.mouse.move(c.x + c.w * 0.6, c.y + c.h * (y + 0.15), { steps: 10 })
    await page.mouse.up()
    assert.ok(await pixels() > before, `Инструмент ${tool + 1} не изменил пиксели холста`)
  }
  const marked = await pixels()
  const note = 'Не открывается меню'
  await click('textarea')
  await page.keyboard.insertText(note)
  await click('footer .primary')
  await page.waitForFunction(() => window.widgetRoot?.querySelector('dialog[open] output[data-error]')?.textContent === 'no_projects')
  assert.deepEqual(statuses, [403, 403])
  assert.equal(issued, 2)
  assert.equal(repo.listReports().length, 0)
  assert.equal(await pixels(), marked)
  assert.equal(await page.evaluate(() => window.widgetRoot!.querySelector('textarea')!.value), note)
  console.log('✓ Три инструмента мышью, один повтор при 403, ошибка и черновик в окне')

  authorized = true
  await click('footer .primary')
  await page.waitForFunction(() => !!window.widgetRoot?.querySelector('.toast:not([hidden])'))
  assert.deepEqual(statuses, [403, 403, 200])
  const rows = repo.listReports({ projectId: project.id })
  assert.equal(rows.length, 1)
  const row = rows[0]!
  assert.equal(row.trust, 'staff') // reports.reporter_trust
  assert.equal(row.via, 'embed')
  assert.equal(row.note, note)
  assert.ok(row.screenshotUrl)
  const context = row.context as ReproBundle
  assert.deepEqual(context.marks?.map((mark) => mark.mark), ['rect', 'arrow', 'freehand'])
  assert.equal(context.marks![0]!.selector.testid, 'shop')
  assert.ok(context.console.some((entry) => entry.level === 'error' && entry.text === 'shop-before-embed'))
  assert.equal(await page.evaluate(() => window.widgetRoot!.querySelector('dialog')!.open), false)
  const toast = () => page.evaluate(() => {
    const el = window.widgetRoot!.querySelector('.toast')!
    return el.getClientRects().length ? el.textContent : undefined
  })
  assert.equal(await toast(), 'Отправлено · №' + row.shortId)
  await page.clock.fastForward(3000)
  assert.ok(await toast())
  await page.clock.fastForward(1100)
  assert.equal(await toast(), undefined)
  console.log('✓ Уведомление с номером, SQLite staff/embed, три пометки и ошибка до embed.js')
} finally {
  await browser?.close()
  host.close()
  board.close()
  await app?.close()
  rmSync(dir, { recursive: true, force: true })
}
