import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initProjectSync } from './persistence/projectSync'
import { loadGlobalParts } from './partLibrary'
import { initMcpBridge } from './bridge/mcpBridge'
import { ErrorBoundary, FolderConflictDialog, TabTakenOverlay } from './components/AppGuards'

// Open the last project and save every change automatically (browser + project folder).
void initProjectSync()
// Manufacturer parts library shared by every project on this computer.
void loadGlobalParts()
// Live bridge to Claude (MCP), when the user left it on.
initMcpBridge()

// Offline: the built app is kept by a service worker (not in development, where files change).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
      <FolderConflictDialog />
      <TabTakenOverlay />
    </ErrorBoundary>
  </StrictMode>,
)
