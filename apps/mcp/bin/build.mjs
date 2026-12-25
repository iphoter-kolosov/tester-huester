#!/usr/bin/env node
// Одна сборка и выход: node bin/build.mjs <исходник> <папка сборки> <корень репозитория>.
// Запускается из bundle.mjs (buildDetached) отдельным процессом, чтобы сборщик не оставался жить рядом с сервером.
// Итог — одной строкой JSON в stdout; причина отказа — в stderr и ненулевой код.
import { build } from './bundle.mjs'

const [entry, outDir, root] = process.argv.slice(2)
if (!entry || !outDir || !root) {
  console.error('нужно три аргумента: <исходник> <папка сборки> <корень репозитория>')
  process.exit(1)
}
try {
  process.stdout.write(JSON.stringify(build({ entry, outDir, root })) + '\n')
} catch (e) {
  // Ошибки самого текста esbuild уже напечатал в stderr; здесь — то, что случилось вокруг сборки.
  console.error(String(e?.message ?? e))
  process.exitCode = 1
}
// Явный выход: рабочий поток esbuild сам процесс не отпускает.
process.exit()
