import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import SharedViewer from './components/SharedViewer.tsx'

// The shared room is the front door. The lab is the same jellies on their
// own, for trying materials and settings without anyone else in the way.
const isLab = new URLSearchParams(window.location.search).get('lab') === '1'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isLab ? <App /> : <SharedViewer />}
  </StrictMode>,
)
