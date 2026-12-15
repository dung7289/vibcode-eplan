import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { initProjectSync } from './persistence/projectSync'
import { loadGlobalParts } from './partLibrary'

// Open the last project and save every change automatically (browser + project folder).
void initProjectSync()
// Manufacturer parts library shared by every project on this computer.
void loadGlobalParts()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
