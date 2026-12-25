#!/usr/bin/env node
// Проверка запускалки MCP (bin/remote.mjs + bin/bundle.mjs): сборка по требованию, свежесть, запасной ход при
// сломанном исходнике и главное — что сервер поднимается ОДНИМ процессом и не пишет в stdout ничего, кроме протокола.
//
//   pnpm --filter @th/mcp launcher-e2e      (или: node apps/mcp/bin/launcher-e2e.mjs)
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { bundlePaths, ensureBundle, staleReason } from './bundle.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const launcher = path.join(here, 'remote.mjs')
/** Насколько в прошлое отодвигаются времена учебных файлов: дальше запаса, внутри которого вход считается неустоявшимся. */
const SETTLED_AGO_S = 60
const READY_TIMEOUT_MS = 30_000
/** Через сколько «сосед» заканчивает свою сборку: заметно дольше шага опроса замка, заметно короче ожидания. */
const PEER_BUILD_DELAY_MS = 700
/** Возраст брошенного замка: с запасом дальше срока, после которого замок считается следом умершего процесса. */
const ABANDONED_LOCK_AGE_S = 600

const results = []
let failed = 0
function check(name, fn) {
  try {
    fn()
    results.push(`  ok  ${name}`)
  } catch (e) {
    failed++
    results.push(`  НЕТ ${name}\n      ${String(e?.message ?? e).split('\n').join('\n      ')}`)
  }
}

// ── учебный проект: два файла на TypeScript, которые голый node не исполнит ─────────────────────────────────────
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'th-launcher-'))
const spec = { entry: path.join(tmp, 'src', 'main.ts'), outDir: path.join(tmp, 'dist'), root: tmp }
const dep = path.join(tmp, 'src', 'dep.ts')
let age = SETTLED_AGO_S
function put(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text, 'utf8')
  // Каждая запись — со своим временем в прошлом: отпечаток должен отличаться от предыдущего и быть «устоявшимся».
  const when = Date.now() / 1000 - age--
  fs.utimesSync(file, when, when)
}
const logs = []
const run = () => ensureBundle({ ...spec, log: (line) => logs.push(line) })
const output = () => spawnSync(process.execPath, [bundlePaths(spec).bundle], { encoding: 'utf8' }).stdout.trim()

