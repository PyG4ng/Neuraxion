import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import './theme/fonts/fonts.css'
import './theme/tokens.css'
import './styles/base.css'
import './styles/layout.css'
import './styles/loan.css'
import './styles/decision.css'
import './styles/model.css'
import './styles/history.css'
import './styles/tour.css'
import './styles/motion.css'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
