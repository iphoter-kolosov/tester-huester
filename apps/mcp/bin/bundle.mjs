// Сборка сервера MCP в один файл и проверка, что собранное не отстало от исходников.
//
// Зачем вообще собирать. Сервер запускается на КАЖДЫЙ ход агента, и до 25.12.2026 запускался как
// `pnpm --filter @th/mcp remote` → `tsx src/remote.ts`: шесть процессов и ~123 МБ на ход, из которых сам сервер —
// треть. На хабе память — предел числа одновременных ходов, так что обёртки стоили двух мест очереди.
// Один файл и голый `node` — один процесс и ~40 МБ.
//
// Почему сборка по требованию, а не шагом установки. tsx давал одно свойство даром: после `git pull` следующий
// запуск идёт уже по новым исходникам. Сборка «один раз при установке» это свойство молча теряет — агенты неделями
// работали бы по старому контракту, и никто бы не узнал. Поэтому свежесть проверяется на каждом запуске (stat всех
// входов из metafile — около двухсот файлов, единицы миллисекунд), а пересборка случается только после правки.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

/** Меняется вместе с настройками esbuild ниже: сборка, сделанная с другими настройками, свежей не считается. */
const BUILD_FORMAT = 1
/** Нижняя версия node, под которую собираем: на ней работает хаб. */
const NODE_TARGET = 'node22'
/** CommonJS-зависимости (ajv и другие) внутри ESM-файла зовут require() встроенных модулей, а в ESM его нет. */
const REQUIRE_BANNER =
  "import { createRequire as __thCreateRequire } from 'node:module'; const require = __thCreateRequire(import.meta.url);"

/** Запас на грубые часы файловой системы: вход, изменённый за это время до начала сборки, считается неустоявшимся. */
const MTIME_SLACK_MS = 2000
/** Отпечаток, который не совпадёт ни с одним настоящим файлом. @type {[number, number]} */
const UNSETTLED = [0, -1]

/** Сколько конца вывода упавшей сборки попадает в сообщение: причина там в последних строках. */
const ERROR_TAIL_CHARS = 1200
/** Дольше этого сборка не идёт даже на загруженном сервере: замок старше — след умершего процесса, его снимают. */
const LOCK_STALE_MS = 60_000
/** Сколько ждать соседнюю сборку, прежде чем собрать самому. Обычная сборка — меньше секунды. */
const LOCK_WAIT_MS = 15_000
const LOCK_POLL_MS = 100
/** Отдельный процесс сборки (см. buildDetached). */
const BUILD_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'build.mjs')

const require = createRequire(import.meta.url)

/** @typedef {{ entry: string, outDir: string, root: string }} BundleSpec  entry — исходник, root — корень репозитория */
/** @typedef {{ format: number, inputs: Record<string, [number, number]> }} BundleMeta  входы: путь от root → [mtimeMs, size] */

/** @param {BundleSpec} spec */
export function bundlePaths(spec) {
  const name = path.basename(spec.entry).replace(/\.[cm]?ts$/, '')
  return {
    bundle: path.join(spec.outDir, `${name}.mjs`),
    meta: path.join(spec.outDir, `${name}.inputs.json`),
    lock: path.join(spec.outDir, `${name}.building`),
  }
}

/** @returns {[number, number] | null} */
function stamp(file) {
  const s = fs.statSync(file, { throwIfNoEntry: false })
  return s ? [s.mtimeMs, s.size] : null
}

/**
 * Почему сборку нельзя брать как есть — или null, если она свежая.
 * @param {BundleSpec} spec
 * @returns {string | null}
 */
