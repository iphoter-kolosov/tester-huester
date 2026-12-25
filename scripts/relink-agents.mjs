#!/usr/bin/env node
// Перевести уже подключённых агентов на нынешнюю команду запуска MCP доски.
//
// add-agent.mjs пишет команду один раз, при подключении, и уже сделанную запись не трогает (без --force — отказ).
// Поэтому смена команды в репозитории до подключённых агентов сама не доходит: 25.12.2026 на хабе 47 проектов
// продолжали бы поднимать `pnpm --filter @th/mcp remote` — шесть процессов и ~123 МБ на каждый ход вместо одного
// процесса и ~40 МБ. Этот скрипт меняет в записях ТОЛЬКО command и args; ключи, имя агента и адрес доски остаются.
//
// Файлов настроек несколько: ход с отдельным входом подписки (CLAUDE_CONFIG_DIR) читает СВОЙ .claude.json из
// ~/.claude-accounts/<вход>/, а не общий. 25.12.2026 перевод одного ~/.claude.json не изменил ни одного хода хаба:
// все они шли через такой вход. Поэтому обходятся все.
//
//   node scripts/relink-agents.mjs                 все записи этого сервера в ~/.claude.json и ~/.claude-accounts/*/.claude.json
//   node scripts/relink-agents.mjs --dir <каталог> только запись одного каталога агента (проба перед остальными)
//   node scripts/relink-agents.mjs --dry-run       показать, что изменится, и ничего не записать
//
// Проверка: node scripts/relink-agents-e2e.mjs (свой дом, свой ~/.claude.json).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { LAUNCHER_REL, classifyLaunch, describeLaunch, launchCommand, toPosix } from './lib/mcp-entry.mjs'

