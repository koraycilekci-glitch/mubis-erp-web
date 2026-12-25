import { useEffect, useState } from 'react'

/**
 * Ana ekran — tarih/saat/hava kartının altında gösterilen DÖVİZ + ALTIN bandı.
 *
 *  • Döviz  : TCMB (Merkez Bankası) günlük kurları  → /api/kurlar
 *  • Altın  : Harem Altın canlı fiyatları → /api/kurlar → Harem socket
 *             (erişilemezse canlı piyasa HTTP kaydı)
 *
 * Ayarlar > Ana Ekran Asistanı > "Döviz & Altın Kurları" anahtarı ile açılır/kapanır
 * (varsayılan AÇIK; localStorage: admin_kurlar_v1 = '0' ise kapanır).
 */

// Altın gösterim sırası ve kısa adlar (API koduna göre)
const ALTIN_SIRA = [
  { kod: 'gram', ad: 'Gram', ikon: '🪙' },
  { kod: 'ceyrek', ad: 'Çeyrek', ikon: '🥉' },
  { kod: 'yarim', ad: 'Yarım', ikon: '🥈' },
  { kod: 'cumhuriyet', ad: 'Cumhuriyet', ikon: '🥇' },
  { kod: 'ons', ad: 'Ons (USD)', ikon: '⚖️' },
]

export default function KurAltinBandi() {
  const [veri, setVeri] = useState(null)
  const [hata, setHata] = useState(false)

  const yenile = async () => {
    try {
      const r = await fetch('/api/kurlar', { cache: 'no-store' })
      if (!r.ok) throw new Error('HTTP ' + r.status)
      const j = await r.json()
      if (j?.ok) { setVeri(j); setHata(false) }
      else setHata(true)
    } catch {
      setHata(true)
    }
  }

  useEffect(() => {
    yenile()
    // TCMB 10 dk, Harem canlı — 60 saniyede bir yoklamak yeterli.
    const iv = setInterval(yenile, 60 * 1000)
    return () => clearInterval(iv)
  }, [])

  const degisimRenk = (d) => d == null ? 'text-gray-500' : d > 0 ? 'text-emerald-400' : d < 0 ? 'text-red-400' : 'text-gray-400'
  const degisimYazi = (d) => d == null ? '' : `${d > 0 ? '▲' : d < 0 ? '▼' : '•'} ${Math.abs(d).toFixed(2)}%`
  const fiyatYazi = (v) => v == null ? '—' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })

  const dovizler = veri?.doviz || []
  // API sırası ne olursa olsun sabit sırayla ve yalnızca istenen altın türleri
  const altinlar = ALTIN_SIRA.map((s) => {
    const kayit = (veri?.altin || []).find((a) => a.kod === s.kod)
    return kayit ? { ...kayit, ad: s.ad, ikon: s.ikon } : null
  }).filter(Boolean)

  const altinKaynak = veri?.altinKaynak === 'Harem Altın' ? 'Harem Altın' : 'hesaplanan'
  const altinSaat = veri?.altinGuncelleme
    ? new Date(veri.altinGuncelleme).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
    : null

  return (
    <div className="w-[560px] max-w-[90vw] rounded-xl border border-blue-700/50 bg-blue-950/90 px-3 py-2 shadow-lg backdrop-blur-sm">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold tracking-wide text-yellow-300">💱 Döviz &amp; Altın</span>
        <span className="truncate text-[9px] text-gray-400">
          {hata
            ? 'Kur verisi alınamadı'
            : veri
              ? `TCMB ${veri.tcmbTarih || '—'} · Altın ${altinKaynak}${altinSaat ? ` ${altinSaat}` : ''}`
              : 'Yükleniyor…'}
        </span>
      </div>

      {/* ---- Döviz (TCMB) ---- */}
      {dovizler.length > 0 && (
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {dovizler.map((d) => (
            <div key={d.kod} className="flex items-baseline gap-1 whitespace-nowrap" title={`${d.ad} — Alış: ${fiyatYazi(d.alis)} / Satış: ${fiyatYazi(d.satis)}`}>
              <span className="text-[11px]">{d.ikon}</span>
              <span className="text-[10px] font-semibold text-blue-200">{d.kod}</span>
              <span className="text-[11px] font-bold tabular-nums text-white">{fiyatYazi(d.satis ?? d.alis)}</span>
              <span className={`text-[9px] tabular-nums ${degisimRenk(d.degisim)}`}>{degisimYazi(d.degisim)}</span>
            </div>
          ))}
        </div>
      )}

      {/* ---- Altın (Harem Altın) ---- */}
      {altinlar.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 border-t border-blue-800/60 pt-1.5">
          {altinlar.map((a) => (
            <div key={a.kod} className="flex items-baseline gap-1 whitespace-nowrap"
              title={`${a.ad} — Alış: ${fiyatYazi(a.alis)} / Satış: ${fiyatYazi(a.satis ?? a.fiyat)}${a.tarih ? ` · ${a.tarih}` : ''}`}>
              <span className="text-[11px]">{a.ikon}</span>
              <span className="text-[10px] font-semibold text-yellow-200/90">{a.ad}</span>
              <span className="text-[11px] font-bold tabular-nums text-white">{fiyatYazi(a.fiyat)}</span>
              <span className="text-[9px] text-gray-500">{a.para === 'USD' ? '$' : '₺'}</span>
              {a.degisim != null && (
                <span className={`text-[9px] tabular-nums ${degisimRenk(a.degisim)}`}>{degisimYazi(a.degisim)}</span>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="mt-1 text-[9px] leading-tight text-gray-500">
        {veri?.not || 'Döviz kurları TCMB, altın fiyatları Harem Altın kaynaklıdır; yatırım tavsiyesi değildir.'}
      </div>
    </div>
  )
}
