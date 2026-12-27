import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  X, ArrowLeft, ArrowRight, RefreshCw, Globe, AlertTriangle,
  CheckCircle2, Loader2, Info, Keyboard, RotateCw, Eraser
} from 'lucide-react'
import { canliAc, canliDurum, canliGirdi, canliKapat } from '../utils/gibOdemeHelper'

// 2.8.484: DVS / e-Bildirge / e-BildirgeV2 sayfalarini MUBiS icinde canli
// tarayici paneli olarak acar. Goruntu yardimcidan JPEG kareler halinde gelir;
// paneldeki fare/klavye/dokunma olaylari ayni oturuma iletilir. Oturum yalnizca
// "Kapat" dugmesiyle (canliKapat cagrilarak) kapatilir.
// Mobil: tek parmak surukleme = kaydirma (tekerlek), dokunma = tiklama,
// alttaki yazi kutusu = telefon klavyesinden yazma; "Yan Cevir" ekrani 90
// derece dondurur.

const PORTAL_ADLARI = {
  dvs: 'Dijital Vergi Dairesi',
  ebildirge: 'e-Bildirge',
  ebildirgev2: 'e-BildirgeV2',
  'sgk-tescil': '4/A İşe Giriş/Çıkış',
  'sgk-isveren': 'SGK İşveren Sistemi',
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

function CanliTarayiciIcerik({ clientId, client = null, portal, onKapat }) {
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
  // Ekran alani olculeri (dondurme icin) ve 0/90 derece
  const [ekran, setEkran] = useState({ w: 0, h: 0 })
  const [aci, setAci] = useState(0)
  // Mobil yazi kutusu
  const [yazi, setYazi] = useState('')

  const acmaRef = useRef(false)
  const kapaliRef = useRef(false)
  const oturumRef = useRef('')
  const kaynakRef = useRef('yerel')
  const seqRef = useRef(0)
  const kuyrukRef = useRef(Promise.resolve())
  const bekleyenRef = useRef(0)
  const yaziTamponRef = useRef('')
  const yaziZamanRef = useRef(null)
  const yaziRef = useRef('')
  const kokRef = useRef(null)
  const ekranRef = useRef(null)
  const cerceveRef = useRef(null)
  const imgRef = useRef(null)
  const sonHareketRef = useRef(0)
  const dokunmaRef = useRef(null)
  const tekerBirikimRef = useRef({ x: 0, y: 0, son: 0, zamanlayici: null })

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
      // 2.8.484: Bilgisayarda yerel yardimci varsa giris NORMAL Chrome
      // penceresinde acilir; MUBiS ici canli panel kullanilmaz. Kisa bir
      // bilgi gosterilip panel otomatik kapanir.
      if (sonuc?.ok && sonuc?.pencere) {
        setAsama('pencere')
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

  // Ekran alanini olc (ResizeObserver) — dondurme ve koordinat hesabi icin.
  useEffect(() => {
    const el = ekranRef.current
    if (!el) return
    const olc = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      setEkran((o) => (o.w === w && o.h === h ? o : { w, h }))
    }
    olc()
    let ro = null
    try {
      ro = new ResizeObserver(olc)
      ro.observe(el)
    } catch { /* yoksay */ }
    window.addEventListener('resize', olc)
    window.addEventListener('orientationchange', olc)
    return () => {
      try { ro?.disconnect() } catch { /* yoksay */ }
      window.removeEventListener('resize', olc)
      window.removeEventListener('orientationchange', olc)
    }
  }, [asama])

  // Panel acilinca klavye odagi panelde olsun (masaustunde yazilar dogrudan sayfaya gitsin).
  useEffect(() => {
    if (asama !== 'acik') return
    const t = setTimeout(() => {
      try { kokRef.current?.focus({ preventScroll: true }) } catch { /* yoksay */ }
    }, 80)
    return () => clearTimeout(t)
  }, [asama, oturum])

  useEffect(() => () => {
    if (yaziZamanRef.current) clearTimeout(yaziZamanRef.current)
    if (tekerBirikimRef.current.zamanlayici) clearTimeout(tekerBirikimRef.current.zamanlayici)
  }, [])

  // Pencere modu: bilgi mesaji birkac saniye gorunur, sonra panel kapanir.
  useEffect(() => {
    if (asama !== 'pencere') return
    const t = setTimeout(() => {
      try { onKapat?.() } catch { /* yoksay */ }
    }, 4000)
    return () => clearTimeout(t)
  }, [asama, onKapat])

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

  // Mobil yazi kutusu: onceki degere gore farki (silme + ekleme) sayfaya iletir.
  const yaziDegisti = (e) => {
    const yeni = e.target.value
    const eski = yaziRef.current
    if (yeni === eski) return
    let p = 0
    const enKisa = Math.min(eski.length, yeni.length)
    while (p < enKisa && eski[p] === yeni[p]) p += 1
    const silinecek = eski.length - p
    for (let i = 0; i < silinecek; i++) gonder({ tur: 'tus', tus: 'Backspace', modifiers: 0 })
    const eklenecek = yeni.slice(p)
    if (eklenecek) gonder({ tur: 'yazi', metin: eklenecek })
    yaziRef.current = yeni
    setYazi(yeni)
  }

  const yaziTemizle = () => {
    const uzunluk = yaziRef.current.length
    for (let i = 0; i < uzunluk; i++) gonder({ tur: 'tus', tus: 'Backspace', modifiers: 0 })
    yaziRef.current = ''
    setYazi('')
  }

  const kapat = useCallback(() => {
    if (kapaliRef.current) return
    kapaliRef.current = true
    if (yaziZamanRef.current) { clearTimeout(yaziZamanRef.current); yaziZamanRef.current = null }
    if (tekerBirikimRef.current.zamanlayici) { clearTimeout(tekerBirikimRef.current.zamanlayici); tekerBirikimRef.current.zamanlayici = null }
    yaziTamponRef.current = ''
    const id = oturumRef.current
    const kr = kaynakRef.current
    oturumRef.current = ''
    if (id) canliKapat(id, kr).catch(() => {})
    try { onKapat?.() } catch { /* yoksay */ }
  }, [onKapat])

  // Istemci koordinatini (dokunma/fare), dondurulmus ve object-contain ile
  // yerlestirilmis goruntunun uzak sayfa CSS pikseline cevirir.
  const noktaHesapla = useCallback((clientX, clientY) => {
    const img = imgRef.current
    const cerceve = cerceveRef.current
    if (!img || !cerceve) return null
    if (!(img.naturalWidth > 0)) return null
    const rect = cerceve.getBoundingClientRect()
    const Lw = cerceve.offsetWidth
    const Lh = cerceve.offsetHeight
    if (!Lw || !Lh || !rect.width || !rect.height) return null
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    const dx = clientX - cx
    const dy = clientY - cy
    const rad = (aci * Math.PI) / 180
    const cos = Math.cos(rad)
    const sin = Math.sin(rad)
    // Ekran -> yerel (donmeden onceki) koordinat: R(-aci) * (dx, dy)
    const lx = Lw / 2 + dx * cos + dy * sin
    const ly = Lh / 2 - dx * sin + dy * cos
    const dogalEn = Number(kareEn) || img.naturalWidth || 1280
    const dogalBoy = Number(kareBoy) || img.naturalHeight || 720
    const olcek = Math.min(Lw / dogalEn, Lh / dogalBoy)
    if (!(olcek > 0)) return null
    const cizEn = dogalEn * olcek
    const cizBoy = dogalBoy * olcek
    const sol = (Lw - cizEn) / 2
    const ust = (Lh - cizBoy) / 2
    const x = (lx - sol) / olcek
    const y = (ly - ust) / olcek
    if (x < -2 || y < -2 || x > dogalEn + 2 || y > dogalBoy + 2) return null
    return { x: Math.round(Math.max(0, Math.min(dogalEn, x))), y: Math.round(Math.max(0, Math.min(dogalBoy, y))) }
  }, [aci, kareEn, kareBoy])

  const fareBasildi = (e) => {
    if (e.button !== 0 && e.button !== 2) return
    if (e.target && e.target.closest && e.target.closest('button')) return
    try { kokRef.current?.focus({ preventScroll: true }) } catch { /* yoksay */ }
    const nokta = noktaHesapla(e.clientX, e.clientY)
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
    const nokta = noktaHesapla(e.clientX, e.clientY)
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
      const nokta = noktaHesapla(e.clientX, e.clientY)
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

  // Dokunma: tek parmak surukleme = kaydirma (tekerlek), dokunma = tiklama.
  useEffect(() => {
    const el = ekranRef.current
    if (!el) return
    const basla = (e) => {
      if (e.touches.length !== 1) { dokunmaRef.current = null; return }
      const t = e.touches[0]
      dokunmaRef.current = {
        x0: t.clientX, y0: t.clientY, x: t.clientX, y: t.clientY,
        t0: Date.now(), surukle: false, birikimX: 0, birikimY: 0, sonGonderim: 0, zamanlayici: null
      }
    }
    const hareket = (e) => {
      const d = dokunmaRef.current
      if (!d) return
      if (e.touches.length !== 1) { d.surukle = true; return }
      const t = e.touches[0]
      if (!d.surukle && Math.hypot(t.clientX - d.x0, t.clientY - d.y0) > 10) d.surukle = true
      if (!d.surukle) return
      if (e.cancelable) e.preventDefault()
      const dx = t.clientX - d.x
      const dy = t.clientY - d.y
      d.x = t.clientX
      d.y = t.clientY
      // Parmak asagi = sayfa asagi kayar (tekerlek yukari); parmak yukari = sayfa asagi (deltaY +)
      d.birikimY += -dy * 1.6
      d.birikimX += -dx * 1.6
      const simdi = Date.now()
      if (simdi - d.sonGonderim > 60) {
        d.sonGonderim = simdi
        const nokta = noktaHesapla(d.x, d.y)
        if (nokta) {
          gonder({ tur: 'tekerlek', x: nokta.x, y: nokta.y, deltaX: Math.round(d.birikimX), deltaY: Math.round(d.birikimY) })
          d.birikimX = 0
          d.birikimY = 0
        }
      }
    }
    const bitir = (e) => {
      const d = dokunmaRef.current
      dokunmaRef.current = null
      if (!d) return
      if (d.surukle) {
        if (e.cancelable) e.preventDefault()
        if (Math.abs(d.birikimX) >= 1 || Math.abs(d.birikimY) >= 1) {
          const nokta = noktaHesapla(d.x, d.y)
          if (nokta) gonder({ tur: 'tekerlek', x: nokta.x, y: nokta.y, deltaX: Math.round(d.birikimX), deltaY: Math.round(d.birikimY) })
        }
        return
      }
      // Kisa dokunma: sol tik. (Uzun basma da tik sayilir; mobil klavye panelin altindaki kutudan.)
      if (e.cancelable) e.preventDefault()
      const nokta = noktaHesapla(d.x0, d.y0)
      if (nokta) gonder({ tur: 'tikla', x: nokta.x, y: nokta.y, button: 'left', clickCount: 1 })
    }
    const iptal = () => { dokunmaRef.current = null }
    el.addEventListener('touchstart', basla, { passive: true })
    el.addEventListener('touchmove', hareket, { passive: false })
    el.addEventListener('touchend', bitir, { passive: false })
    el.addEventListener('touchcancel', iptal, { passive: true })
    return () => {
      el.removeEventListener('touchstart', basla)
      el.removeEventListener('touchmove', hareket)
      el.removeEventListener('touchend', bitir)
      el.removeEventListener('touchcancel', iptal)
    }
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
  const yan = aci === 90
  const cerceveEn = ekran.w && ekran.h ? (yan ? ekran.h : ekran.w) : null
  const cerceveBoy = ekran.w && ekran.h ? (yan ? ekran.w : ekran.h) : null

  return (
    <div
      ref={kokRef}
      tabIndex={0}
      role="dialog"
      aria-modal="true"
      aria-label={`${portalAdi} canlı tarayıcı`}
      onKeyDown={tusBasildi}
      onPaste={yapistirildi}
      className="fixed inset-0 z-[200] flex h-[100dvh] w-screen items-stretch justify-center bg-black/90 outline-none sm:items-center sm:p-4"
    >
      <div className="flex h-full w-full flex-col overflow-hidden bg-[#0b1a33] sm:h-[94vh] sm:max-w-6xl sm:rounded-2xl sm:border sm:border-blue-700/40 sm:shadow-2xl">
        {/* Ust bar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-blue-700/40 bg-[#0d1f3c] px-2.5 py-2 sm:px-4">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="shrink-0 rounded-md bg-blue-500/15 p-1.5 text-blue-300">
              <Globe className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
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

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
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
            {/* Ekrani yan cevir (mobilde genis sayfalari okumak icin 90 derece) */}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setAci((a) => (a === 0 ? 90 : 0))}
              title={yan ? 'Ekranı Düz Çevir' : 'Ekranı Yan Çevir'}
              aria-pressed={yan}
              className={`inline-flex items-center gap-1.5 rounded-lg border p-2 text-xs font-medium transition ${
                yan
                  ? 'border-amber-500/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                  : 'border-blue-700/40 bg-blue-900/40 text-blue-200 hover:bg-blue-800/60 hover:text-white'
              }`}
            >
              <RotateCw className={`h-4 w-4 transition-transform ${yan ? 'rotate-90' : ''}`} />
              <span className="hidden md:inline">{yan ? 'Ekranı Düz Çevir' : 'Ekranı Yan Çevir'}</span>
            </button>
            <button
              type="button"
              onClick={kapat}
              className="ml-0.5 inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-2.5 py-2 text-xs font-medium text-red-200 transition hover:bg-red-500/30 sm:ml-1 sm:px-3"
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
          className="relative min-h-0 flex-1 touch-none select-none overflow-hidden bg-black"
          onMouseDown={fareBasildi}
          onMouseMove={fareHareket}
          onContextMenu={(e) => e.preventDefault()}
        >
          {/* Dondurulebilen cerceve: yerel (donmeden onceki) ekran dikdortgeni */}
          <div
            ref={cerceveRef}
            style={
              cerceveEn && cerceveBoy
                ? {
                    position: 'absolute',
                    left: '50%',
                    top: '50%',
                    width: `${cerceveEn}px`,
                    height: `${cerceveBoy}px`,
                    transform: `translate(-50%, -50%) rotate(${aci}deg)`
                  }
                : { position: 'absolute', inset: 0 }
            }
          >
            <img
              ref={imgRef}
              src={kare ? `data:image/jpeg;base64,${kare}` : undefined}
              alt=""
              draggable={false}
              className={`h-full w-full select-none object-contain ${kare ? 'opacity-100' : 'opacity-0'}`}
            />
          </div>

          {asama === 'pencere' && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#081428]/95 px-6 text-center">
              <CheckCircle2 className="h-10 w-10 text-emerald-400" />
              <p className="text-base font-semibold text-white">{portalAdi} Chrome'da açıldı</p>
              <p className="max-w-md text-sm text-blue-100">
                Sayfa bilgisayarınızdaki normal Chrome penceresinde açılıyor; kullanıcı bilgileri ve güvenlik kodu otomatik doldurulacak. Gerekirse işlemi o pencereden sürdürün.
              </p>
              <p className="max-w-md text-xs text-blue-300/80">Bu bilgi penceresi birazdan kendiliğinden kapanacak.</p>
              <button
                type="button"
                onClick={() => { try { onKapat?.() } catch { /* yoksay */ } }}
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/20 px-4 py-2 text-sm text-emerald-100 transition hover:bg-emerald-500/30"
              >
                <CheckCircle2 className="h-4 w-4" /> Tamam
              </button>
            </div>
          )}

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

        {/* Alt bilgi cubugu + mobil klavye kutusu */}
        <div className="border-t border-blue-700/40 bg-[#0d1f3c] px-2.5 py-2 sm:px-4">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 shrink-0 text-blue-300/70" />
            <input
              type="text"
              value={yazi}
              onChange={yaziDegisti}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  gonder({ tur: 'tus', tus: 'Enter', modifiers: 0 })
                }
              }}
              disabled={!aracKullanilabilir}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="Yazmak için buraya dokunun (güvenlik kodu, kullanıcı adı vb.)"
              aria-label="Canlı sayfaya yazı gönder"
              className="min-w-0 flex-1 rounded-lg border border-blue-700/50 bg-blue-950/60 px-3 py-2 text-base text-white placeholder:text-[12px] placeholder:text-blue-300/50 focus:border-yellow-400 focus:outline-none disabled:opacity-40 sm:text-sm"
            />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={yaziTemizle}
              disabled={!aracKullanilabilir || !yazi}
              title="Yazıyı temizle (sayfadaki alanı da siler)"
              className="shrink-0 rounded-lg border border-blue-700/40 bg-blue-900/40 p-2 text-blue-200 transition hover:bg-blue-800/60 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Eraser className="h-4 w-4" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => gonder({ tur: 'tus', tus: 'Enter', modifiers: 0 })}
              disabled={!aracKullanilabilir}
              title="Enter"
              className="shrink-0 rounded-lg border border-blue-700/40 bg-blue-900/40 px-3 py-2 text-xs font-medium text-blue-200 transition hover:bg-blue-800/60 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              Enter
            </button>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-3 text-[11px] text-blue-300/70">
            <span className="truncate">Parmağınızla sürükleyerek kaydırın; dokunarak tıklayın.</span>
            <span className="hidden shrink-0 sm:inline">Oturum kapatılmazsa boşta kalınca otomatik kapanır.</span>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function CanliTarayiciPaneli(props) {
  if (typeof document === 'undefined') return null
  // Portal: fixed overlay her zaman tum viewport'u kaplar (sayfa icindeki
  // transform/overflow kapsayicilarindan etkilenmez).
  return createPortal(<CanliTarayiciIcerik {...props} />, document.body)
}
