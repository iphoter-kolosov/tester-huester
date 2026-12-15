import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'

const here = (file) => fileURLToPath(new URL(file, import.meta.url))
for (const [entry, name] of [['index', 'embed.js'], ['early', 'embed-early.js']]) {
  const output = await build({
    entryPoints: [here(`./src/widget/${entry}.ts`)],
    platform: 'browser',
    target: 'es2020',
    format: 'iife',
    bundle: true,
    minify: true,
    metafile: true,
    write: false,
  })
  const bytes = output.outputFiles[0].contents
  const compressed = gzipSync(bytes).length
  if (output.outputFiles.length !== 1 || Object.keys(output.metafile.inputs).some((file) => file.includes('rrweb'))) {
    throw new Error('Embed must ship as one file without rrweb')
  }
  if (compressed > 150 * 1024) throw new Error(`Embed exceeds 150 KiB gzip (${compressed} bytes)`)
  await writeFile(here('../../apps/web/public/' + name), bytes)
  console.log(`${name} — ${compressed} bytes gzip`)
}