const DEFAULT_SERVER_NAME = 'tester-huester'
const REPO_DIR = toPosix(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'))
const MAIN_CONFIG = path.join(os.homedir(), '.claude.json')
const ACCOUNTS_DIR = path.join(os.homedir(), '.claude-accounts')
/** Код выхода «записано, но часть записей снова старая»: файл между чтением и записью переписал кто-то ещё. */
const EXIT_RACED = 2

const USAGE = `
Перевести подключённых агентов на нынешнюю команду запуска MCP доски (${describeLaunch(REPO_DIR)}).

  node scripts/relink-agents.mjs [ключи]

  --dir <каталог>   только запись этого каталога агента
  --server <имя>    имя MCP-сервера в конфиге (по умолчанию ${DEFAULT_SERVER_NAME})
  --dry-run         показать, что изменится, и ничего не записать
  --help            эта справка
`

const out = (s) => fs.writeSync(1, s)
const errOut = (s) => fs.writeSync(2, s)

class Abort extends Error {
  constructor(lines) {
    super(lines.join(' '))
    this.lines = lines
  }
}
const fail = (...lines) => {
  throw new Abort(lines)
}

function parseArgs(argv) {
  const flags = { dir: null, server: null, dryRun: false, help: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--dry-run') { flags.dryRun = true; continue }
    if (arg === '--help' || arg === '-h') { flags.help = true; continue }
    if (arg === '--dir' || arg === '--server') {
      const value = argv[++i]
      if (value == null) fail(`${arg} требует значение.`)
      flags[arg.slice(2)] = value
      continue
    }
    fail(`Неизвестный аргумент ${arg}.`, USAGE.trim())
  }
  return flags
}

/** Общий файл настроек и файлы отдельных входов подписки — те, что есть на диске. */
function configFiles() {
  const accounts = fs.existsSync(ACCOUNTS_DIR)
    ? fs.readdirSync(ACCOUNTS_DIR).sort().map((name) => path.join(ACCOUNTS_DIR, name, '.claude.json'))
    : []
  const files = [MAIN_CONFIG, ...accounts].filter((file) => fs.existsSync(file))
  if (files.length === 0) fail(`Файла ${MAIN_CONFIG} нет — переводить нечего.`)
  return files
}

function readConfig(file) {
  const raw = fs.readFileSync(file, 'utf8')
  try {
    return { raw, config: JSON.parse(raw) }
  } catch (e) {
    fail(`${file} не разбирается как JSON: ${String(e?.message ?? e)}`, 'Чинить его вслепую скрипт не будет.')
  }
}

/** Записи сервера по каталогам, разложенные по тому, чем они запускают сервер. */
function survey(config, serverName, onlyDir) {
  const found = { current: [], legacy: [], foreign: [] }
  for (const [dir, project] of Object.entries(config.projects ?? {})) {
    if (onlyDir && toPosix(dir) !== onlyDir) continue
    const entry = project?.mcpServers?.[serverName]
    if (!entry) continue
    found[classifyLaunch(entry, REPO_DIR)].push(dir)
  }
  return found
}

function main() {
  const flags = parseArgs(process.argv.slice(2))
  if (flags.help) {
    out(USAGE)
    return
  }
  const serverName = (flags.server ?? DEFAULT_SERVER_NAME).trim()
  if (!serverName) fail('--server пустой.')
  const onlyDir = flags.dir ? toPosix(path.resolve(flags.dir)) : null
  if (!fs.existsSync(path.join(REPO_DIR, LAUNCHER_REL))) {
    fail(`В "${REPO_DIR}" нет ${LAUNCHER_REL} — переводить записи на команду, которая не запустится, нельзя.`)
  }

  const files = configFiles()
  // Сначала разобрать все: нечитаемый второй файл должен остановить работу до первой записи, а не посередине.
  const surveyed = files.map((file) => survey(readConfig(file).config, serverName, onlyDir))
  const total = surveyed.reduce((n, f) => n + f.current.length + f.legacy.length + f.foreign.length, 0)
  if (onlyDir && total === 0) fail(`Для каталога ${onlyDir} сервер "${serverName}" не настроен — подключает его add-agent.mjs.`)

  out(`команда:  ${describeLaunch(REPO_DIR)}\n`)
  let moved = 0
  for (const file of files) moved += relinkFile(file, serverName, onlyDir, flags.dryRun)
  if (moved > 0) out('Работающие агенты подхватят новую команду со следующего запуска: MCP-серверы читаются один раз при старте.\n')
}

/** Перевести записи одного файла настроек. Возвращает, сколько переведено. */
function relinkFile(file, serverName, onlyDir, dryRun) {
  const { raw, config } = readConfig(file)
  const before = survey(config, serverName, onlyDir)
  const total = before.current.length + before.legacy.length + before.foreign.length
  out(
    `${file}\nзаписей сервера "${serverName}": ${total} — на прежней команде ${before.legacy.length}, ` +
    `уже на нынешней ${before.current.length}, со своей командой ${before.foreign.length}\n`,
  )
  for (const dir of before.foreign) {
    const e = config.projects[dir].mcpServers[serverName]
    out(`  не трогаю ${dir}: своя команда «${e.command} ${(e.args ?? []).join(' ')}»\n`)
  }
  if (before.legacy.length === 0) {
    out('переводить нечего.\n')
    return 0
  }
  if (dryRun) {
    for (const dir of before.legacy) out(`  перевёл бы ${dir}\n`)
    out('--dry-run: ничего не записано.\n')
    return 0
  }

  for (const dir of before.legacy) Object.assign(config.projects[dir].mcpServers[serverName], launchCommand(REPO_DIR))

  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.(\d+)Z$/, '-$1').replace('T', '-')
  const backup = `${file}.bak-${stamp}`
  fs.copyFileSync(file, backup)
  // Формат сохраняется как был — та же причина, что в add-agent.mjs: правку должно быть видно в сравнении.
  const pretty = raw.includes('\n')
  const next = JSON.stringify(config, null, pretty ? 2 : 0) + (raw.endsWith('\n') ? '\n' : '')
  // Через соседний файл и переименование: приложение агента читает этот файл на каждом ходу, и половину записи
  // оно увидеть не должно. Права — как у оригинала: в файле ключи досок.
  const tmp = `${file}.relink-${process.pid}.tmp`
  try {
    fs.writeFileSync(tmp, next, { encoding: 'utf8', mode: fs.statSync(file).mode })
    fs.renameSync(tmp, file)
  } catch (e) {
    fs.rmSync(tmp, { force: true })
    throw e
  }

  // Доказательство с диска, а не намерение. Приложение агента само переписывает этот файл; попади его запись между
  // нашим чтением и переименованием — часть записей вернулась бы к прежней команде. Тогда это видно здесь, и
  // повторный запуск доделывает остаток.
  const after = survey(readConfig(file).config, serverName, onlyDir)
  out(`переведено: ${before.legacy.length - after.legacy.length} из ${before.legacy.length}; резервная копия ${path.basename(backup)}\n`)
  if (after.legacy.length > 0) {
    out(`ОСТАЛОСЬ на прежней команде: ${after.legacy.length} — файл в это время переписал кто-то ещё. Запустите ещё раз.\n`)
    process.exitCode = EXIT_RACED
  }
  return before.legacy.length - after.legacy.length
}

try {
  main()
} catch (e) {
  errOut(
    e instanceof Abort
      ? `\nНЕ СДЕЛАНО: ${e.lines.join('\n  ')}\n`
      : `\nНЕ СДЕЛАНО: непредвиденная ошибка.\n  ${String(e?.stack ?? e)}\n`,
  )
  process.exitCode = 1
}
