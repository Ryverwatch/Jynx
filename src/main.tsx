import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import { applySettings, DEFAULT_SETTINGS } from './lib/settings'

applySettings({
  ...DEFAULT_SETTINGS,
  visualStyle: localStorage.getItem('skoolchat_visual_style') === 'classic' ? 'classic' : 'glass',
})

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // The app remains fully usable when service workers are unavailable.
    })
  })
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