try {
  put(spec.entry, "import { word } from './dep'\nconst n: number = 1\nconsole.log(word + n)\n")
  put(dep, "export const word: string = 'первая'\n")

  const first = run()
  check('1 сборки нет — собирается, и собранное исполняет голый node', () => {
    assert.equal(first.state, 'built')
    assert.equal(output(), 'первая1')
  })

  const second = run()
  check('2 исходники не менялись — сборка берётся как есть, без пересборки', () => {
    assert.equal(second.state, 'fresh')
    assert.equal(staleReason(spec), null)
  })

  put(dep, "export const word: string = 'вторая'\n")
  const third = run()
  check('3 изменился вход, который импортируется не напрямую, — пересборка, запускается новый текст', () => {
    assert.equal(third.state, 'built')
    assert.equal(output(), 'вторая1')
    assert.ok(logs.at(-1).includes('src/dep.ts'), logs.at(-1))
  })

  put(dep, 'export const word: string = \n')
  const broken = run()
  check('4 исходник сломан, прежняя сборка есть — работает прежняя, и об этом сказано громко', () => {
    assert.equal(broken.state, 'stale')
    assert.equal(output(), 'вторая1')
    assert.ok(logs.at(-1).includes('ПЕРЕСБОРКА НЕ УДАЛАСЬ'), logs.at(-1))
  })

  check('5 исходник сломан, а сборки нет — отказ, а не пустой запуск', () => {
    fs.rmSync(spec.outDir, { recursive: true })
    assert.throws(run)
  })

  // Файл, записанный только что, мог измениться, пока шла сборка: его отпечатку верить нельзя.
  fs.writeFileSync(dep, "export const word: string = 'третья'\n", 'utf8')
  const fresh = run()
  check('6 вход записан в момент сборки — следующая проверка сборку свежей не считает', () => {
    assert.equal(fresh.state, 'built')
    assert.equal(output(), 'третья1')
    assert.notEqual(staleReason(spec), null)
  })

  // ── замок: собирает один ─────────────────────────────────────────────────────────────────────────────────
  const { lock } = bundlePaths(spec)
  put(dep, "export const word: string = 'четвёртая'\n")
  fs.mkdirSync(lock)
  // Сосед — отдельный процесс: ожидание в ensureBundle синхронное, в этом процессе ему ответить некому.
  const peer = spawn(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs'
    import { build } from ${JSON.stringify(pathToFileURL(path.join(here, 'bundle.mjs')).href)}
    setTimeout(() => { build(${JSON.stringify(spec)}); fs.rmSync(${JSON.stringify(lock)}, { recursive: true }); process.exit() }, ${PEER_BUILD_DELAY_MS})
  `], { stdio: 'ignore' })
  const logged = logs.length
  const waited = run()
  check('7 соседний процесс уже собирает — ждём его сборку, вторую не запускаем', () => {
    assert.equal(waited.state, 'peer')
    assert.equal(logs.length, logged, 'свою сборку этот процесс не запускал')
    assert.equal(output(), 'четвёртая1')
  })
  peer.kill()

  put(dep, "export const word: string = 'пятая'\n")
  fs.mkdirSync(lock)
  const abandoned = Date.now() / 1000 - ABANDONED_LOCK_AGE_S
  fs.utimesSync(lock, abandoned, abandoned)
  const afterDead = run()
  check('8 замок умершего процесса не мешает: снимается, сборка идёт', () => {
    assert.equal(afterDead.state, 'built')
    assert.equal(output(), 'пятая1')
    assert.ok(!fs.existsSync(lock), 'замок остался после сборки')
  })
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

// ── настоящий сервер: один процесс, чистый stdout ─────────────────────────────────────────────────────────────
function childrenOf(pid) {
  // Только Linux: на других системах /proc нет, и проверка числа процессов пропускается явно, а не молча.
  if (!fs.existsSync('/proc/self/stat')) return null
  return fs
    .readdirSync('/proc')
    .filter((p) => /^\d+$/.test(p))
    .filter((p) => {
      try {
        return Number(fs.readFileSync(`/proc/${p}/stat`, 'utf8').split(') ').at(-1).split(' ')[1]) === pid
      } catch {
        return false // процесс успел завершиться между списком и чтением
      }
    })
}

const env = { ...process.env }
for (const name of ['TH_COLLECTOR', 'TH_PROJECT_KEY', 'TH_INGEST_KEY', 'TH_AGENT']) delete env[name]
const server = spawn(process.execPath, [launcher], { env, stdio: ['pipe', 'pipe', 'pipe'] })
let stdout = ''
let stderr = ''
server.stdout.on('data', (d) => (stdout += d))
server.stderr.on('data', (d) => (stderr += d))
const request = (id, method, params) => server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
const answer = (id) =>
  new Promise((resolve, reject) => {
    const started = Date.now()
    const timer = setInterval(() => {
      const line = stdout.split('\n').find((l) => l.includes(`"id":${id}`))
      if (line) {
        clearInterval(timer)
        resolve(JSON.parse(line))
      } else if (Date.now() - started > READY_TIMEOUT_MS) {
        clearInterval(timer)
        reject(new Error(`нет ответа на запрос ${id}; stderr: ${stderr.slice(-600)}`))
      }
    }, 50)
  })

try {
  request(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'launcher-e2e', version: '0' } })
  const init = await answer(1)
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
  request(2, 'tools/list', {})
  const tools = await answer(2)
  const kids = childrenOf(server.pid)

  check('9 запускалка отвечает как сервер доски', () => {
    assert.equal(init.result.serverInfo.name, 'tester-huester-remote')
    const names = tools.result.tools.map((t) => t.name)
    for (const must of ['whoami', 'get_report', 'submit_report']) assert.ok(names.includes(must), `нет инструмента ${must}`)
  })
  check('10 в stdout только протокол: каждая строка — JSON (pnpm писал туда свою шапку)', () => {
    for (const line of stdout.split('\n').filter(Boolean)) JSON.parse(line)
  })
  check(kids ? '11 сервер — один процесс: ни pnpm, ни tsx, ни оставшегося сборщика' : '11 число процессов не проверено: нет /proc', () => {
    if (kids) assert.deepEqual(kids.map((p) => fs.readFileSync(`/proc/${p}/cmdline`, 'utf8').replaceAll('\0', ' ').trim()), [])
  })
} finally {
  server.kill()
}

console.log(results.join('\n'))
console.log(failed ? `\nНЕ ПРОШЛО: ${failed}` : '\nвсё прошло')
process.exitCode = failed ? 1 : 0
