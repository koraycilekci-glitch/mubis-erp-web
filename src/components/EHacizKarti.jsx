import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, HelpCircle, X } from 'lucide-react'

const TUR_LABEL = { arac: 'Araçlara uygulanan hacizler', banka: 'Banka hesaplarına uygulanan hacizler' }
const SONUC_GECERLILIK_MS = 24 * 60 * 60 * 1000

function sonucEski(sonuc) {
  const zaman = Date.parse(sonuc?.son_basarili_sorgu)
  return !Number.isFinite(zaman) || zaman > Date.now() || Date.now() - zaman > SONUC_GECERLILIK_MS
}

// Kaldırma tarihi dolu ya da durumu "kaldırıldı" olan detay artık aktif
// haciz değildir; listede gösterilmez ve "haciz var" sayılmaz.
function detayKaldirildi(detay) {
  if (!detay || typeof detay !== 'object') return true
  if (detay.durumSinifi === 'kaldirildi') return true
  const tarih = String(detay.kaldirmaTarihi || '').trim()
  return Boolean(tarih) && !/^(?:-|yok|yoktur|bulunmuyor)$/i.test(tarih)
}

function aktifDetaylar(sonuc) {
  return (Array.isArray(sonuc?.kayitlar) ? sonuc.kayitlar : [])
    .flatMap(kayit => Array.isArray(kayit?.detaylar) ? kayit.detaylar : [])
    .filter(detay => detay && typeof detay === 'object' && !detayKaldirildi(detay))
}

function durumBelirle(sonuc) {
  if (!sonuc || !sonuc.son_basarili_sorgu || !Array.isArray(sonuc.kayitlar)) return 'bilinmiyor'
  const aktifler = aktifDetaylar(sonuc)
  if (aktifler.some(detay => detay.durumSinifi === 'aktif')) return 'aktif'
  if (sonuc.son_hata || sonucEski(sonuc) || sonuc.kayitlar.some(kayit => !Array.isArray(kayit?.detaylar) || !kayit.detaylar.length) || aktifler.some(detay => detay.durumSinifi !== 'kaldirildi')) return 'bilinmiyor'
  return 'yok'
}

