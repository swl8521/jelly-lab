import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import SharedViewer from './components/SharedViewer.tsx'
import MiningViewer from './components/MiningViewer.tsx'

// Mining is the main page; the shared jelly world and lab remain explicit routes.
const asked = new URLSearchParams(window.location.search)
const isShared = asked.get('shared') === '1'
const isLab = asked.get('lab') === '1'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isLab ? <App /> : isShared ? <SharedViewer /> : <MiningViewer />}
  </StrictMode>,
)
