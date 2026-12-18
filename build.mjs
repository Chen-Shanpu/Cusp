import { build } from 'esbuild'
import fs from 'node:fs'
const src = 'node_modules/pdfjs-dist/'
fs.mkdirSync('public', { recursive: true })
// Only PDF rendering is enabled. The PDF scripting sandbox isn't used by Cusp.
for (const dir of ['cmaps', 'standard_fonts', 'wasm'])
  fs.cpSync(src + dir, 'public/' + dir, {
    recursive: true,
    filter: file => !/quickjs-eval\.(js|wasm)$/.test(file),
  })
fs.copyFileSync(src + 'build/pdf.worker.min.mjs', 'public/worker.js')
await build({
  entryPoints: ['src/app.jsx'],
  bundle: true,
  minify: true,
  format: 'esm',
  splitting: true,
  legalComments: 'external',
  outdir: 'public',
  chunkNames: 'chunks/[name]-[hash]',
  assetNames: 'assets/[name]-[hash]',
  target: 'chrome125',
  loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file' },
  define: { 'process.env.NODE_ENV': '"production"' },
})
