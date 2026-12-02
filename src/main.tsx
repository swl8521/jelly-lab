import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import SharedViewer from './components/SharedViewer.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {new URLSearchParams(window.location.search).get('shared') === '1' ? <SharedViewer /> : <App />}
  </StrictMode>,
)