export function staleReason(spec) {
  const { bundle, meta } = bundlePaths(spec)
  if (!fs.existsSync(bundle)) return 'сборки ещё нет'
  /** @type {BundleMeta} */
  let known
  try {
    known = JSON.parse(fs.readFileSync(meta, 'utf8'))
  } catch (e) {
    // Нет списка входов или он оборван на полуслове — сверять не с чем, значит сборке верить нельзя.
    return `список входов сборки не читается (${e?.code ?? e?.name ?? 'ошибка'})`
  }
  if (known.format !== BUILD_FORMAT) return 'сборка сделана с другими настройками'
  for (const [rel, was] of Object.entries(known.inputs ?? {})) {
    const now = stamp(path.resolve(spec.root, rel))
    if (!now) return `исчез ${rel}`
    if (now[0] !== was[0] || now[1] !== was[1]) return `изменился ${rel}`
  }
  return null
}

/** Запись через соседний временный файл: параллельный запуск видит либо прежний файл целиком, либо новый целиком. */
function writeAtomic(file, write) {
  const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`
  try {
    write(tmp)
    fs.renameSync(tmp, file)
  } catch (e) {
    fs.rmSync(tmp, { force: true })
    throw e
  }
}

/**
 * Собрать заново — в ЭТОМ процессе. Зовёт её только bin/build.mjs; серверу нужна buildDetached.
 * @param {BundleSpec} spec
 * @returns {{ ms: number, inputs: number }}
 */
export function build(spec) {
  let esbuild
  try {
    esbuild = require('esbuild')
  } catch (e) {
    throw new Error(
      `сборщик esbuild не найден (${e?.code ?? e}). В корне репозитория выполните: pnpm install`,
      { cause: e },
    )
  }
  const { bundle, meta } = bundlePaths(spec)
  fs.mkdirSync(spec.outDir, { recursive: true })
  const started = performance.now()
  const startedAt = Date.now()
  /** @type {BundleMeta} */
  const next = { format: BUILD_FORMAT, inputs: {} }
  writeAtomic(bundle, (tmp) => {
    const result = esbuild.buildSync({
      entryPoints: [spec.entry],
      absWorkingDir: spec.root,
      outfile: tmp,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: NODE_TARGET,
      metafile: true,
      banner: { js: REQUIRE_BANNER },
      // Только ошибки и только в stderr: stdout сервера — это канал протокола MCP, чужая строка в нём ломает клиента.
      logLevel: 'error',
    })
    // Список входов известен только после сборки, поэтому и отпечатки снимаются после неё. Файл, сохранённый ПОКА
    // шла сборка, получил бы отпечаток новее того текста, что попал в сборку, — и старая сборка сошла бы за свежую.
    // Такому входу пишется заведомо несовпадающий отпечаток: следующий запуск пересоберёт.
    for (const rel of Object.keys(result.metafile.inputs)) {
      const s = stamp(path.resolve(spec.root, rel))
      if (s) next.inputs[rel] = s[0] >= startedAt - MTIME_SLACK_MS ? UNSETTLED : s
    }
  })
  writeAtomic(meta, (tmp) => fs.writeFileSync(tmp, JSON.stringify(next), 'utf8'))
  return { ms: Math.round(performance.now() - started), inputs: Object.keys(next.inputs).length }
}

/**
 * Собрать заново отдельным процессом node, который после сборки завершается целиком.
 *
 * Не в процессе сервера: esbuild на каждый вызов, даже синхронный, оставляет рабочий поток и живой дочерний
 * `esbuild --service` — их и поймала проверка «сервер — один процесс». Сервер живёт весь ход агента, и держать
 * рядом с ним сборщик значило бы вернуть ту самую лишнюю память, ради которой убраны pnpm и tsx.
 * @param {BundleSpec} spec
 * @returns {{ ms: number, inputs: number }}
 */
export function buildDetached(spec) {
  const run = spawnSync(process.execPath, [BUILD_SCRIPT, spec.entry, spec.outDir, spec.root], {
    encoding: 'utf8',
    // stdout — итог сборки одной строкой JSON; stderr забирается, чтобы причина отказа попала в сообщение целиком.
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (run.error) throw new Error(`процесс сборки не запустился: ${run.error.message}`, { cause: run.error })
  if (run.status !== 0) {
    throw new Error(`сборка завершилась с кодом ${run.status ?? run.signal}: ${run.stderr.trim().slice(-ERROR_TAIL_CHARS)}`)
  }
  return JSON.parse(run.stdout)
}

/** Пауза без цикла событий: запускалка до старта сервера работает синхронно. */
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/**
 * Занять право собирать. Каталог, а не файл: mkdir либо создаёт его, либо отказывает — проверки «есть ли» с окном
 * между проверкой и созданием тут нет.
 * @returns {boolean} false — прямо сейчас собирает соседний процесс
 */
function takeLock(lock) {
  for (const attempt of [1, 2]) {
    try {
      fs.mkdirSync(lock)
      return true
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e
      const held = fs.statSync(lock, { throwIfNoEntry: false })
      if (held && Date.now() - held.mtimeMs < LOCK_STALE_MS) return false
      // Замок пережил любую настоящую сборку — его хозяин умер. Снять и занять самому (вторая попытка).
      if (attempt === 1) fs.rmSync(lock, { recursive: true, force: true })
    }
  }
  return false
}

/** Дождаться, пока соседний процесс отпустит замок. @returns {boolean} true — отпустил, false — не дождались */
function waitForPeer(lock) {
  const until = Date.now() + LOCK_WAIT_MS
  while (Date.now() < until) {
    if (!fs.existsSync(lock)) return true
    sleepSync(LOCK_POLL_MS)
  }
  return false
}

/**
 * Путь к сборке, которую можно запускать: свежая берётся как есть, отставшая пересобирается.
 *
 * Собирает один. После правки исходников и перезапуска хаба полтора десятка ходов стартуют в одну секунду; собирай
 * каждый сам — это полтора десятка сборщиков разом на сервере, где память и есть узкое место. Остальные ждут
 * первого и берут его сборку.
 *
 * Пересборка не удалась, а прежняя сборка есть — запускается прежняя, с громкой строкой в журнале. Репозиторий
 * на хабе — одновременно рабочая папка и место, откуда сервер стартует у всех проектов: файл, сохранённый на
 * середине правки, иначе отнял бы инструменты доски у каждого хода, начавшегося в эту минуту.
 *
 * @param {BundleSpec & { log: (line: string) => void }} spec
 * @returns {{ bundle: string, state: 'fresh' | 'built' | 'peer' | 'stale' }}  peer — взята сборка соседнего процесса
 */
export function ensureBundle(spec) {
  const { bundle, meta, lock } = bundlePaths(spec)
  const reason = staleReason(spec)
  if (!reason) return { bundle, state: 'fresh' }
  fs.mkdirSync(spec.outDir, { recursive: true })
  let mine = takeLock(lock)
  if (!mine) {
    const metaBefore = stamp(meta)
    if (waitForPeer(lock)) {
      const metaAfter = stamp(meta)
      // Сосед записал новый список входов — значит, собрал из тех же исходников только что. Сверять отпечатки
      // заново нельзя: вход, сохранённый перед самой сборкой, помечен неустоявшимся, и ждать «свежести» пришлось бы
      // до следующей сборки.
      const rebuilt = metaAfter && (!metaBefore || metaAfter[0] !== metaBefore[0] || metaAfter[1] !== metaBefore[1])
      if (fs.existsSync(bundle) && (rebuilt || !staleReason(spec))) return { bundle, state: 'peer' }
    }
    // Сосед не справился или завис: собираем сами, с замком или без — ход не должен остаться без доски.
    mine = takeLock(lock)
  }
  try {
    const done = buildDetached(spec)
    spec.log(`сборка обновлена (${reason}): ${done.inputs} файлов за ${done.ms} мс`)
    return { bundle, state: 'built' }
  } catch (e) {
    if (!fs.existsSync(bundle)) throw e
    spec.log(`ПЕРЕСБОРКА НЕ УДАЛАСЬ (${reason}) — работает ПРЕЖНЯЯ сборка, исходники новее неё: ${String(e?.message ?? e)}`)
    return { bundle, state: 'stale' }
  } finally {
    if (mine) fs.rmSync(lock, { recursive: true, force: true })
  }
}
