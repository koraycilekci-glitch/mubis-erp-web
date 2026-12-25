import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Car, Landmark, Loader2, RefreshCw, Search } from 'lucide-react'
import { supabase } from '../lib/supabase'

// e-Haciz: haciz uygulanan mükellefleri toplu listeler.
// Kaynak: ehaciz_sonuclari (arac/banka). Yalnızca AKTİF hacizler sayılır:
// kaldırma tarihi dolu ya da durumSinifi 'kaldirildi' olan detay aktif değildir.
// "bilinmiyor" kayıtlar listeye alınmaz (yanlış "haciz var" gösterilmez).

const musteriAdi = m => m?.company || m?.name || m?.shortName || `Müşteri #${m?.id}`
const kimlikNo = m => m?.vkn || m?.taxNo || m?.tc || ''

function detayKaldirildi(detay) {
  if (!detay || typeof detay !== 'object') return true
  if (detay.durumSinifi === 'kaldirildi') return true
  const tarih = String(detay.kaldirmaTarihi || '').trim()
  return Boolean(tarih) && !/^(?:-|yok|yoktur|bulunmuyor)$/i.test(tarih)
}

// Bildiri bazında aktif detaylar (plaka / banka bilgisiyle)
function aktifBildiriler(kayitlar) {
  const liste = []
  for (const kayit of Array.isArray(kayitlar) ? kayitlar : []) {
    if (!kayit || typeof kayit !== 'object') continue
    const detaylar = (Array.isArray(kayit.detaylar) ? kayit.detaylar : [])
      .filter(d => d && typeof d === 'object' && !detayKaldirildi(d) && d.durumSinifi === 'aktif')
    if (!detaylar.length) continue
    const plakalar = [...new Set(detaylar.map(d => String(d.plaka || '').trim()).filter(Boolean))]
    const bankalar = [...new Set(detaylar.map(d => String(d.bankaAdi || '').trim()).filter(Boolean))]
    liste.push({
      bildiriNo: String(kayit.bildiriNo || ''),
      vergiDairesi: String(kayit.vergiDairesi || ''),
      tutar: String(kayit.tutar || ''),
      detaySayisi: detaylar.length,
      plakalar,
      bankalar
    })
  }
  return liste
}

