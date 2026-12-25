import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, RefreshCw, CloudOff } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'

// Google Drive bağlantısı koptuğunda ana ekranda uyarı gösterir.
// Durum /api/drive-auth?action=status ucundan okunur; belge yüklemeleri
// Supabase Storage'a düşse bile kullanıcı Drive'ın kopuk olduğunu görsün.
const KONTROL_ARALIGI_MS = 5 * 60 * 1000

export default function GoogleDriveUyari() {
  const { profile } = useAuth()
  const [durum, setDurum] = useState(null) // null: kontrol ediliyor | { bagli, kaynak, hata }
  const [kontrolEdiliyor, setKontrolEdiliyor] = useState(false)

  const yetkiliMi = ['super_admin', 'admin', 'personel'].includes(String(profile?.role || ''))

  const kontrolEt = useCallback(async ({ sessiz = false } = {}) => {
    if (!yetkiliMi) return
    if (!sessiz) setKontrolEdiliyor(true)
    try {
      const { data } = await supabase.auth.getSession()
      const token = data?.session?.access_token
      if (!token) { setDurum({ bagli: false, kaynak: 'yok', hata: 'Oturum bulunamadı' }); return }
      const yanit = await fetch('/api/drive-auth?action=status', {
        headers: { Authorization: `Bearer ${token}` }
      })
      const json = await yanit.json().catch(() => ({}))
      if (json?.ok) setDurum({ bagli: json.bagli === true, kaynak: json.kaynak || '', hata: json.hata || '' })
      else setDurum({ bagli: false, kaynak: 'yok', hata: json?.error || 'Drive durumu okunamadı' })
    } catch (e) {
      setDurum({ bagli: false, kaynak: 'yok', hata: e?.message || 'Drive durumu okunamadı' })
    } finally {
      if (!sessiz) setKontrolEdiliyor(false)
    }
  }, [yetkiliMi])

  useEffect(() => {
    if (!yetkiliMi) return
    kontrolEt()
    const zamanlayici = setInterval(() => kontrolEt({ sessiz: true }), KONTROL_ARALIGI_MS)
    const odakla = () => kontrolEt({ sessiz: true })
    window.addEventListener('focus', odakla)
    return () => {
      clearInterval(zamanlayici)
      window.removeEventListener('focus', odakla)
    }
  }, [yetkiliMi, kontrolEt])

  if (!yetkiliMi || !durum || durum.bagli) return null

  return (
    <div role="alert" className="mb-6 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <CloudOff className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="font-semibold text-amber-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-300" />
              Google Drive bağlantısı koptu
            </p>
            <p className="mt-1 text-xs text-amber-100/90 leading-relaxed">
              Google Drive erişimi geçersiz veya süresi dolmuş{durum.hata ? ` (${durum.hata})` : ''}. Yeni belgeler geçici olarak
              Supabase Storage'a kaydediliyor; Drive'daki eski belgeler açılamayabilir. Bağlantıyı
              <Link to="/admin/ayarlar" className="mx-1 underline font-semibold text-amber-200 hover:text-white">Ayarlar → Google Drive</Link>
              bölümünden yeniden kurun.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => kontrolEt()}
            disabled={kontrolEdiliyor}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/25 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${kontrolEdiliyor ? 'animate-spin' : ''}`} />
            {kontrolEdiliyor ? 'Kontrol ediliyor…' : 'Tekrar kontrol et'}
          </button>
          <Link
            to="/admin/ayarlar"
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-blue-950 hover:bg-amber-400"
          >
            Yeniden bağla
          </Link>
        </div>
      </div>
    </div>
  )
}
