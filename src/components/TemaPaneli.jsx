import { useEffect, useMemo, useState } from 'react'
import { Palette, Sparkles, Snowflake, PartyPopper, Save, RefreshCw, CheckCircle, AlertCircle, CalendarHeart } from 'lucide-react'
import {
  TEMA_AYLARI, TEMA_EFEKTLERI, TEMA_TONLARI, VARSAYILAN_TEMALAR,
  temaListesiniCoz, temaPenceresinde, konfetiGunuMu
} from '../config/temalar'
import { temaAyariniGetir, temaAyarlariniKaydet, temaDepoListesi, varsayilanTemaListesi } from '../utils/temaDeposu'

// MUBİS ERP — Özel Günler Tema Sistemi yönetim paneli (Ayarlar > Özel Günler Teması)
// Admin / personel; tema ayarı app_settings `ozel_gun_temalari` anahtarında
// ofis bazında saklanır. Hiçbir tema kodda kalıcı olarak açık değildir.

const gunSayisi = (ay) => {
  const a = Number(ay) || 1
  return [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][a - 1] || 31
}

function TarihSecici({ etiket, deger, onChange, vurgu }) {
  const ay = Number(deger?.ay) || 1
  const gun = Number(deger?.gun) || 1
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-[11px] text-gray-400 w-14 shrink-0">{etiket}</span>
      <input
        type="number" min={1} max={gunSayisi(ay)} value={gun}
        onChange={(e) => {
          const v = Math.max(1, Math.min(gunSayisi(ay), Number(e.target.value) || 1))
          onChange({ ay, gun: v })
        }}
        className="w-14 bg-blue-950/60 border border-blue-700/50 rounded-lg px-2 py-1 text-xs text-white focus:outline-none focus:border-amber-400"
        aria-label={`${etiket} gün`}
      />
      <select
        value={ay}
        onChange={(e) => {
          const yeniAy = Number(e.target.value)
          onChange({ ay: yeniAy, gun: Math.min(gun, gunSayisi(yeniAy)) })
        }}
        className="bg-blue-950/60 border border-blue-700/50 rounded-lg px-2 py-1 text-xs text-white focus:outline-none focus:border-amber-400"
        aria-label={`${etiket} ay`}
      >
        {TEMA_AYLARI.map((a, i) => <option key={a} value={i + 1}>{a}</option>)}
      </select>
      <span className="text-[11px] text-gray-500">her yıl</span>
    </div>
  )
}

function Anahtar({ acik, onChange, etiket, renk = 'amber' }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={acik}
      aria-label={etiket}
      onClick={() => onChange(!acik)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${acik ? (renk === 'green' ? 'bg-emerald-500' : 'bg-amber-500') : 'bg-blue-800/80 border border-blue-700/60'}`}
    >
      <span className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform ${acik ? 'translate-x-[22px]' : 'translate-x-[3px]'}`} style={{ width: 18, height: 18 }} />
    </button>
  )
}

