import { Receipt, RefreshCw, Loader2, ArrowRightLeft } from 'lucide-react'
import { okcHasilatOzeti } from '../utils/okcHasilat'
import { fisDetaylariniDogrula } from '../utils/fisDetay'

// ÖKC Hasılat Sorgulama dökümü + girilen günlük Z raporlarıyla KDV oranı bazında
// karşılaştırma. Fark = Z Raporu − ÖKC Sorgu; + : Z raporu ÖKC'den fazla,
// − : Z raporu ÖKC'den az.

const para = (v) => (v == null ? '—' : Number(v || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
const yuvarla = (v) => Math.round((Number(v) || 0) * 100) / 100

const isaretli = (v) => {
  const n = yuvarla(v)
  if (n === 0) return '0,00'
  return `${n > 0 ? '+' : '−'}${Math.abs(n).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
const farkSinifi = (v) => {
  const n = yuvarla(v)
  if (n === 0) return 'text-emerald-400'
  return n > 0 ? 'text-amber-300' : 'text-rose-300'
}

// Kalem listesini orana göre toplar: [{ oran, satis, matrah, kdv }]
export function oranlariTopla(kalemler = []) {
  const harita = new Map()
  for (const k of kalemler) {
    const oran = Number(k?.oran)
    if (!Number.isFinite(oran) || oran < 0) continue
    const satis = Number(k.satis) || 0
    const matrah = Number(k.matrah) || 0
    const kdv = Number(k.kdv) || 0
    if (!satis && !matrah && !kdv) continue
    const mevcut = harita.get(oran) || { oran, satis: 0, matrah: 0, kdv: 0 }
    mevcut.satis += satis
    mevcut.matrah += matrah
    mevcut.kdv += kdv
    harita.set(oran, mevcut)
  }
  return [...harita.values()]
    .map(k => ({ oran: k.oran, satis: yuvarla(k.satis), matrah: yuvarla(k.matrah), kdv: yuvarla(k.kdv) }))
    .sort((a, b) => a.oran - b.oran)
}

// Kayıtlı Z raporu fişlerini oran bazlı kalemlere çevirir.
export function zRaporuKalemleri(zRaporlari = []) {
  const kalemler = []
  for (const f of zRaporlari) {
    let detaylar = fisDetaylariniDogrula(f?.kdvDetaylari, f?.matrah, f?.kdv, f?.toplam)
    if (!detaylar.length) {
      const oranTahmin = f?.kdv && f?.matrah ? Math.round((Number(f.kdv) / Number(f.matrah)) * 100) : null
      if (oranTahmin != null && [0, 1, 5, 8, 10, 18, 20].includes(oranTahmin)) {
        detaylar = [{ oran: oranTahmin, matrah: Number(f.matrah) || 0, kdv: Number(f.kdv) || 0 }]
      }
    }
    for (const d of detaylar) {
      kalemler.push({ oran: d.oran, matrah: d.matrah, kdv: d.kdv, satis: yuvarla(d.matrah + d.kdv) })
    }
  }
  return oranlariTopla(kalemler)
}

export default function OkcHasilatKarsilastirma({
  okcKayitlar = [],
  okcYukleniyor = false,
  okcHata = '',
  okcMesaj = '',
  okcSorguTarihi = '',
  zKalemler = [],
  zEtiket = '',
  onSorgula = null,
}) {
  const kayitlar = Array.isArray(okcKayitlar) ? okcKayitlar : []
  const ozet = okcHasilatOzeti(kayitlar)
  const okcKalemler = (ozet.satirlar || []).map(s => ({ oran: s.oran, matrah: s.matrah, kdv: s.kdv, satis: yuvarla(s.matrah + s.kdv) }))
  const zHarita = new Map((zKalemler || []).map(k => [Number(k.oran), k]))
  const okcHarita = new Map(okcKalemler.map(k => [Number(k.oran), k]))
  const oranlar = [...new Set([...zHarita.keys(), ...okcHarita.keys()])].filter(Number.isFinite).sort((a, b) => a - b)
  const okcVar = kayitlar.length > 0
  const zVar = (zKalemler || []).length > 0

  const zToplamSatis = (zKalemler || []).reduce((s, k) => s + (Number(k.satis) || 0), 0)
  const zToplamKdv = (zKalemler || []).reduce((s, k) => s + (Number(k.kdv) || 0), 0)
  const okcSatis = ozet.bildirilen.satis != null ? ozet.bildirilen.satis : okcKalemler.reduce((s, k) => s + k.satis, 0)
  const okcKdv = ozet.bildirilen.kdv != null ? ozet.bildirilen.kdv : okcKalemler.reduce((s, k) => s + k.kdv, 0)
  const okcMatrah = ozet.bildirilen.matrah != null ? ozet.bildirilen.matrah : okcKalemler.reduce((s, k) => s + k.matrah, 0)

  return (
    <div className="bg-blue-950/40 border border-blue-700/50 rounded-2xl p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Receipt className="w-4 h-4 text-amber-400" />
        <h3 className="text-sm font-semibold text-white">ÖKC Fiş Hasılat Sorgulama Dökümü</h3>
        {okcSorguTarihi && <span className="text-[11px] text-gray-400">Sorgu tarihi: {String(okcSorguTarihi).split('-').reverse().join('.')}</span>}
        {onSorgula && (
          <button type="button" onClick={onSorgula} disabled={okcYukleniyor}
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-600/80 text-white hover:bg-amber-500 disabled:opacity-50 transition">
            {okcYukleniyor ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            {okcYukleniyor ? 'Sorgulanıyor…' : 'Durum Sorgula'}
          </button>
        )}
      </div>

      {okcMesaj && <div className="text-xs text-cyan-200">{okcMesaj}</div>}
      {okcHata && <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 text-sm text-red-300">{okcHata}</div>}

      {!okcVar && !okcYukleniyor && (
        <p className="text-xs text-gray-400">
          Bu müşteri ve dönem için kayıtlı ÖKC hasılat sorgusu yok. <b className="text-gray-300">ÖKC Fiş Hasılat Sorgula</b> düğmesiyle
          GİB ÖKC Aylık Satış Rapor Bildirimlerini sorgulayabilirsiniz.
        </p>
      )}

      {okcVar && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            {[
              ['Toplam Satış (KDV dahil)', ozet.bildirilen.satis ?? (okcSatis || null)],
              ['Bildirilen Toplam KDV', ozet.bildirilen.kdv ?? (okcKdv || null)],
              ['Matrah', ozet.bildirilen.matrah ?? (okcMatrah || null)],
              ['Toplam Nakit', ozet.odemeler?.nakit?.tutar ?? null],
              ['Toplam Kart', ozet.odemeler?.kart?.tutar ?? null],
            ].map(([etiket, deger]) => (
              <div key={etiket} className="rounded-lg border border-blue-800/40 bg-blue-950/50 px-3 py-2">
                <div className="text-[11px] text-gray-400">{etiket}</div>
                <div className="text-sm font-semibold text-white tabular-nums">{deger == null ? 'Bilgi alınamadı' : `${para(deger)} ₺`}</div>
              </div>
            ))}
          </div>

          {okcKalemler.length > 0 ? (
            <div className="overflow-x-auto rounded-lg border border-blue-800/40">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-[#13224a] text-gray-300">
                    <th className="px-3 py-2 text-left font-semibold">KDV Oranı</th>
                    <th className="px-3 py-2 text-right font-semibold">ÖKC Satış (KDV dahil)</th>
                    <th className="px-3 py-2 text-right font-semibold">Matrah</th>
                    <th className="px-3 py-2 text-right font-semibold">KDV</th>
                  </tr>
                </thead>
                <tbody>
                  {okcKalemler.map(k => (
                    <tr key={k.oran} className="border-t border-blue-900/40">
                      <td className="px-3 py-1.5 text-cyan-300 font-medium">%{k.oran}</td>
                      <td className="px-3 py-1.5 text-right text-white tabular-nums">{para(k.satis)}</td>
                      <td className="px-3 py-1.5 text-right text-gray-300 tabular-nums">{para(k.matrah)}</td>
                      <td className="px-3 py-1.5 text-right text-gray-300 tabular-nums">{para(k.kdv)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-yellow-300">KDV oranlarına göre ÖKC hasılat bilgisi alınamadı.</p>
          )}
          {ozet.oranliKayit > 0 && ozet.oranliKayit < kayitlar.length && (
            <p className="text-xs text-yellow-300">KDV dökümü kısmi: {ozet.oranliKayit}/{kayitlar.length} bildirim hesaplamaya dâhil edildi.</p>
          )}
        </>
      )}

      {/* Z Raporu ↔ ÖKC Karşılaştırması */}
      {(zVar || okcVar) && (
        <div className="pt-3 border-t border-blue-800/40">
          <h4 className="text-sm font-semibold text-white flex items-center gap-2 mb-2">
            <ArrowRightLeft className="w-4 h-4 text-teal-400" />
            Günlük Z Raporları ↔ ÖKC Hasılat Karşılaştırması
            <span className="text-xs font-normal text-gray-400">{zEtiket}</span>
          </h4>
          {zVar ? (
            <div className="overflow-x-auto rounded-lg border border-blue-800/40">
              <table className="w-full text-xs">
                <thead>
                  <tr className="bg-[#13224a] text-gray-300">
                    <th className="px-3 py-2 text-left font-semibold">KDV Oranı</th>
                    <th className="px-3 py-2 text-right font-semibold">Z Raporu Satış</th>
                    <th className="px-3 py-2 text-right font-semibold">ÖKC Satış</th>
                    <th className="px-3 py-2 text-right font-semibold">Fark (Z − ÖKC)</th>
                    <th className="px-3 py-2 text-right font-semibold">Z Raporu KDV</th>
                    <th className="px-3 py-2 text-right font-semibold">ÖKC KDV</th>
                    <th className="px-3 py-2 text-right font-semibold">KDV Farkı</th>
                  </tr>
                </thead>
                <tbody>
                  {oranlar.map(oran => {
                    const z = zHarita.get(oran) || { satis: 0, kdv: 0 }
                    const o = okcHarita.get(oran) || { satis: 0, kdv: 0 }
                    const fark = okcVar ? z.satis - o.satis : null
                    const kdvFark = okcVar ? z.kdv - o.kdv : null
                    return (
                      <tr key={oran} className="border-t border-blue-900/40">
                        <td className="px-3 py-1.5 text-cyan-300 font-medium">%{oran}</td>
                        <td className="px-3 py-1.5 text-right text-white tabular-nums">{para(z.satis)}</td>
                        <td className="px-3 py-1.5 text-right text-gray-300 tabular-nums">{okcVar ? para(o.satis) : '—'}</td>
                        <td className={`px-3 py-1.5 text-right tabular-nums font-semibold ${fark == null ? 'text-gray-500' : farkSinifi(fark)}`}>
                          {fark == null ? '—' : isaretli(fark)}
                        </td>
                        <td className="px-3 py-1.5 text-right text-gray-300 tabular-nums">{para(z.kdv)}</td>
                        <td className="px-3 py-1.5 text-right text-gray-300 tabular-nums">{okcVar ? para(o.kdv) : '—'}</td>
                        <td className={`px-3 py-1.5 text-right tabular-nums font-semibold ${kdvFark == null ? 'text-gray-500' : farkSinifi(kdvFark)}`}>
                          {kdvFark == null ? '—' : isaretli(kdvFark)}
                        </td>
                      </tr>
                    )
                  })}
                  <tr className="border-t-2 border-blue-700/60 bg-blue-900/40 font-semibold text-gray-200">
                    <td className="px-3 py-1.5">TOPLAM</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{para(zToplamSatis)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{okcVar ? para(okcSatis) : '—'}</td>
                    <td className={`px-3 py-1.5 text-right tabular-nums ${okcVar ? farkSinifi(zToplamSatis - okcSatis) : 'text-gray-500'}`}>
                      {okcVar ? isaretli(zToplamSatis - okcSatis) : '—'}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{para(zToplamKdv)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{okcVar ? para(okcKdv) : '—'}</td>
                    <td className={`px-3 py-1.5 text-right tabular-nums ${okcVar ? farkSinifi(zToplamKdv - okcKdv) : 'text-gray-500'}`}>
                      {okcVar ? isaretli(zToplamKdv - okcKdv) : '—'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-gray-400">Karşılaştırma için seçili müşteri ve dönemde girilmiş günlük Z raporu bulunamadı.</p>
          )}
          <p className="text-[11px] text-gray-500 mt-2">
            Fark = Z Raporu − ÖKC Sorgu. <span className="text-amber-300 font-semibold">+</span> Z raporu ÖKC'den fazla,
            <span className="text-rose-300 font-semibold"> −</span> Z raporu ÖKC'den az demektir. Tutarlar KDV dahildir.
          </p>
        </div>
      )}
    </div>
  )
}
