import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { handleCadApi } from './launcher/cadConvert.mjs'

/**
 * DWG ⇄ DXF converter for the CAD module (/api/cad/status, /api/cad/convert).
 * The same handler runs in the launcher (launcher/server.mjs) that serves the built app.
 */
function cadConverter(): Plugin {
  return {
    name: 'cad-dwg-converter',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!handleCadApi(req, res)) next()
      })
    },
  }
}

/**
 * Offline app: writes sw.js (from pwa/sw.js) with the list of every built file, so the
 * service worker keeps them all on the first visit. The version changes with the files.
 */
function pwa(): Plugin {
  return {
    name: 'vedien-pwa',
    apply: 'build',
    generateBundle(_options, bundle) {
      const publicFiles = readdirSync('public').map((f) => `/${f}`)
      const files = ['/', '/index.html', ...publicFiles, ...Object.keys(bundle).filter((f) => f !== 'index.html').map((f) => `/${f}`)]
      const template = readFileSync('pwa/sw.js', 'utf8')
      const version = createHash('sha1').update(files.sort().join('\n')).update(template).digest('hex').slice(0, 10)
      const source = template
        .replace('__VERSION__', version)
        .replace('__PRECACHE__', JSON.stringify([...new Set(files)], null, 2))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), cadConverter(), pwa()],
  build: {
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        // Libraries change less often than the app: their own file stays cached across updates.
        codeSplitting: {
          groups: [{ name: 'vendor', test: /node_modules[\\/](react|react-dom|scheduler|konva|react-konva|its-fine|zustand|uuid)[\\/]/ }],
        },
      },
    },
  },
})
