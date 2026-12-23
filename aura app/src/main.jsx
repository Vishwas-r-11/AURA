import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { Esp32Provider } from './context/Esp32Context.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Esp32Provider>
      <App />
    </Esp32Provider>
  </StrictMode>,
)
