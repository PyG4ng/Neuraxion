import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
// Thème Institution : polices servies en local (aucun appel réseau), puis les variables de design.
import './theme/fonts/fonts.css'
import './theme/tokens.css'
import './styles/base.css'
import './styles/layout.css'
import './styles/loan.css'
import './styles/decision.css'
import './styles/training.css'
import './styles/history.css'
import './styles/compact.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
