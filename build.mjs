import { build } from 'esbuild'
import { tsImport } from 'tsx/esm/api'
import { cp, mkdir } from 'node:fs/promises'
// The workbench uses the same registry, without embedding server-side browser actions.
const { adapters, publicChoices } = await tsImport('./src/platforms/index.ts', import.meta.url)
const metadata = Object.fromEntries(
  Object.entries(adapters).map(([id, { name, icon, group, region, formats, provider }]) => [
    id,
    { name, icon, group, region, formats, provider },
  ]),
)
await mkdir('dist', { recursive: true })
await build({
  entryPoints: ['web/app.tsx'],
  bundle: true,
  plugins: [
    {
      name: 'platform-metadata',
      setup(build) {
        build.onLoad({ filter: /[\\/]src[\\/]platforms[\\/]index\.ts$/ }, () => ({
          contents: JSON.stringify({ adapters: metadata, publicChoices }),
          loader: 'json',
        }))
      },
    },
  ],
  outdir: 'dist',
  minify: true,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
})
for (const name of ['index.html', 'icons', 'logo.svg'])
  await cp('web/' + name, 'dist/' + name, { recursive: true })
