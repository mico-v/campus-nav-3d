import { build } from 'vite'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Bundle the viewer and Three.js in one local file for offline review.
const out = process.env.STRUCTURE_OUT ?? 'artifacts/structure'
const result = await build({
  configFile: false,
  build: { write: false, lib: { entry: 'src/structure.ts', name: 'Library', formats: ['iife'] } },
})
const files = (Array.isArray(result) ? result[0] : result).output
const js = files.find(f => f.type === 'chunk').code
const css = files.find(f => f.fileName.endsWith('.css')).source
const license = await readFile('node_modules/three/LICENSE', 'utf8')
const template = await readFile('structure.html', 'utf8')
const html = template.replace(/<script type="module".*<\/script>/, () =>
  '<style>' + css + '</style>\n<!-- Three.js\n' + license + '-->\n<script>' + js.replace(/<\/script/ig, '<\\/script') + '</script>')
await mkdir(out, { recursive: true })
await writeFile(join(out, 'library.html'), html)
console.log(join(out, 'library.html'))
