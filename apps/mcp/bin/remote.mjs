#!/usr/bin/env node
// Удалённый MCP доски одним процессом: `node apps/mcp/bin/remote.mjs`. Это и есть команда, которую
// scripts/add-agent.mjs пишет в ~/.claude.json агента (scripts/lib/mcp-entry.mjs).
//
// Файл нарочно на голом JavaScript и без зависимостей: его исполняет `node` без загрузчиков, а всё, что требует
// TypeScript, лежит в собранном dist/remote.mjs — сборку и её свежесть ведёт ./bundle.mjs.
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { ensureBundle } from './bundle.mjs'

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const { bundle } = ensureBundle({
  entry: path.join(appDir, 'src', 'remote.ts'),
  outDir: path.join(appDir, 'dist'),
  root: path.resolve(appDir, '..', '..'),
  // stderr: stdout занят протоколом MCP.
  log: (line) => console.error(`[mcp-remote] ${line}`),
})

// Адресом file://, а не путём: на Windows путь с буквой диска import() принимает за схему.
await import(pathToFileURL(bundle).href)
