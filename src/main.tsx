import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import SharedViewer from './components/SharedViewer.tsx'
import MiningViewer from './components/MiningViewer.tsx'

// The shared room is the front door, and its floor is the Moon as a ball.
// The lab is the same jellies on their own, on a flat table, for trying
// materials and settings without anyone else in the way. There used to be a
// third page, ?globe=1, which was the round Moon before the shared room was
// round; it is gone, because the shared room is where it ended up.
// See docs/SPHERE_MOON.md.
const asked = new URLSearchParams(window.location.search)
const isMining = asked.get('awaken') === '1' || asked.get('mining') === '1'
const isLab = asked.get('lab') === '1'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isLab ? <App /> : isMining ? <MiningViewer /> : <SharedViewer />}
  </StrictMode>,
)
