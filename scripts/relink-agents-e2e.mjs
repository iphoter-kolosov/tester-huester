#!/usr/bin/env node
// Проверка scripts/relink-agents.mjs на своём доме и своём ~/.claude.json: настоящий конфиг не трогается.
//
//   node scripts/relink-agents-e2e.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoDir = path.resolve(here, '..').replace(/\\/g, '/')
const script = path.join(here, 'relink-agents.mjs')
const NOW_ARGS = [`${repoDir}/apps/mcp/bin/remote.mjs`]
const OLD_ARGS = ['-C', repoDir, '--filter', '@th/mcp', 'remote']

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

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'th-relink-'))
const configFile = path.join(home, '.claude.json')
const envOf = (agent) => ({ TH_COLLECTOR: 'https://board.example', TH_PROJECT_KEY: `thr_${agent}`, TH_AGENT: agent, TH_INGEST_KEY: `th_${agent}` })
const old = (agent) => ({ type: 'stdio', command: 'pnpm', args: [...OLD_ARGS], env: envOf(agent) })

/** Конфиг-образец: три проекта на прежней команде, один уже на нынешней, один на чужой копии, один без доски. */
function seed(pretty) {
  const config = {
    numStartups: 7,
    projects: {
      '/p/one': { allowedTools: ['x'], mcpServers: { 'tester-huester': old('one'), other: { command: 'uvx', args: ['thing'] } } },
      '/p/two': { mcpServers: { 'tester-huester': old('two') } },
      '/p/example': { mcpServers: { 'tester-huester': { command: 'npx', args: ['-y', 'tsx', `${repoDir}/apps/mcp/src/remote.ts`], env: envOf('example') } } },
      '/p/now': { mcpServers: { 'tester-huester': { type: 'stdio', command: 'node', args: [...NOW_ARGS], env: envOf('now') } } },
      '/p/foreign': { mcpServers: { 'tester-huester': { command: 'pnpm', args: ['-C', '/elsewhere/tester-huester', '--filter', '@th/mcp', 'remote'], env: envOf('foreign') } } },
      '/p/none': { mcpServers: {} },
    },
  }
  fs.writeFileSync(configFile, JSON.stringify(config, null, pretty ? 2 : 0), { mode: 0o600 })
  return config
}
const read = () => JSON.parse(fs.readFileSync(configFile, 'utf8'))
const entry = (dir) => read().projects[dir].mcpServers['tester-huester']
const backups = () => fs.readdirSync(home).filter((f) => f.startsWith('.claude.json.bak-'))
const run = (...args) => {
  // os.homedir() берёт дом из HOME (Linux, macOS) и USERPROFILE (Windows).
  const r = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home } })
  return { code: r.status, out: r.stdout, err: r.stderr }
}

