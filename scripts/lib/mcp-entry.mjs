// Команда запуска MCP доски в записи ~/.claude.json. Одна на двоих: её пишет подключение нового агента
// (scripts/add-agent.mjs) и по ней же переводятся уже подключённые (scripts/relink-agents.mjs). Пока команда жила
// строкой внутри add-agent.mjs, сменить её значило оставить прежнюю во всех уже сделанных записях — их на хабе
// было 47, и каждая поднимала по две обёртки pnpm и tsx на каждый ход.
import path from 'node:path'

/** Запускалка относительно корня репозитория. Голый `node`: один процесс, без pnpm и tsx. */
export const LAUNCHER_REL = 'apps/mcp/bin/remote.mjs'

/** Claude Code хранит пути в ~/.claude.json с прямыми слэшами; сравнивать и писать нужно в том же виде. */
export function toPosix(p) {
  const s = String(p).replace(/\\/g, '/')
  return s.replace(/(?<!:)\/+$/, '')
}

/**
 * Команда записи для копии репозитория repoDir.
 * @param {string} repoDir
 * @returns {{ command: string, args: string[] }}
 */
export function launchCommand(repoDir) {
  return { command: 'node', args: [`${toPosix(repoDir)}/${LAUNCHER_REL}`] }
}

/** Та же команда одной строкой — для показа человеку. */
export function describeLaunch(repoDir) {
  const { command, args } = launchCommand(repoDir)
  return `${command} ${args.join(' ')}`
}

const samePath = (a, b) => toPosix(path.resolve(String(a))) === toPosix(path.resolve(String(b)))
const baseName = (command) => path.basename(String(command ?? '')).replace(/\.(cmd|exe)$/i, '')

/**
 * Чем запись запускает сервер:
 *   'current' — уже нынешней командой этой копии репозитория;
 *   'legacy'  — одной из прежних команд ЭТОЙ ЖЕ копии (pnpm --filter @th/mcp remote; npx tsx …/src/remote.ts);
 *   'foreign' — чем-то другим: другой копией репозитория или своей командой. Такую запись переводить нельзя —
 *               за ней чьё-то решение, которого отсюда не видно.
 * @param {{ command?: string, args?: string[] }} entry
 * @param {string} repoDir
 * @returns {'current' | 'legacy' | 'foreign'}
 */
export function classifyLaunch(entry, repoDir) {
  const args = Array.isArray(entry?.args) ? entry.args.map(String) : []
  const command = baseName(entry?.command)
  const now = launchCommand(repoDir)
  if (command === now.command && args.length === 1 && samePath(args[0], now.args[0])) return 'current'
  if (command === 'pnpm') {
    const dirAt = args.indexOf('-C')
    const rest = args.filter((_, i) => i !== dirAt && i !== dirAt + 1)
    const wanted = ['--filter', '@th/mcp', 'remote']
    const sameRest = rest.length === wanted.length && rest.every((a, i) => a === wanted[i])
    if (dirAt !== -1 && sameRest && samePath(args[dirAt + 1] ?? '', repoDir)) return 'legacy'
  }
  if (command === 'npx' || command === 'tsx') {
    const source = args.at(-1) ?? ''
    const before = args.slice(0, -1).filter((a) => a !== '-y' && a !== '--yes')
    const viaTsx = command === 'tsx' ? before.length === 0 : before.length === 1 && before[0] === 'tsx'
    if (viaTsx && samePath(source, path.join(repoDir, 'apps', 'mcp', 'src', 'remote.ts'))) return 'legacy'
  }
  return 'foreign'
}
