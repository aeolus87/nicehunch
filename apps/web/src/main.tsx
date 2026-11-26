import { AccountGate } from './features/AccountGate'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@/styles/theme.css'
import App from './App'
import './styles/workspace.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AccountGate>
      <App />
    </AccountGate>
  </StrictMode>,
)
