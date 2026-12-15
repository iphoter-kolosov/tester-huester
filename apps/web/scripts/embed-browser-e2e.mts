import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Response } from '@playwright/test'
import type { ReproBundle } from '@th/core'
import { mintPassToken } from '@th/embed/server'
import next from 'next'

const web = fileURLToPath(new URL('../', import.meta.url))
// A local production build can predate the routes exercised by this checkout.
const built = statSync(join(web, '.next/BUILD_ID'), { throwIfNoEntry: false })?.mtimeMs ?? 0
const dev = ['app/api/embed/ingest/route.ts', 'lib/ingestCore.ts', 'lib/upload.ts', 'lib/embedAuth.ts']
  .some(file => statSync(join(web, file)).mtimeMs > built)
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
  // Always exercise the widget sources, including when reusing a production board.
  execFileSync(process.execPath, ['../../packages/embed/widget.mjs'], { cwd: web, stdio: 'inherit' })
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
      <style>body{margin:0;height:2000px;background:#fff}
        header{height:480px;background:#ff00cc}
        main{position:fixed;inset:0 100px 0 0;z-index:5;background:#224466}
        .panel{position:fixed;inset:0;background:#ee8800;z-index:8}
        .private{position:fixed;left:300px;top:200px;width:200px;height:80px;background:#fc0;z-index:9}</style>
      ${scripts}
      </head><body><header>Сайт</header><main data-testid="shop">Магазин</main>
        <div class="panel" style="opacity:0">Скрытое меню</div>
        <div class="panel" style="visibility:hidden">Второе меню</div>
        <input type="password" class="private">
        <div class="private" style="top:400px" data-huester-private>Приватное поле</div>
      </body></html>`)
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
  const opened = () => page.waitForFunction(() => !!window.widgetRoot?.querySelector('dialog[open] canvas:not([hidden])'))
  const collapsed = () => page.waitForFunction(() => !window.widgetRoot?.querySelector('dialog[open]'))
  async function open() {
    await page.waitForFunction(() => !!window.widgetRoot?.querySelector('.launcher'))
    await page.keyboard.press('Control+Shift+KeyY')
    await opened()
  }
  await page.evaluate(() => { scrollTo(0, 340) })
  await open()
  const sample = (x: number, y: number) => page.evaluate(([x, y]: [number, number]) => {
    const canvas = window.widgetRoot!.querySelector('canvas')!
    const ctx = canvas.getContext('2d')!
    return [...ctx.getImageData(x * canvas.width / innerWidth, y * canvas.height / innerHeight, 1, 1).data]
  }, [x, y] as [number, number])
  const staffBlue = [34, 68, 102, 255]
  // Left: staff dashboard, even over the header. Right: an uncovered slice of normal flow.
  assert.equal(await page.evaluate(() => scrollY), 340)
  for (const y of [20, 230, 430, 770]) assert.deepEqual(await sample(400, y), staffBlue)
  assert.deepEqual(await sample(1150, 60), [255, 0, 204, 255])
  assert.deepEqual(await sample(1150, 200), [255, 255, 255, 255])
  const edge = await page.locator('header').evaluate(el => el.getBoundingClientRect().bottom)
  assert.deepEqual(await sample(1150, edge - 1), [255, 0, 204, 255])
  assert.deepEqual(await sample(1150, edge + 1), [255, 255, 255, 255])
  console.log('✓ Фиксированный кабинет поверх шапки, прокрутка, невидимые меню и приватные поля')
  const bounds = (selector: string) => page.evaluate((s: string) => {
    const el = window.widgetRoot!.querySelector(s)!
    el.scrollIntoView({ block: 'nearest' })
    const rect = el.getBoundingClientRect()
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
    const name = ['rect', 'arrow', 'draw'][tool]
    await click(`nav [data-tool="${name}"]`)
    const before = await pixels()
    await page.mouse.move(c.x + c.w * 0.2, c.y + c.h * y)
    await page.mouse.down()
    await page.mouse.move(c.x + c.w * 0.6, c.y + c.h * (y + 0.15), { steps: 10 })
    await page.mouse.up()
    assert.ok(await pixels() > before, `Инструмент ${tool + 1} не изменил пиксели холста`)
  }
  const marked = await pixels()
  await page.keyboard.press('Control+z')
  assert.ok(await pixels() < marked)
  await page.keyboard.press('Control+y')
  assert.equal(await pixels(), marked)
  for (const [i, name] of ['rect', 'arrow', 'ellipse', 'draw', 'crop', 'text', 'eraser'].entries()) {
    await page.keyboard.press(String(i + 1))
    assert.equal(await page.evaluate(() => window.widgetRoot!.querySelector<HTMLElement>('.tool.on')!.dataset.tool), name)
  }
  await page.keyboard.press('Shift+Slash')
  assert.ok(await page.evaluate(() => window.widgetRoot!.querySelector('.kpop:not([hidden])')?.textContent?.includes('Z / X / M')))
  await page.keyboard.press('Escape')
  const note = 'Не открывается меню'
  await click('textarea')
  await page.keyboard.insertText(note)
  await click('footer .primary')
  await page.waitForFunction(() => window.widgetRoot?.querySelector('dialog[open] output[data-error]')?.textContent?.includes('Сервер отклонил отчёт. Черновик сохранён. (no_projects)'))
  assert.deepEqual(statuses, [403, 403])
  assert.equal(issued, 2)
  assert.equal(repo.listReports().length, 0)
  assert.equal(await pixels(), marked)
  assert.equal(await page.evaluate(() => window.widgetRoot!.querySelector('textarea')!.value), note)
  console.log('✓ Три инструмента мышью, один повтор при 403, ошибка и черновик в окне')

  authorized = true
  await page.keyboard.press('Control+Enter')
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
  assert.equal(await page.evaluate(() => !!window.widgetRoot!.querySelector('dialog[open]')), false)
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

  await open()
  await page.evaluate(() => {
    const root = window.widgetRoot!
    for (const [s, value] of [['.type', 'feature'], ['.layout', 'designer']] as const) {
      const field = root.querySelector<HTMLSelectElement>(s)!
      field.value = value
      field.dispatchEvent(new Event('change'))
    }
  })
  await page.keyboard.press('KeyP')
  assert.ok(await page.evaluate(() => !!window.widgetRoot!.querySelector('.tool.on[data-tool=draw]')))
  await click('textarea')
  await page.keyboard.insertText('Второй экран')
  await page.keyboard.press('Escape')
  await collapsed()
  await page.reload()
  await open()
  assert.deepEqual(await page.evaluate(() => {
    const root = window.widgetRoot!
    return [root.querySelector('textarea')!.value, root.querySelector<HTMLSelectElement>('.type')!.value,
      root.querySelector<HTMLSelectElement>('.layout')!.value]
  }), ['Второй экран', 'feature', 'designer'])
  await click('.reshot')
  await page.locator('.th-replay-block .stop').first().waitFor()
  await page.evaluate(() => {
    scrollTo(0, 0)
    document.querySelector('main')!.style.backgroundColor = '#336633'
  })
  await page.keyboard.press('Enter')
  await opened()
  assert.deepEqual(await sample(400, 770), [51, 102, 51, 255])
  assert.deepEqual(await sample(1150, 200), [255, 0, 204, 255])
  assert.equal(await page.evaluate(() => window.widgetRoot!.querySelector('textarea')!.value), 'Второй экран')
  // Exercise the remaining tools on the second report, where the designer layout was restored.
  const secondCanvas = await bounds('canvas')
  const middleX = secondCanvas.x + secondCanvas.w / 2
  const middleY = secondCanvas.y + secondCanvas.h / 2
  const drag = async () => {
    await page.mouse.move(middleX - 70, middleY - 40)
    await page.mouse.down()
    await page.mouse.move(middleX + 70, middleY + 40, { steps: 6 })
    await page.mouse.up()
  }
  await click('[data-tool=ellipse].tool')
  const blank = await pixels()
  await drag()
  assert.ok(await pixels() > blank)
  await page.keyboard.press('Shift+Delete')
  assert.equal(await pixels(), blank)
  await page.keyboard.press('KeyT')
  await page.mouse.click(middleX, middleY)
  await page.waitForFunction(() => window.widgetRoot!.activeElement === window.widgetRoot!.querySelector('.tin input'))
  await page.keyboard.insertText('Форма')
  await page.keyboard.press('Enter')
  assert.ok(await pixels() > blank)
  await page.keyboard.press('KeyE')
  await page.mouse.click(middleX, middleY)
  assert.equal(await pixels(), blank)
  const width = () => page.evaluate(() => window.widgetRoot!.querySelector('canvas')!.width)
  const originalWidth = await width()
  await page.keyboard.press('KeyC')
  await drag()
  assert.ok(await width() < originalWidth)
  await page.keyboard.press('Control+z')
  assert.equal(await width(), originalWidth)
  const popupEvent = page.waitForEvent('popup')
  await click('.toed')
  const popup = await popupEvent
  await popup.waitForLoadState()
  assert.equal(await page.evaluate(() => window.widgetRoot!.host.ownerDocument !== document), true)
  await popup.close()
  await collapsed()
  await open()
  await click('[data-add=shot]')
  await page.locator('.th-replay-block .stop').first().waitFor()
  await page.keyboard.press('Enter')
  await opened()
  await click('.capin')
  await page.keyboard.insertText('Подпись')
  await click('.rec')
  await page.locator('.th-replay-block .stop').first().waitFor()
  await page.evaluate(() => { document.querySelector('main')!.style.backgroundColor = '#113377' })
  await page.waitForFunction(() => document.querySelectorAll('.th-replay-block')[1]?.shadowRoot?.querySelector('.tm')?.textContent === '0:01')
  await page.keyboard.press('Escape')
  await opened()
  await page.waitForFunction(() => !!window.widgetRoot!.querySelector('.clip.on'))
  await click('footer .primary')
  await collapsed()
  const second = repo.listReports({ projectId: project.id }).find(r => r.note === 'Второй экран')!
  assert.equal(second.type, 'feature')
  assert.equal(second.attachments[0]!.caption, 'Подпись')
  assert.ok(second.videoUrl && second.videoFrames?.length)
  const video = await page.request.get(base + second.videoUrl)
  assert.ok(video.ok() && (await video.body()).length > 100)
  console.log('✓ Раскладки, Esc, черновик после перезагрузки, пересъёмка, окно, вложение и записанное видео в SQLite')
} finally {
  await browser?.close()
  host.close()
  board.close()
  await app?.close()
  rmSync(dir, { recursive: true, force: true })
}
