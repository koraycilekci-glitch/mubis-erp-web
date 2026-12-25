import React from 'react'

// 2.8.484: Yeni yayin sonrasi eski sekmede kalan sayfa, adi degisen JS parcasini
// isteyince "Failed to fetch dynamically imported module" hatasi alir. Bu durumda
// sayfa BIR KEZ otomatik yenilenir (main.jsx ile ayni sessionStorage korumasi).
const YENILEME_ANAHTARI = 'mubis_chunk_yenileme'
function parcaHatasindaYenile(hata) {
  const mesaj = String(hata?.message || hata || '')
  if (!/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(mesaj)) return false
  try {
    const son = Number(sessionStorage.getItem(YENILEME_ANAHTARI) || 0)
    if (Date.now() - son < 10 * 60 * 1000) return false
    sessionStorage.setItem(YENILEME_ANAHTARI, String(Date.now()))
  } catch { /* yoksay */ }
  window.location.reload()
  return true
}

export default class HataSiniri extends React.Component {
  constructor(props) {
    super(props)
    this.state = { hata: null }
  }
  static getDerivedStateFromError(hata) {
    return { hata }
  }
  componentDidCatch(hata, bilgi) {
    console.error('HataSiniri:', hata, bilgi)
    // Parca yuklenemediyse sessizce sayfayi yenile (ekran gostermeden once)
    if (this.props.otomatikYenile !== false && parcaHatasindaYenile(hata)) {
      try { this.setState({ hata: null }) } catch { /* yoksay */ }
    }
  }
  render() {
    if (this.state.hata) {
      return (
        <div style={{ padding: 24, color: '#fff', background: '#0b2a4a', minHeight: '100vh' }}>
          <h2 style={{ color: '#f87171' }}>Sayfa yuklenirken hata olustu</h2>
          <pre style={{ background: '#1e293b', padding: 12, borderRadius: 8, overflow: 'auto', fontSize: 12, whiteSpace: 'pre-wrap' }}>
            {String(this.state.hata?.message || this.state.hata)}
            {'\n\n'}
            {this.state.hata?.stack || ''}
          </pre>
          <button
            onClick={() => { this.setState({ hata: null }); window.location.reload() }}
            style={{ marginTop: 12, padding: '8px 16px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer' }}
          >
            Yeniden yükle
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
