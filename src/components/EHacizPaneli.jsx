import { useEffect, useState } from 'react'
import { Loader2, RefreshCw } from 'lucide-react'
import { supabase } from '../lib/supabase'
import EHacizKarti from './EHacizKarti'

// GİB e-Haciz sonuçlarını okur; "Sorgula" ile VPS üzerinde yeni sorgu başlatır
// (Cloudflare /api/ehaciz-sorgula → VPS ehaciz-sorgula işi → sonuç burada).
export default function EHacizPaneli({ clientId }) {
  const [veri, setVeri] = useState({ sonuclar: {}, yukleniyor: true, hata: false })
  const [sorguluyor, setSorguluyor] = useState(false)
  const [ilerleme, setIlerleme] = useState('')
  const [mesaj, setMesaj] = useState('')
  const [hata, setHata] = useState('')

  const yukle = async () => {
    const id = Number(clientId)
    if (!Number.isSafeInteger(id) || id <= 0) {
      setVeri({ sonuclar: {}, yukleniyor: false, hata: true })
      return
    }
    try {
      const { data, error } = await supabase.from('ehaciz_sonuclari')
        .select('tur,kayitlar,son_basarili_sorgu,son_hata').eq('client_id', id)
      if (error || !Array.isArray(data)) throw new Error('Haciz sonuçları alınamadı.')
      const sonuclar = Object.fromEntries(data.filter(r => r.tur === 'arac' || r.tur === 'banka').map(r => [r.tur, r]))
      setVeri({ sonuclar, yukleniyor: false, hata: false })
    } catch {
      setVeri({ sonuclar: {}, yukleniyor: false, hata: true })
    }
  }

  useEffect(() => {
    let aktif = true
    setVeri({ sonuclar: {}, yukleniyor: true, hata: false })
    setMesaj(''); setHata(''); setIlerleme('')
    if (aktif) void yukle()
    return () => { aktif = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId])

  const token = async () => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) throw new Error('Oturum doğrulanamadı.')
    return session.access_token
  }

  const sorgula = async () => {
    const id = Number(clientId)
    setSorguluyor(true); setHata(''); setMesaj(''); setIlerleme('Sorgu başlatılıyor…')
    try {
      const yetki = await token()
      const baslat = await fetch('/api/ehaciz-sorgula', {
        method: 'POST',
        headers: { Authorization: `Bearer ${yetki}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: id }),
      })
      const baslatVeri = await baslat.json().catch(() => ({}))
      if (!baslat.ok || !baslatVeri.isId) throw new Error(baslatVeri.error || 'Sorgu başlatılamadı.')

      const isId = baslatVeri.isId
      const baslangic = Date.now()
      while (Date.now() - baslangic < 8 * 60 * 1000) {
        await new Promise(r => setTimeout(r, 3000))
        const r = await fetch(`/api/ehaciz-sorgula?id=${encodeURIComponent(isId)}&clientId=${id}`, {
          headers: { Authorization: `Bearer ${yetki}` },
        })
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Sorgu durumu alınamadı.')
        if (j.durum === 'calisiyor') {
          setIlerleme(j.adim ? `${j.adim}${j.yuzde != null ? ` (%${j.yuzde})` : ''}…` : 'Sorgu sürüyor…')
          continue
        }
        if (j.durum === 'bitti') {
          await yukle()
          setMesaj('Sorgu tamamlandı.')
          if (Array.isArray(j.hatalar) && j.hatalar.length) setHata(j.hatalar.join(' '))
          break
        }
        throw new Error(j.error || 'Sorgu tamamlanamadı.')
      }
    } catch (e) {
      setHata(e.message || 'Sorgu tamamlanamadı.')
    } finally {
      setSorguluyor(false); setIlerleme('')
    }
  }

  const varMi = Object.keys(veri.sonuclar).length > 0

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-blue-300">
          {veri.sonuclar?.arac?.son_basarili_sorgu
            ? `Son sorgu: ${new Date(veri.sonuclar.arac.son_basarili_sorgu).toLocaleString('tr-TR')}`
            : 'Henüz sorgu yapılmadı.'}
        </span>
        <button
          type="button"
          onClick={sorgula}
          disabled={sorguluyor}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
        >
          {sorguluyor ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          {sorguluyor ? 'Sorgulanıyor…' : 'Şimdi Sorgula'}
        </button>
      </div>

      {ilerleme && <p className="mb-2 text-xs text-blue-300" role="status">{ilerleme}</p>}
      {mesaj && <p className="mb-2 text-xs text-emerald-300" role="status">{mesaj}</p>}
      {hata && <p className="mb-2 text-xs text-rose-300" role="alert">{hata}</p>}

      <EHacizKarti sonuclar={veri.sonuclar} />
      {veri.yukleniyor && <p className="mt-2 px-1 text-xs text-blue-300" role="status">Haciz sonuçları yükleniyor.</p>}
      {veri.hata && <p className="mt-2 px-1 text-xs text-amber-300" role="status">Haciz sonuçlarına ulaşılamadı; durum doğrulanamadı.</p>}
      {!veri.yukleniyor && !veri.hata && !varMi && !sorguluyor && (
        <p className="mt-2 px-1 text-xs text-amber-200" role="status">
          Bu müşteri için kayıtlı haciz sonucu yok. “Şimdi Sorgula” ile GİB’den sorgulayabilirsiniz.
        </p>
      )}
    </div>
  )
}
