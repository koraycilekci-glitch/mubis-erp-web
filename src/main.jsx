import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import { AuthProvider } from './context/AuthContext'
import { Trash2 } from 'lucide-react'

if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    // 2.8.391: Service worker artik KULLANILMIYOR. Eskiden burada SW her
    // acilista yeniden kaydediliyordu; sw.js activate'te kendini kaldirip
    // tum sekmeleri yeniden yukluyordu -> yeni yayin sonrasi eski JS
    // parcalari onbellekten servis edilmeye devam ediyordu ("gönderim izni
    // yok" gibi ESKI metinler goruluyordu). Artik sadece temizlik yapilir,
    // yeniden KAYIT YAPILMAZ. /sw.js sunucuda "kendini kaldiran" surum
    // olarak kalir; eski SW'si olan tarayicilar onu bir kez alip kurtulur.
    try {
      const regs = await navigator.serviceWorker.getRegistrations()
      await Promise.all(regs.map(r => r.unregister()))
      if (window.caches) {
        const keys = await caches.keys()
        await Promise.all(keys.map(k => caches.delete(k)))
      }
    } catch { /* yoksay */ }
  })
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </React.StrictMode>,
)
