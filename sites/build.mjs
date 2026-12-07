import { existsSync } from 'node:fs'
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { extname, join, relative, sep } from 'node:path'
import { build } from 'esbuild'

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
}

const webRoot = 'apps/web/dist'
const assets = {}
for (const entry of await readdir(webRoot, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue
  const file = join(entry.parentPath, entry.name)
  const url = '/' + relative(webRoot, file).split(sep).join('/')
  const type = types[extname(file)]
  if (!type) throw new Error(`Unsupported asset type: ${file}`)
  assets[url] = { type, content: await readFile(file, 'utf8') }
}
assets['/'] = assets['/index.html']

await rm('dist', { recursive: true, force: true })
await mkdir('dist/server', { recursive: true })
if (existsSync('.openai/hosting.json')) {
  await mkdir('dist/.openai', { recursive: true })
  await cp('.openai/hosting.json', 'dist/.openai/hosting.json')
}
await writeFile('dist/server/wrangler.json', JSON.stringify({
  name: 'muse-web',
  main: 'index.js',
  compatibility_date: '2026-05-15',
  d1_databases: [{ binding: 'DB', database_name: 'muse-web', database_id: 'DB', migrations_dir: '../../drizzle' }],
}, null, 2) + '\n')

const output = await build({
  entryPoints: ['sites/worker.ts'],
  outfile: 'dist/server/index.js',
  bundle: true,
  platform: 'browser',
  format: 'esm',
  minify: true,
  banner: { js: '// Muse Web – Sites Worker' },
  define: { MUSE_ASSETS: JSON.stringify(assets) },
  metafile: true,
})
if (Object.keys(output.metafile.outputs).length !== 1) {
  throw new Error('Expected one self-contained Worker module')
}