export default function EHacizMukellefListesi({ clients = [], onMusteriSec }) {
  const [acik, setAcik] = useState(false)
  const [durum, setDurum] = useState('kapali') // kapali | yukleniyor | hazir | hata
  const [satirlar, setSatirlar] = useState([])
  const [sekme, setSekme] = useState('hepsi') // hepsi | arac | banka
  const [arama, setArama] = useState('')

  const yukle = useCallback(async () => {
    setDurum('yukleniyor')
    try {
      const { data, error } = await supabase.from('ehaciz_sonuclari')
        .select('client_id,tur,kayitlar,son_basarili_sorgu,son_hata')
      if (error || !Array.isArray(data)) throw new Error('Haciz sonuçları alınamadı.')
      const harita = new Map()
      for (const row of data) {
        if (!row || (row.tur !== 'arac' && row.tur !== 'banka')) continue
        const aktifler = aktifBildiriler(row.kayitlar)
        if (!aktifler.length) continue
        const kayit = harita.get(row.client_id) || { clientId: row.client_id, arac: [], banka: [], son: null }
        kayit[row.tur] = aktifler
        const zaman = Date.parse(row.son_basarili_sorgu || '')
        if (Number.isFinite(zaman) && (!kayit.son || zaman > kayit.son)) kayit.son = zaman
        harita.set(row.client_id, kayit)
      }
      setSatirlar([...harita.values()])
      setDurum('hazir')
    } catch (e) {
      console.error('[ehaciz-liste] haciz kayıtları okunamadı:', e?.message || e)
      setSatirlar([])
      setDurum('hata')
    }
  }, [])

  // Liste yalnızca kullanıcı düğmeye bastığında yüklenir. Yükleme durumu
  // `acik` ile birlikte yönetilir; durum makinesine bağlı kalmadığı için
  // "yükleniyor" ekranında takılı kalmaz.
  useEffect(() => {
    if (!acik) return
    void yukle()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acik])

  const musteriHaritasi = useMemo(() => {
    const h = new Map()
    for (const m of clients || []) if (m?.id != null) h.set(m.id, m)
    return h
  }, [clients])

  const liste = useMemo(() => {
    const metin = arama.toLocaleLowerCase('tr').trim()
    return satirlar
      .map(s => {
        const musteri = musteriHaritasi.get(s.clientId) || null
        return {
          ...s,
          musteri,
          ad: musteriAdi(musteri || { id: s.clientId }),
          kimlik: kimlikNo(musteri || {}),
          toplamKayit: (s.arac?.length || 0) + (s.banka?.length || 0)
        }
      })
      .filter(s => sekme === 'hepsi' || (sekme === 'arac' ? s.arac.length : s.banka.length))
      .filter(s => !metin || `${s.ad} ${s.kimlik}`.toLocaleLowerCase('tr').includes(metin))
      .sort((a, b) => (b.toplamKayit - a.toplamKayit) || a.ad.localeCompare(b.ad, 'tr'))
  }, [satirlar, musteriHaritasi, sekme, arama])

  if (!acik) {
    return (
      <button
        type="button"
        onClick={() => setAcik(true)}
        className="inline-flex items-center gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3.5 py-2 text-sm font-medium text-amber-200 hover:bg-amber-500/20"
      >
        <AlertTriangle className="h-4 w-4" />
        Haciz uygulanan mükellefleri göster
      </button>
    )
  }

  const aracAdet = liste.filter(s => s.arac.length).length
  const bankaAdet = liste.filter(s => s.banka.length).length

  return (
    <section className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-amber-200">
            <AlertTriangle className="h-4 w-4" />
            Haciz uygulanan mükellefler
          </h3>
          <p className="mt-0.5 text-[11px] text-gray-400">
            Yalnızca devam eden (kaldırma tarihi olmayan) aktif hacizler listelenir. Bir mükellefe tıklayınca detayları açılır.
          </p>
        </div>
        <button
          type="button"
          onClick={yukle}
          disabled={durum === 'yukleniyor'}
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
        >
          {durum === 'yukleniyor' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Yenile
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {[
          { v: 'hepsi', ad: `Tümü (${liste.length})` },
          { v: 'arac', ad: `Araç (${aracAdet})`, ikon: Car },
          { v: 'banka', ad: `Banka (${bankaAdet})`, ikon: Landmark }
        ].map(t => (
          <button
            key={t.v}
            type="button"
            onClick={() => setSekme(t.v)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${sekme === t.v
              ? 'bg-amber-500/25 text-amber-100'
              : 'border border-blue-800/60 bg-blue-950/40 text-gray-300 hover:text-white'}`}
          >
            {t.ikon && <t.ikon className="h-3.5 w-3.5" />}
            {t.ad}
          </button>
        ))}
        <div className="relative ml-auto">
          <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-blue-400" />
          <input
            value={arama}
            onChange={e => setArama(e.target.value)}
            placeholder="Müşteri ara"
            className="w-48 rounded-lg border border-blue-700/40 bg-blue-950/60 py-1.5 pl-7 pr-2 text-xs text-white placeholder:text-blue-400/70"
          />
        </div>
      </div>

      {(durum === 'yukleniyor' || durum === 'kapali') && (
        <p className="mt-3 flex items-center gap-2 text-xs text-blue-300"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Haciz kayıtları yükleniyor…</p>
      )}
      {durum === 'hata' && (
        <p className="mt-3 flex items-center gap-2 text-xs text-rose-300">
          Haciz kayıtlarına ulaşılamadı.
          <button type="button" onClick={yukle} className="underline hover:text-rose-200">Tekrar dene</button>
        </p>
      )}
      {durum === 'hazir' && !liste.length && (
        <p className="mt-3 text-xs text-gray-400">Seçilen kapsamda aktif haciz kaydı bulunan mükellef yok.</p>
      )}

      {durum === 'hazir' && liste.length > 0 && (
        <div className="mt-3 max-h-[45vh] overflow-y-auto rounded-xl border border-blue-800/50">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-blue-950/95 text-[10px] uppercase tracking-wide text-blue-300">
              <tr>
                <th className="px-3 py-2">Mükellef</th>
                <th className="px-3 py-2 text-center">Araç haczi</th>
                <th className="px-3 py-2 text-center">Banka haczi</th>
                <th className="px-3 py-2">Son sorgu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-800/40 text-blue-100">
              {liste.map(s => (
                <tr
                  key={s.clientId}
                  className="cursor-pointer hover:bg-blue-800/30"
                  onClick={() => onMusteriSec?.(s.clientId)}
                >
                  <td className="px-3 py-2">
                    <span className="block font-medium text-white">{s.ad}</span>
                    {s.kimlik && <span className="block font-mono text-[10px] text-blue-300">{s.kimlik}</span>}
                  </td>
                  <td className="px-3 py-2 text-center">
                    {s.arac.length ? (
                      <span className="inline-flex flex-col items-center">
                        <span className="rounded bg-red-500/20 px-1.5 py-0.5 font-semibold text-red-200">{s.arac.length} bildiri</span>
                        {s.arac.some(a => a.plakalar.length) && (
                          <span className="mt-0.5 text-[10px] text-gray-400">
                            {[...new Set(s.arac.flatMap(a => a.plakalar))].slice(0, 4).join(', ')}
                          </span>
                        )}
                      </span>
                    ) : <span className="text-gray-500">—</span>}
                  </td>
                  <td className="px-3 py-2 text-center">
                    {s.banka.length ? (
                      <span className="inline-flex flex-col items-center">
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-semibold text-amber-200">{s.banka.length} bildiri</span>
                        {s.banka.some(b => b.bankalar.length) && (
                          <span className="mt-0.5 text-[10px] text-gray-400">
                            {[...new Set(s.banka.flatMap(b => b.bankalar))].slice(0, 3).join(', ')}
                          </span>
                        )}
                      </span>
                    ) : <span className="text-gray-500">—</span>}
                  </td>
                  <td className="px-3 py-2 text-[10px] text-gray-400">
                    {s.son ? new Date(s.son).toLocaleString('tr-TR') : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