export default function TemaPaneli() {
  const [liste, setListe] = useState(() => temaListesiniCoz(null))
  const [yukleniyor, setYukleniyor] = useState(true)
  const [kaydediliyor, setKaydediliyor] = useState(false)
  const [mesaj, setMesaj] = useState({ tip: '', metin: '' })
  const [degisti, setDegisti] = useState(false)
  const [acikTema, setAcikTema] = useState(null)

  useEffect(() => {
    let iptal = false
    ;(async () => {
      try {
        const raw = await temaAyariniGetir()
        if (!iptal) setListe(temaListesiniCoz(raw))
      } catch {
        if (!iptal) setMesaj({ tip: 'hata', metin: 'Tema ayarları okunamadı; varsayılan (tümü kapalı) liste gösteriliyor.' })
      } finally {
        if (!iptal) setYukleniyor(false)
      }
    })()
    return () => { iptal = true }
  }, [])

  const bugun = useMemo(() => new Date(), [])

  const guncelle = (id, yama) => {
    setListe(prev => prev.map(t => (t.id === id ? { ...t, ...yama } : t)))
    setDegisti(true)
    setMesaj({ tip: '', metin: '' })
  }

  const efektDegistir = (id, efektId, acik) => {
    setListe(prev => prev.map(t => (t.id === id ? { ...t, efektler: { ...(t.efektler || {}), [efektId]: acik } } : t)))
    setDegisti(true)
  }

  // Tek tema açık "tek yönetim" hissi için: yeni bir tema açılınca diğerini
  // kapatmak kullanıcının tercihi; burada dokunmuyoruz (birden fazla tema
  // farklı tarih aralıklarıyla açık durabilir; ilk pencere kazanır).
  const kaydet = async () => {
    setKaydediliyor(true)
    setMesaj({ tip: '', metin: '' })
    try {
      await temaAyarlariniKaydet(liste)
      setDegisti(false)
      const aktifler = liste.filter(t => t.aktif)
      setMesaj({
        tip: 'ok',
        metin: aktifler.length === 0
          ? 'Kaydedildi. Tüm temalar kapalı — MUBİS standart lacivert görünümünde.'
          : `Kaydedildi. Açık temalar: ${aktifler.map(t => t.kisa).join(', ')}. Tarih aralığında olan tema web sitesi, yönetici paneli ve müşteri panelinde görünür.`
      })
    } catch (e) {
      setMesaj({ tip: 'hata', metin: e?.message || 'Tema ayarı kaydedilemedi.' })
    } finally {
      setKaydediliyor(false)
    }
  }

  const hepsiniKapat = async () => {
    const kapali = liste.map(t => ({ ...t, aktif: false }))
    setListe(kapali)
    setDegisti(true)
    setKaydediliyor(true)
    setMesaj({ tip: '', metin: '' })
    try {
      await temaAyarlariniKaydet(kapali)
      setDegisti(false)
      setMesaj({ tip: 'ok', metin: 'Tüm temalar kapatıldı. MUBİS standart görünüme döndü.' })
    } catch (e) {
      setMesaj({ tip: 'hata', metin: e?.message || 'Kaydedilemedi.' })
    } finally {
      setKaydediliyor(false)
    }
  }

  const varsayilanaDon = () => {
    setListe(varsayilanTemaListesi())
    setDegisti(true)
    setMesaj({ tip: '', metin: 'Tarih aralıkları ve efektler varsayılana döndürüldü (tümü kapalı). Kaydetmeyi unutmayın.' })
  }

  // Şu an (kayıtlı depoda) gerçekten görünen tema özeti
  const suAnAktif = useMemo(() => {
    const depo = temaDepoListesi()
    const bulunan = liste.find(t => t.aktif && (!t.zamanli || temaPenceresinde(t, bugun)))
    return { depoda: depo.filter(t => t.aktif).map(t => t.id), bulunan: bulunan || null }
  }, [liste, bugun])

  if (yukleniyor) {
    return (
      <div className="flex items-center justify-center py-16 text-gray-400 text-sm gap-2">
        <RefreshCw className="w-4 h-4 animate-spin" /> Tema ayarları yükleniyor…
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <Palette className="w-5 h-5 text-amber-400" /> Özel Günler Teması
          </h2>
          <p className="text-gray-400 text-sm mt-1 max-w-2xl">
            Yılbaşı, 23 Nisan, 19 Mayıs, 30 Ağustos, 29 Ekim ve 10 Kasım gibi özel günlerde MUBİS’in
            <b className="text-gray-300"> web sitesi</b>, <b className="text-gray-300">yönetici paneli</b> ve <b className="text-gray-300">müşteri paneli</b> için
            tema atmosferini buradan açıp kapatabilirsiniz. Temalar kodda kalıcı değildir; kapalıyken MUBİS’in standart lacivert tasarımı aynen görünür.
          </p>
        </div>
        {/* Şu anki durum rozeti */}
        <div className="rounded-xl border border-blue-700/40 bg-blue-900/30 px-4 py-2.5 text-xs">
          <div className="text-gray-400">Şu anki durum</div>
          {suAnAktif.bulunan ? (
            <div className="mt-0.5 font-semibold text-amber-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" /> {suAnAktif.bulunan.ikon} {suAnAktif.bulunan.kisa} aktif
            </div>
          ) : (
            <div className="mt-0.5 font-semibold text-gray-300">Standart görünüm (tema kapalı)</div>
          )}
          {konfetiGunuMu(bugun) && (
            <div className="mt-1 text-[11px] text-amber-200/80 flex items-center gap-1"><PartyPopper className="w-3 h-3" /> Bugün konfeti günü (31 Aralık / 1 Ocak)</div>
          )}
        </div>
      </div>

      {mesaj.metin && (
        <div className={`rounded-xl px-4 py-3 text-sm flex items-start gap-2 ${mesaj.tip === 'ok' ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-200' : mesaj.tip === 'hata' ? 'bg-red-500/10 border border-red-500/30 text-red-200' : 'bg-amber-500/10 border border-amber-500/30 text-amber-200'}`}>
          {mesaj.tip === 'ok' ? <CheckCircle className="w-4 h-4 mt-0.5 shrink-0" /> : <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />}
          <span>{mesaj.metin}</span>
        </div>
      )}

      {/* Tema kartları */}
      <div className="space-y-3">
        {liste.map(t => {
          const ton = TEMA_TONLARI[t.ton] || TEMA_TONLARI.altin
          const katalog = VARSAYILAN_TEMALAR.find(v => v.id === t.id) || {}
          const pencerede = temaPenceresinde(t, bugun)
          const gorunur = t.aktif && (!t.zamanli || pencerede)
          const acik = acikTema === t.id
          return (
            <div
              key={t.id}
              className={`rounded-xl border transition-colors overflow-hidden ${t.aktif ? 'border-amber-400/50 bg-blue-900/30' : 'border-blue-800/40 bg-blue-900/15'}`}
            >
              {/* Başlık satırı */}
              <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center text-xl shrink-0 border"
                  style={{ background: ton.banner, borderColor: ton.cerceve }}
                  aria-hidden="true"
                >{t.ikon}</div>
                <div className="flex-1 min-w-[180px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-white">{t.ad}</span>
                    {t.aktif ? (
                      gorunur
                        ? <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">AKTİF — GÖRÜNÜYOR</span>
                        : <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40">AÇIK — TARİH PENCERESİ DIŞINDA</span>
                    ) : (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-gray-500/15 text-gray-400 border border-gray-600/40">KAPALI</span>
                    )}
                  </div>
                  <div className="text-[11px] text-gray-400 mt-0.5">
                    {t.zamanli
                      ? `Her yıl ${t.bas ? `${t.bas.gun} ${TEMA_AYLARI[t.bas.ay - 1]}` : '—'} – ${t.bit ? `${t.bit.gun} ${TEMA_AYLARI[t.bit.ay - 1]}` : '—'} arasında otomatik açılır`
                      : 'Zamanlama kapalı — açıkken her zaman görünür'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-400">{t.aktif ? 'Açık' : 'Kapalı'}</span>
                  <Anahtar acik={t.aktif} onChange={(v) => guncelle(t.id, { aktif: v })} etiket={`${t.kisa} temasını aç/kapat`} />
                  <button
                    type="button"
                    onClick={() => setAcikTema(acik ? null : t.id)}
                    className="ml-1 px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-800/50 text-blue-200 hover:bg-blue-700/60 transition-colors"
                  >
                    {acik ? 'Ayarları Gizle' : 'Ayarlar'}
                  </button>
                </div>
              </div>

              {/* Ayrıntı ayarları */}
              {acik && (
                <div className="border-t border-blue-800/40 px-4 py-4 space-y-4 bg-blue-950/30">
                  <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
                    <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={t.zamanli !== false}
                        onChange={(e) => guncelle(t.id, { zamanli: e.target.checked })}
                        className="accent-amber-500 w-4 h-4"
                      />
                      Tarih aralığında otomatik aç (kapalıysa açıkken her zaman görünür)
                    </label>
                    <div className="flex flex-wrap items-center gap-3">
                      <TarihSecici etiket="Başlangıç" deger={t.bas} onChange={(v) => guncelle(t.id, { bas: v })} />
                      <TarihSecici etiket="Bitiş" deger={t.bit} onChange={(v) => guncelle(t.id, { bit: v })} />
                    </div>
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-gray-300 mb-2 flex items-center gap-1.5">
                      <Snowflake className="w-3.5 h-3.5 text-sky-300" /> Efektler
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {TEMA_EFEKTLERI.map(ef => {
                        const secili = Boolean(t.efektler?.[ef.id])
                        return (
                          <label
                            key={ef.id}
                            className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 cursor-pointer transition-colors ${secili ? 'border-amber-400/40 bg-amber-500/5' : 'border-blue-800/40 bg-blue-900/20 hover:border-blue-700/60'}`}
                          >
                            <input
                              type="checkbox"
                              checked={secili}
                              onChange={(e) => efektDegistir(t.id, ef.id, e.target.checked)}
                              className="accent-amber-500 w-4 h-4 mt-0.5"
                            />
                            <span className="min-w-0">
                              <span className="block text-xs font-medium text-gray-200">{ef.ad}</span>
                              <span className="block text-[11px] text-gray-400">{ef.aciklama}</span>
                            </span>
                          </label>
                        )
                      })}
                    </div>
                    {t.id === 'yilbasi' && (
                      <p className="text-[11px] text-gray-500 mt-2">
                        Yıl başlangıcı görselde büyük altın yazı olarak kullanılır: <b className="text-amber-300">{katalog.yil || 2027}</b>.
                        Konfeti animasyonu yalnızca <b className="text-gray-300">31 Aralık ve 1 Ocak</b> günlerinde çalışır.
                      </p>
                    )}
                  </div>

                  {/* Küçük önizleme */}
                  <div
                    className="relative overflow-hidden rounded-xl border px-4 py-3"
                    style={{ background: ton.banner, borderColor: ton.cerceve }}
                  >
                    <div className="text-[10px] font-bold uppercase tracking-[0.2em]" style={{ color: ton.parlak }}>{t.ikon} {t.kisa}</div>
                    <div className="text-white font-bold text-sm md:text-base mt-0.5">{t.selamlama}{t.yil ? ` ${t.yil}` : ''}</div>
                    <div className="text-xs text-blue-100/85 mt-0.5">{t.mesaj}</div>
                    <div className="text-xs font-semibold mt-1" style={{ color: ton.parlak }}>{t.altYazi}</div>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Alt eylem çubuğu */}
      <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-700/40 bg-blue-950/90 backdrop-blur px-4 py-3">
        <div className="text-xs text-gray-400 flex items-center gap-1.5">
          <CalendarHeart className="w-4 h-4 text-amber-400" />
          {degisti ? <span className="text-amber-300 font-medium">Kaydedilmemiş değişiklik var</span> : 'Tüm değişiklikler kaydedildi'}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={varsayilanaDon} disabled={kaydediliyor}
            className="px-3 py-2 rounded-lg text-xs font-medium bg-blue-800/50 text-blue-200 hover:bg-blue-700/60 disabled:opacity-50 transition-colors">
            Varsayılana Dön
          </button>
          <button type="button" onClick={hepsiniKapat} disabled={kaydediliyor}
            className="px-3 py-2 rounded-lg text-xs font-medium bg-red-600/20 text-red-300 border border-red-500/30 hover:bg-red-600/30 disabled:opacity-50 transition-colors">
            Tümünü Kapat
          </button>
          <button type="button" onClick={kaydet} disabled={kaydediliyor}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold bg-gradient-to-r from-amber-400 to-yellow-500 text-blue-950 hover:from-amber-300 hover:to-yellow-400 disabled:opacity-50 transition-all">
            {kaydediliyor ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Kaydet
          </button>
        </div>
      </div>

      <p className="text-[11px] text-gray-500">
        Not: Tema aktifken kar yağışı, altın parıltılar, havai fişek ve konfeti gibi efektler tıklamayı engellemez.
        Hareket azaltma tercihi açık olan kullanıcılarda animasyonlar otomatik durur. Ayar yalnızca bu ofis için geçerlidir.
      </p>
    </div>
  )
}
