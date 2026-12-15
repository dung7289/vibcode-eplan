import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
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

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), cadConverter()],
})
