import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, ChevronRight } from 'lucide-react'
import { supabase } from '../lib/supabase'

// Admin ana ekran uyarısı: Ayarlar > Otomatik Sorgular > e-Haciz bölümünde
// onay bekleyen haciz bildirimleri varsa gösterilir. Tıklanınca ilgili
// bölüme (onayla / sil ekranına) gider.
export default function EHacizOnayUyari() {
  const navigate = useNavigate()
  const [bekleyen, setBekleyen] = useState([])

  useEffect(() => {
    let iptal = false
    const yukle = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession()
        if (!session?.access_token) return
        const r = await fetch('/api/ehaciz-cron', {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: 'no-store'
        })
        if (!r.ok) return
        const j = await r.json().catch(() => ({}))
        if (!iptal && j?.ok && Array.isArray(j.bekleyen)) setBekleyen(j.bekleyen)
      } catch { /* yoksay */ }
    }
    void yukle()
    const zaman = setInterval(yukle, 60 * 1000)
    const odak = () => { void yukle() }
    window.addEventListener('focus', odak)
    return () => {
      iptal = true
      clearInterval(zaman)
      window.removeEventListener('focus', odak)
    }
  }, [])

  if (!bekleyen.length) return null
  const adlar = [...new Set(bekleyen.map(k => k.musteri).filter(Boolean))]
  const ozet = adlar.slice(0, 3).join(', ') + (adlar.length > 3 ? ` ve ${adlar.length - 3} mükellef daha` : '')

  return (
    <button
      type="button"
      onClick={() => navigate('/admin/ayarlar?tab=otomatik&alt=ehaciz')}
      className="mb-6 flex w-full items-center gap-3 rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-left text-sm text-amber-100 transition hover:bg-amber-500/20"
      title="Onay bekleyen e-Haciz bildirimlerini onaylayın veya silin"
    >
      <AlertTriangle className="h-5 w-5 shrink-0 text-amber-300" />
      <span className="flex-1 min-w-0">
        <span className="block font-semibold text-amber-200">
          e-Haciz: {bekleyen.length} onay bekleyen bildirim var
        </span>
        <span className="block truncate text-xs text-amber-100/80">
          {ozet} — onaylamak veya silmek için tıklayın (Ayarlar › Otomatik Sorgular › e-Haciz)
        </span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-amber-300" />
    </button>
  )
}
