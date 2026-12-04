import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import SharedViewer from './components/SharedViewer.tsx'
import GlobeViewer from './components/GlobeViewer.tsx'

// The shared room is the front door. The lab is the same jellies on their
// own, for trying materials and settings without anyone else in the way, and
// the globe is the Moon as a ball - one jelly, no network - while the shared
// room is still flat. See docs/SPHERE_MOON.md.
const asked = new URLSearchParams(window.location.search)
const isLab = asked.get('lab') === '1'
const isGlobe = asked.get('globe') === '1'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isGlobe ? <GlobeViewer /> : isLab ? <App /> : <SharedViewer />}
  </StrictMode>,
)
