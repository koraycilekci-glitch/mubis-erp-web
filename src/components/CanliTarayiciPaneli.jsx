import { useCallback, useEffect, useRef, useState } from 'react'
import {
  X, ArrowLeft, ArrowRight, RefreshCw, Globe, AlertTriangle,
  CheckCircle2, Loader2, Info, Keyboard
} from 'lucide-react'
import { canliAc, canliDurum, canliGirdi, canliKapat } from '../utils/gibOdemeHelper'

// 2.8.484: DVS / e-Bildirge / e-BildirgeV2 sayfalarini MUBiS icinde canli
// tarayici paneli olarak acar. Goruntu yardimcidan JPEG kareler halinde gelir;
// paneldeki fare/klavye olaylari ayni oturuma iletilir. Oturum yalnizca
// "Kapat" dugmesiyle (canliKapat cagrilarak) kapatilir.

const PORTAL_ADLARI = {
  dvs: 'Dijital Vergi Dairesi',
  ebildirge: 'e-Bildirge',
  ebildirgev2: 'e-BildirgeV2',
}

const DURUM_ETIKETLERI = {
  baglaniyor: 'Bağlanıyor',
  hazirlaniyor: 'Hazırlanıyor',
  'giris-yapiliyor': 'Giriş yapılıyor',
  'giris-basarili': 'Giriş başarılı',
  manuel: 'Elle giriş',
  hata: 'Otomatik giriş tamamlanamadı',
  kapandi: 'Oturum kapandı',
}

const OZEL_TUSLAR = new Set([
  'Enter', 'Tab', 'Escape', 'Backspace', 'Delete',
  'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown',
  'Home', 'End', 'PageUp', 'PageDown', 'Insert', 'F5'
])

const bekle = (ms) => new Promise((coz) => setTimeout(coz, ms))

function durumSinifi(d) {
  if (d === 'giris-basarili') return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
  if (d === 'manuel') return 'border-amber-500/40 bg-amber-500/15 text-amber-300'
  if (d === 'hata') return 'border-red-500/40 bg-red-500/15 text-red-300'
  if (d === 'kapandi') return 'border-gray-500/40 bg-gray-500/15 text-gray-300'
  return 'border-blue-500/40 bg-blue-500/15 text-blue-200'
}

