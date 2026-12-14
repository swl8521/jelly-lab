import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import MiningViewer from './components/MiningViewer.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MiningViewer />
  </StrictMode>,
)
