import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Fonts are self-hosted: no requests to Google Fonts, and the CSP can stay 'self'-only
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Register Service Worker for PWA Offline support
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then(reg => console.log('NexLock ServiceWorker registered: ', reg.scope))
      .catch(err => console.error('NexLock ServiceWorker registration failed: ', err));
  });
}