try {
  const seeded = seed(false)

  const dry = run('--dry-run')
  check('1 --dry-run называет, что изменится, и ничего не пишет', () => {
    assert.equal(dry.code, 0, dry.err)
    assert.ok(dry.out.includes('на прежней команде 3'), dry.out)
    assert.deepEqual(read(), seeded)
    assert.deepEqual(backups(), [])
  })

  const one = run('--dir', '/p/one')
  check('2 --dir переводит только названный каталог — проба перед остальными', () => {
    assert.equal(one.code, 0, one.err)
    assert.deepEqual(entry('/p/one').args, NOW_ARGS)
    assert.equal(entry('/p/one').command, 'node')
    assert.deepEqual(entry('/p/two').args, OLD_ARGS)
  })

  const all = run()
  check('3 без ключей переводятся все записи на прежних командах этой копии репозитория', () => {
    assert.equal(all.code, 0, all.err)
    for (const dir of ['/p/one', '/p/two', '/p/example', '/p/now']) {
      assert.equal(entry(dir).command, 'node', dir)
      assert.deepEqual(entry(dir).args, NOW_ARGS, dir)
    }
  })
  check('4 меняются только command и args: ключи, имя агента, соседние серверы и прочие поля — как были', () => {
    const after = read()
    assert.deepEqual(after.projects['/p/one'].mcpServers['tester-huester'].env, envOf('one'))
    assert.equal(after.projects['/p/one'].mcpServers['tester-huester'].type, 'stdio')
    assert.deepEqual(after.projects['/p/one'].mcpServers.other, seeded.projects['/p/one'].mcpServers.other)
    assert.deepEqual(after.projects['/p/one'].allowedTools, ['x'])
    assert.equal(after.numStartups, 7)
    assert.deepEqual(after.projects['/p/none'], seeded.projects['/p/none'])
  })
  check('5 запись на другой копии репозитория не трогается и названа в выводе', () => {
    assert.deepEqual(entry('/p/foreign'), seeded.projects['/p/foreign'].mcpServers['tester-huester'])
    assert.ok(all.out.includes('не трогаю /p/foreign'), all.out)
  })
  check('6 формат файла и права сохранены, перед каждой записью — резервная копия', () => {
    assert.ok(!fs.readFileSync(configFile, 'utf8').includes('\n'), 'компактный файл развернулся в строки')
    if (process.platform !== 'win32') assert.equal(fs.statSync(configFile).mode & 0o777, 0o600)
    assert.equal(backups().length, 2)
  })

  const again = run()
  check('7 повторный запуск ничего не пишет: переводить нечего', () => {
    assert.equal(again.code, 0, again.err)
    assert.ok(again.out.includes('переводить нечего'), again.out)
    assert.equal(backups().length, 2)
  })

  seed(true)
  run()
  check('8 развёрнутый файл остаётся развёрнутым', () => {
    assert.ok(fs.readFileSync(configFile, 'utf8').includes('\n  '))
    assert.deepEqual(entry('/p/two').args, NOW_ARGS)
  })

  const missing = run('--dir', '/p/none')
  check('9 каталог без записи доски — отказ с подсказкой, а не «готово»', () => {
    assert.equal(missing.code, 1)
    assert.ok(missing.err.includes('add-agent.mjs'), missing.err)
  })

  // Ход с отдельным входом подписки читает свой файл: перевести только общий значит не изменить у него ничего.
  seed(false)
  const account = path.join(home, '.claude-accounts', 'second')
  const accountFile = path.join(account, '.claude.json')
  fs.mkdirSync(account, { recursive: true })
  fs.mkdirSync(path.join(home, '.claude-accounts', 'empty'))
  fs.writeFileSync(path.join(home, '.claude-accounts', 'accounts.json'), '{}')
  fs.writeFileSync(accountFile, JSON.stringify({ projects: { '/p/one': { mcpServers: { 'tester-huester': old('one') } } } }), { mode: 0o600 })
  const both = run()
  check('10 переводятся и файлы отдельных входов подписки, копия ложится рядом с каждым', () => {
    assert.equal(both.code, 0, both.err)
    const moved = JSON.parse(fs.readFileSync(accountFile, 'utf8')).projects['/p/one'].mcpServers['tester-huester']
    assert.deepEqual(moved, { ...old('one'), command: 'node', args: NOW_ARGS })
    assert.deepEqual(entry('/p/one').args, NOW_ARGS)
    assert.equal(fs.readdirSync(account).filter((f) => f.startsWith('.claude.json.bak-')).length, 1)
  })

  seed(false)
  fs.writeFileSync(accountFile, '{не json')
  const broken = run()
  check('11 нечитаемый файл входа — отказ до первой записи', () => {
    assert.equal(broken.code, 1)
    assert.deepEqual(entry('/p/one').args, OLD_ARGS)
  })
} finally {
  fs.rmSync(home, { recursive: true, force: true })
}

console.log(results.join('\n'))
console.log(failed ? `\nНЕ ПРОШЛО: ${failed}` : '\nвсё прошло')
process.exitCode = failed ? 1 : 0
