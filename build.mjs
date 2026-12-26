import { build } from 'esbuild'
import { cp, mkdir } from 'node:fs/promises'
await mkdir('dist', { recursive: true })
await build({
  entryPoints: ['web/app.tsx'],
  bundle: true,
  outdir: 'dist',
  minify: true,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
})
for (const name of ['index.html', 'icons', 'logo.svg'])
  await cp('web/' + name, 'dist/' + name, { recursive: true })