function Ayrinti({ tur, sonuc, onKapat }) {
  const durum = durumBelirle(sonuc)
  useEffect(() => {
    const dinle = event => { if (event.key === 'Escape') onKapat() }
    window.addEventListener('keydown', dinle)
    return () => window.removeEventListener('keydown', dinle)
  }, [onKapat])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onKapat}>
      <section role="dialog" aria-modal="true" aria-label={TUR_LABEL[tur]} className="w-full max-w-3xl max-h-[85vh] overflow-y-auto rounded-2xl border border-blue-700/50 bg-blue-950 p-5 text-white shadow-2xl" onClick={event => event.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <h3 className="text-lg font-semibold">{TUR_LABEL[tur]}</h3>
          <button type="button" aria-label="Kapat" onClick={onKapat} className="rounded-lg p-1 text-gray-300 hover:bg-white/10"><X className="h-5 w-5" /></button>
        </div>
        {sonuc?.son_basarili_sorgu && !Number.isNaN(Date.parse(sonuc.son_basarili_sorgu)) && <p className="mt-2 text-xs text-gray-400">Son başarılı sorgu: {new Date(sonuc.son_basarili_sorgu).toLocaleString('tr-TR')}</p>}
        {sonuc?.son_basarili_sorgu && sonucEski(sonuc) && <p className="mt-2 text-xs text-amber-300">Son başarılı sorgu güncel değil; yeniden sorgulama gerekiyor.</p>}
        {sonuc?.son_hata && <p className="mt-2 text-xs text-amber-300">Son sorgu tamamlanamadı; önceki kayıtlar gösteriliyor.</p>}
        {durum === 'yok' && <p className="mt-5 flex items-center gap-2 text-emerald-300"><CheckCircle2 className="h-5 w-5" /> Son sorguda aktif GİB e-haczi bulunmadı. Kaldırma tarihi olan kayıtlar listelenmez.</p>}
        {durum === 'bilinmiyor' && <p className="mt-5 text-amber-300">Haciz durumu doğrulanamadı. Lütfen yeniden sorgulayın.</p>}
        {Array.isArray(sonuc?.kayitlar) && sonuc.kayitlar
          .filter(kayit => kayit && typeof kayit === 'object')
          .map(kayit => ({
            kayit,
            detaylar: (Array.isArray(kayit.detaylar) ? kayit.detaylar : []).filter(detay => detay && typeof detay === 'object' && !detayKaldirildi(detay))
          }))
          .filter(({ detaylar }) => detaylar.length)
          .map(({ kayit, detaylar }) => (
          <article key={kayit.bildiriNo} className="mt-4 rounded-xl border border-blue-800 bg-blue-900/40 p-4">
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div><dt className="text-gray-400">Vergi dairesi</dt><dd>{kayit.vergiDairesi || '—'}</dd></div>
              <div><dt className="text-gray-400">Haciz bildirisi no</dt><dd>{kayit.bildiriNo || '—'}</dd></div>
              <div><dt className="text-gray-400">Haciz bildirisi tutarı</dt><dd>{kayit.tutar || '—'} TL</dd></div>
              {kayit.durum && <div><dt className="text-gray-400">GİB durumu</dt><dd>{kayit.durum}</dd></div>}
            </dl>
            {detaylar.map((detay, index) => (
              <dl key={index} className="mt-3 grid gap-2 border-t border-blue-800 pt-3 text-sm sm:grid-cols-2">
                {Object.entries({ 'Banka': detay.bankaAdi, 'Şube': detay.subeAdi, 'Hesap no': detay.hesapNo, 'Plaka': detay.plaka, 'İşlem türü': detay.islemTuru, 'İşlem tarihi': detay.islemTarihi, 'Hacizli tutar': detay.hacizliTutar, 'Tebliğ tarihi': detay.tebligTarihi, 'Durum': detay.durum }).filter(([, deger]) => deger != null && deger !== '').map(([baslik, deger]) => <div key={baslik}><dt className="text-gray-400">{baslik}</dt><dd>{String(deger)}</dd></div>)}
              </dl>
            ))}
          </article>
        ))}
        <p className="mt-5 text-xs text-gray-400">Bu bilgiler GİB e-haciz sorgusuyla sınırlıdır ve bilgi amaçlıdır. Hukuki ihtilaflarda vergi dairesi kayıtları esas alınır.</p>
      </section>
    </div>
  )
}

export default function EHacizKarti({ sonuclar = {} }) {
  const [seciliTur, setSeciliTur] = useState(null)
  return (
    <div className="rounded-2xl border border-blue-700/30 bg-blue-900/30 p-5">
      <h2 className="mb-3 text-lg font-semibold text-white">Hacizler</h2>
      <div className="grid gap-2 sm:grid-cols-2">
        {Object.entries(TUR_LABEL).map(([tur, baslik]) => {
          const durum = durumBelirle(sonuclar[tur])
          return <button key={tur} type="button" onClick={() => setSeciliTur(tur)} className="flex items-center justify-between gap-3 rounded-xl border border-blue-700/40 bg-blue-950/40 px-4 py-3 text-left text-sm text-white hover:bg-blue-800/40">
            <span>{baslik}</span>
            {durum === 'aktif' ? <span title="Son sorguda aktif haciz kaydı var" aria-label="Son sorguda aktif haciz kaydı var"><AlertTriangle className="h-5 w-5 text-red-400 motion-safe:animate-pulse" /></span> : durum === 'yok' ? <span title="Son sorguda aktif haciz bulunmadı" aria-label="Son sorguda aktif haciz bulunmadı"><CheckCircle2 className="h-5 w-5 text-emerald-400" /></span> : <span title="Durum doğrulanmadı" aria-label="Durum doğrulanmadı"><HelpCircle className="h-5 w-5 text-amber-400" /></span>}
          </button>
        })}
      </div>
      {seciliTur && <Ayrinti tur={seciliTur} sonuc={sonuclar[seciliTur]} onKapat={() => setSeciliTur(null)} />}
    </div>
  )
}
