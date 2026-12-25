import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import { AuthProvider } from './context/AuthContext'
import { Trash2 } from 'lucide-react'
import { temaOnIsit } from './utils/temaDeposu'

// 2.8.484: Surum damgasi (tani + destek icin). Entry parcasinin adini da
// tazeler; boylece onbellekte bozuk kalmis eski entry parcalari devre disi kalir.
window.MUBIS_SURUM = '2.8.484'
try { document.documentElement.dataset.mubisSurum = window.MUBIS_SURUM } catch { /* yoksay */ }

// Özel Günler Tema Sistemi: ayarı arka planda ısıt (tema kapalıysa hiçbir şey değişmez)
temaOnIsit()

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

// 2.8.410: Yeni yayinda eski JS parca adlari degisiyor; sayfa acikken deploy
// yapilirsa "Failed to fetch dynamically imported module" hatasi cikiyordu.
// Bu durumda sayfa BIR KEZ otomatik yenilenir (en fazla 10 dakikada bir).
const YENILEME_ANAHTARI = 'mubis_chunk_yenileme'
function parcaHatasindaYenile() {
  try {
    const son = Number(sessionStorage.getItem(YENILEME_ANAHTARI) || 0)
    if (Date.now() - son < 10 * 60 * 1000) return false
    sessionStorage.setItem(YENILEME_ANAHTARI, String(Date.now()))
  } catch { /* yoksay */ }
  window.location.reload()
  return true
}
window.addEventListener('vite:preloadError', (event) => {
  if (parcaHatasindaYenile()) event.preventDefault()
})
window.addEventListener('error', (event) => {
  const mesaj = String(event?.message || '')
  if (/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(mesaj)) {
    parcaHatasindaYenile()
  }
}, true)

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </React.StrictMode>,
)