export default function CanliTarayiciPaneli({ clientId, client = null, portal, onKapat }) {
  // asama: 'baglaniyor' | 'acik' | 'acilamadi'
  const [asama, setAsama] = useState('baglaniyor')
  const [acHata, setAcHata] = useState('')
  const [oturum, setOturum] = useState('')
  const [kaynak, setKaynak] = useState('yerel')
  const [durum, setDurum] = useState('hazirlaniyor')
  const [adim, setAdim] = useState('')
  const [hata, setHata] = useState('')
  const [url, setUrl] = useState('')
  const [baslik, setBaslik] = useState('')
  const [kare, setKare] = useState('')
  const [kareEn, setKareEn] = useState(1280)
  const [kareBoy, setKareBoy] = useState(720)
  const [baglantiSorunu, setBaglantiSorunu] = useState(false)

  const acmaRef = useRef(false)
  const kapaliRef = useRef(false)
  const oturumRef = useRef('')
  const kaynakRef = useRef('yerel')
  const seqRef = useRef(0)
  const kuyrukRef = useRef(Promise.resolve())
  const bekleyenRef = useRef(0)
  const yaziTamponRef = useRef('')
  const yaziZamanRef = useRef(null)
  const kokRef = useRef(null)
  const ekranRef = useRef(null)
  const imgRef = useRef(null)
  const sonHareketRef = useRef(0)

  // Oturumu ac (bilesen her portal icin ayri anahtarla mount edilir).
  // StrictMode'da effect iki kez calissa da tek oturum acilir.
  useEffect(() => {
    if (acmaRef.current) return
    acmaRef.current = true
    ;(async () => {
      setAsama('baglaniyor')
      setAcHata('')
      const sonuc = await canliAc(clientId, portal, client || null)
      if (kapaliRef.current) {
        // Kullanici acilis sirasinda Kapat'a bastiysa acilan oturumu kapat.
        if (sonuc?.ok && sonuc?.oturum) canliKapat(sonuc.oturum, sonuc.kaynak || 'yerel').catch(() => {})
        return
      }
      if (!sonuc?.ok || !sonuc?.oturum) {
        setAcHata(sonuc?.error || 'Canlı tarayıcı açılamadı')
        setAsama('acilamadi')
        return
      }
      oturumRef.current = sonuc.oturum
      kaynakRef.current = sonuc.kaynak || 'yerel'
      seqRef.current = 0
      setKaynak(kaynakRef.current)
      setOturum(sonuc.oturum)
      setDurum('hazirlaniyor')
      setAdim('')
      setHata('')
      setBaglantiSorunu(false)
      setAsama('acik')
    })().catch((e) => {
      if (kapaliRef.current) return
      setAcHata(e?.message || 'Canlı tarayıcı açılamadı')
      setAsama('acilamadi')
    })
  }, [clientId, portal, client])

  // Durum + kare uzun yoklamasi (10 sn). Oturum kapanana kadar dongu surer.
  useEffect(() => {
    if (!oturum) return
    let durdur = false
    let ardisikHata = 0
    const dongu = async () => {
      while (!durdur) {
        const j = await canliDurum(oturum, kaynak, seqRef.current)
        if (durdur) return
        if (j?.kapanmis || j?.durum === 'kapandi') {
          oturumRef.current = ''
          setBaglantiSorunu(false)
          setDurum('kapandi')
          setAdim(j?.adim || 'Oturum kapatıldı')
          return
        }
        if (!j?.ok) {
          ardisikHata += 1
          if (ardisikHata >= 2) setBaglantiSorunu(true)
          await bekle(ardisikHata >= 2 ? 1500 : 400)
          continue
        }
        ardisikHata = 0
        setBaglantiSorunu(false)
        const yeniSeq = Number(j.seq)
        if (Number.isFinite(yeniSeq) && yeniSeq >= 0) seqRef.current = yeniSeq
        if (j.kare) setKare(j.kare)
        const en = Number(j.kareEn)
        const boy = Number(j.kareBoy)
        if (en > 0) setKareEn((o) => (o === en ? o : en))
        if (boy > 0) setKareBoy((o) => (o === boy ? o : boy))
        setUrl(j.url || '')
        setBaslik(j.baslik || '')
        setDurum(j.durum || 'hazirlaniyor')
        setAdim(j.adim || '')
        setHata(j.hata || '')
      }
    }
    dongu()
    return () => { durdur = true }
  }, [oturum, kaynak])

  // Panel acilinca klavye odagi panelde olsun (yazilar dogrudan sayfaya gitsin).
  useEffect(() => {
    if (asama !== 'acik') return
    const t = setTimeout(() => {
      try { kokRef.current?.focus({ preventScroll: true }) } catch { /* yoksay */ }
    }, 80)
    return () => clearTimeout(t)
  }, [asama, oturum])

  useEffect(() => () => {
    if (yaziZamanRef.current) clearTimeout(yaziZamanRef.current)
  }, [])

  // Siralı girdi kuyrugu. Metin tamponu doluysa once o gonderilir (sira korunur).
  const gonder = useCallback((olay) => {
    if (!olay) return
    if (olay.tur !== 'yazi' && yaziTamponRef.current) {
      const metin = yaziTamponRef.current
      yaziTamponRef.current = ''
      if (yaziZamanRef.current) { clearTimeout(yaziZamanRef.current); yaziZamanRef.current = null }
      gonder({ tur: 'yazi', metin })
    }
    if (kapaliRef.current || !oturumRef.current) return
    if (olay.tur === 'hareket' && bekleyenRef.current > 3) return
    bekleyenRef.current += 1
    kuyrukRef.current = kuyrukRef.current
      .then(() => {
        if (kapaliRef.current || !oturumRef.current) return null
        return canliGirdi(oturumRef.current, kaynakRef.current, olay)
      })
      .catch(() => null)
      .then(() => { bekleyenRef.current = Math.max(0, bekleyenRef.current - 1) })
  }, [])

  const yaziEkle = useCallback((ch) => {
    if (kapaliRef.current || !oturumRef.current) return
    yaziTamponRef.current += ch
    if (yaziZamanRef.current) clearTimeout(yaziZamanRef.current)
    yaziZamanRef.current = setTimeout(() => {
      yaziZamanRef.current = null
      const metin = yaziTamponRef.current
      yaziTamponRef.current = ''
      if (metin) gonder({ tur: 'yazi', metin })
    }, 120)
  }, [gonder])

  const kapat = useCallback(() => {
    if (kapaliRef.current) return
    kapaliRef.current = true
    if (yaziZamanRef.current) { clearTimeout(yaziZamanRef.current); yaziZamanRef.current = null }
    yaziTamponRef.current = ''
    const id = oturumRef.current
    const kr = kaynakRef.current
    oturumRef.current = ''
    if (id) canliKapat(id, kr).catch(() => {})
    try { onKapat?.() } catch { /* yoksay */ }
  }, [onKapat])

  // Gosterilen goruntu dikdortgenine gore istemci koordinatini uzak sayfanin
  // CSS pikseline cevirir (object-contain letterbox hesabi dahil).
  const noktaHesapla = useCallback((e) => {
    const img = imgRef.current
    if (!img) return null
    // Kare henuz gelmediyse (src yok) koordinat hesaplanamaz.
    if (!(img.naturalWidth > 0)) return null
    const rect = img.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    const dogalEn = Number(kareEn) || img.naturalWidth || 1280
    const dogalBoy = Number(kareBoy) || img.naturalHeight || 720
    const olcek = Math.min(rect.width / dogalEn, rect.height / dogalBoy)
    if (!(olcek > 0)) return null
    const cizEn = dogalEn * olcek
    const cizBoy = dogalBoy * olcek
    const sol = rect.left + (rect.width - cizEn) / 2
    const ust = rect.top + (rect.height - cizBoy) / 2
    const x = (e.clientX - sol) / olcek
    const y = (e.clientY - ust) / olcek
    if (x < 0 || y < 0 || x > dogalEn || y > dogalBoy) return null
    return { x: Math.round(x), y: Math.round(y) }
  }, [kareEn, kareBoy])

  const fareBasildi = (e) => {
    if (e.button !== 0 && e.button !== 2) return
    if (e.target && e.target.closest && e.target.closest('button')) return
    try { kokRef.current?.focus({ preventScroll: true }) } catch { /* yoksay */ }
    const nokta = noktaHesapla(e)
    if (!nokta) return
    e.preventDefault()
    gonder({
      tur: 'tikla',
      x: nokta.x,
      y: nokta.y,
      button: e.button === 2 ? 'right' : 'left',
      clickCount: e.button === 0 ? Math.max(1, Math.min(3, Number(e.detail) || 1)) : 1
    })
  }

  const fareHareket = (e) => {
    const simdi = Date.now()
    if (simdi - sonHareketRef.current < 120) return
    const nokta = noktaHesapla(e)
    if (!nokta) return
    sonHareketRef.current = simdi
    gonder({ tur: 'hareket', x: nokta.x, y: nokta.y })
  }

  // Tekerlek: React'in passive wheel dinleyicisi preventDefault'a izin
  // vermedigi icin dogrudan (passive:false) baglanir.
  useEffect(() => {
    const el = ekranRef.current
    if (!el) return
    const dinle = (e) => {
      e.preventDefault()
      const nokta = noktaHesapla(e)
      if (!nokta) return
      const carpan = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1
      gonder({
        tur: 'tekerlek',
        x: nokta.x,
        y: nokta.y,
        deltaX: Math.round((e.deltaX || 0) * carpan),
        deltaY: Math.round((e.deltaY || 0) * carpan)
      })
    }
    el.addEventListener('wheel', dinle, { passive: false })
    return () => el.removeEventListener('wheel', dinle)
  }, [gonder, noktaHesapla])

  const tusBasildi = (e) => {
    if (e.isComposing) return
    const hedef = e.target
    if (hedef && hedef !== kokRef.current && hedef.closest && hedef.closest('button,a,input,textarea,select')) return
    if (kapaliRef.current || !oturumRef.current) return
    const mod = (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0)
    const tus = e.key
    if (!tus) return
    if (OZEL_TUSLAR.has(tus)) {
      e.preventDefault()
      gonder({ tur: 'tus', tus, modifiers: mod })
      return
    }
    if (tus === 'Dead' || tus === 'Process' || tus === 'Unidentified') return
    if (tus.length !== 1) return
    if (e.ctrlKey || e.metaKey || e.altKey) {
      // Kisayol kombinasyonlari (Ctrl+A, Ctrl+Z, Ctrl+C ...): harf ise ilet
      if (/^[a-zA-Z]$/.test(tus)) {
        e.preventDefault()
        gonder({ tur: 'tus', tus: tus.toLowerCase(), modifiers: mod })
      }
      return
    }
    e.preventDefault()
    yaziEkle(tus)
  }

  const yapistirildi = (e) => {
    const metin = e.clipboardData?.getData('text') || ''
    if (!metin) return
    e.preventDefault()
    if (kapaliRef.current || !oturumRef.current) return
    gonder({ tur: 'yapistir', metin })
  }

  const aracGonder = (tur) => {
    gonder({ tur })
    try { kokRef.current?.focus({ preventScroll: true }) } catch { /* yoksay */ }
  }

  const portalAdi = PORTAL_ADLARI[portal] || 'Canlı Tarayıcı'
  const kapali = asama === 'acik' && durum === 'kapandi'
  const girisSuruyor = durum === 'hazirlaniyor' || durum === 'giris-yapiliyor' || durum === 'baglaniyor'
  const aracKullanilabilir = asama === 'acik' && !kapali

  return (
    <div
      ref={kokRef}
      tabIndex={0}
      role="dialog"
      aria-modal="true"
      aria-label={`${portalAdi} canlı tarayıcı`}
      onKeyDown={tusBasildi}
      onPaste={yapistirildi}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 p-2 outline-none backdrop-blur-sm sm:p-4"
    >
      <div className="flex h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-blue-700/40 bg-[#0b1a33] shadow-2xl">
        {/* Ust bar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-blue-700/40 bg-[#0d1f3c] px-3 py-2 sm:px-4">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="shrink-0 rounded-md bg-blue-500/15 p-1.5 text-blue-300">
              <Globe className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-sm font-semibold text-white">{portalAdi}</span>
                {oturum && (
                  <span
                    className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                      kaynak === 'vps'
                        ? 'border-violet-500/40 bg-violet-500/15 text-violet-300'
                        : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    }`}
                    title={kaynak === 'vps' ? 'İstanbul sunucusu üzerinden açıldı' : 'Bu bilgisayardaki MUBİS yardımcı programı üzerinden açıldı'}
                  >
                    {kaynak === 'vps' ? 'VPS' : 'Yerel'}
                  </span>
                )}
                <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${durumSinifi(durum)}`}>
                  {girisSuruyor && <Loader2 className="h-3 w-3 animate-spin" />}
                  {durum === 'giris-basarili' && <CheckCircle2 className="h-3 w-3" />}
                  {(durum === 'hata' || durum === 'manuel') && <AlertTriangle className="h-3 w-3" />}
                  {DURUM_ETIKETLERI[durum] || durum}
                </span>
              </div>
              <div className="truncate text-[11px] text-blue-300/80" title={url}>
                {baslik ? `${baslik} — ` : ''}{url || (asama === 'acik' ? 'Sayfa yükleniyor...' : '')}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => aracGonder('geri')}
              disabled={!aracKullanilabilir}
              title="Geri"
              className="rounded-lg border border-blue-700/40 bg-blue-900/40 p-2 text-blue-200 transition hover:bg-blue-800/60 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => aracGonder('ileri')}
              disabled={!aracKullanilabilir}
              title="İleri"
              className="rounded-lg border border-blue-700/40 bg-blue-900/40 p-2 text-blue-200 transition hover:bg-blue-800/60 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => aracGonder('yenile')}
              disabled={!aracKullanilabilir}
              title="Yenile"
              className="rounded-lg border border-blue-700/40 bg-blue-900/40 p-2 text-blue-200 transition hover:bg-blue-800/60 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={kapat}
              className="ml-1 inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-medium text-red-200 transition hover:bg-red-500/30"
            >
              <X className="h-4 w-4" /> Kapat
            </button>
          </div>
        </div>

        {/* Durum / uyari bantlari */}
        {asama === 'acik' && !kapali && (
          <>
            {baglantiSorunu && (
              <div className="flex items-center gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200 sm:px-4">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                Yardımcı bağlantısı kesildi; yeniden bağlanılıyor...
              </div>
            )}
            {durum === 'manuel' && (
              <div className="flex items-start gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200 sm:px-4">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  <b>Elle giriş:</b> {adim || 'Güvenlik kodunu elle yazıp girişi tamamlayın'}. Görüntüdeki kodu kutuya yazıp giriş yapın; giriş algılandığında durum kendiliğinden güncellenir.
                </span>
              </div>
            )}
            {durum === 'hata' && (
              <div className="flex items-start gap-2 border-b border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs text-red-200 sm:px-4">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  <b>Otomatik giriş tamamlanamadı:</b> {hata || adim || 'Bilinmeyen hata'}. Sayfayı kullanarak elle devam edebilirsiniz.
                </span>
              </div>
            )}
            {durum === 'giris-basarili' && adim && (
              <div className="flex items-center gap-2 border-b border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-200 sm:px-4">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> {adim}
              </div>
            )}
            {girisSuruyor && adim && (
              <div className="flex items-center gap-2 border-b border-blue-500/30 bg-blue-500/10 px-3 py-1.5 text-xs text-blue-200 sm:px-4">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> {adim}
              </div>
            )}
          </>
        )}

        {/* Canli goruntu alani */}
        <div
          ref={ekranRef}
          className="relative min-h-0 flex-1 select-none overflow-hidden bg-black"
          onMouseDown={fareBasildi}
          onMouseMove={fareHareket}
          onContextMenu={(e) => e.preventDefault()}
        >
          <img
            ref={imgRef}
            src={kare ? `data:image/jpeg;base64,${kare}` : undefined}
            alt=""
            draggable={false}
            className={`h-full w-full select-none object-contain ${kare ? 'opacity-100' : 'opacity-0'}`}
          />

          {asama === 'baglaniyor' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#081428]/90 px-6 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-blue-400" />
              <p className="text-sm text-blue-100">Canlı tarayıcı bağlanıyor...</p>
              <p className="max-w-md text-xs text-blue-300/80">Önce bu bilgisayardaki MUBİS yardımcı programı denenir; yoksa İstanbul sunucusu üzerinden açılır.</p>
            </div>
          )}

          {asama === 'acilamadi' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#081428]/95 px-6 text-center">
              <AlertTriangle className="h-9 w-9 text-red-400" />
              <p className="text-sm font-medium text-white">Canlı tarayıcı açılamadı</p>
              <p className="max-w-lg text-sm text-red-300">{acHata}</p>
              <p className="max-w-lg text-xs text-blue-300/80">Yerel yardımcı program kapalıysa İstanbul sunucusu üzerinden denenir. Sorun sürerse bağlantınızı kontrol edip tekrar deneyin.</p>
              <button
                type="button"
                onClick={kapat}
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/20 px-4 py-2 text-sm text-red-200 transition hover:bg-red-500/30"
              >
                <X className="h-4 w-4" /> Kapat
              </button>
            </div>
          )}

          {kapali && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#081428]/90 px-6 text-center">
              <AlertTriangle className="h-8 w-8 text-amber-400" />
              <p className="text-sm font-medium text-white">Oturum sona erdi</p>
              <p className="max-w-md text-xs text-blue-300/80">{adim || 'Oturum zaman aşımıyla veya kapatılarak sonlandırıldı.'}</p>
              <button
                type="button"
                onClick={kapat}
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-500/20 px-4 py-2 text-sm text-blue-100 transition hover:bg-blue-500/30"
              >
                <X className="h-4 w-4" /> Kapat
              </button>
            </div>
          )}

          {asama === 'acik' && !kapali && !kare && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#081428]/80 px-6 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-blue-400" />
              <p className="text-sm text-blue-100">{adim || 'Sayfa açılıyor...'}</p>
            </div>
          )}
        </div>

        {/* Alt bilgi cubugu */}
        <div className="flex items-center justify-between gap-3 border-t border-blue-700/40 bg-[#0d1f3c] px-3 py-1.5 text-[11px] text-blue-300/70 sm:px-4">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Keyboard className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Fare ve klavye doğrudan sayfaya iletilir; yapıştırma (Ctrl+V) desteklenir.</span>
          </span>
          <span className="hidden shrink-0 sm:inline">Oturum kapatılmazsa boşta kalınca otomatik kapanır.</span>
        </div>
      </div>
    </div>
  )
}
