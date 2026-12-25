import { useEffect, useMemo, useRef, useState } from 'react'
import { Navigate } from 'react-router-dom'
import {
  AlertTriangle, CalendarDays, CheckCircle2, Clock, Database, Info,
  Loader2, Play, RefreshCw, Search, ShieldCheck, Square, Trash2, Users, XCircle,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useClients } from '../hooks/useClients'
import EimzaMusavirYildizi from '../components/EimzaMusavirYildizi'
import { musteriGirisBilgileriGetir } from '../utils/gibOdemeHelper'
import { edefterSorgusuBaslat, edefterSorgusuBekle, edefterSorgusuDurdur } from '../services/edefterSorguService'
import { EDEFTER_AYLAR, edefterAktif, edefterAyAraligi, edefterDonemEtiketi, edefterPeriyot } from '../utils/edefterGonderim'
import { getAppSetting, setAppSetting } from '../services/settingsService'
import { edefterKontrolSonuclariniUygula } from '../services/edefterDurumSenkronService'

const sayfaYolu = '/admin/edefter-gonderim-listesi'
const SONUC_ANAHTARI = 'edefter_kontrol_sonuclari'
const musteriAdi = musteri => musteri.company || musteri.name || musteri.shortName || `Müşteri #${musteri.id}`
const musteriKisaAdi = musteri => {
  const ad = [...musteriAdi(musteri)]
  return ad.length > 24 ? `${ad.slice(0, 23).join('')}…` : ad.join('')
}
const sonucAnahtari = (musteriId, yil) => `${musteriId}:${yil}`
const kimlikNo = musteri => musteri.vkn || musteri.taxNo || musteri.tc || ''
const adimEtiketi = {
  'dvs-girisi': 'Dijital Vergi Dairesi girişi yapılıyor',
  'profil-dogrulama': 'Gönderim tercihi doğrulanıyor',
  'paket-sorgusu': 'GİB paketleri sorgulanıyor',
  'baglanti-bekleniyor': 'VPS yanıtı bekleniyor',
  tamamlandi: 'Sorgu tamamlandı',
}
const trTarih = iso => {
  if (!iso) return ''
  try {
    return new Date(iso).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  } catch { return '' }
}

// Ay hücresi durumu → görsel + etiket
function ayDurumu(sonuc, aySonucu) {
  // 2.8.389: telefon güncelleme uyarısı nedeniyle atlanan mükellefte aylar boş
  // kalır; durum mükellef adının yanındaki rozette gösterilir.
  if (sonuc?.atlandi) return { etiket: '—', sinif: 'text-slate-600 border-transparent', ikon: null }
  if (sonuc?.hata) return { etiket: 'Sorgu hatası', sinif: 'text-rose-300 bg-rose-500/10 border-rose-500/30', ikon: AlertTriangle }
  const durum = aySonucu?.durum
  if (durum === 'gonderildi') return { etiket: 'Gönderildi', sinif: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30', ikon: CheckCircle2 }
  if (durum === 'paket-hatasi') return { etiket: 'Paket hatası', sinif: 'text-rose-300 bg-rose-500/10 border-rose-500/30', ikon: XCircle }
  if (durum === 'gonderilmedi') return { etiket: 'Yüklenmedi', sinif: 'text-amber-300 bg-amber-500/10 border-amber-500/30', ikon: Clock }
  if (aySonucu?.paketSayisi > 0) return { etiket: `${aySonucu.paketSayisi} paket`, sinif: 'text-sky-300 bg-sky-500/10 border-sky-500/30', ikon: Database }
  if (durum === 'kontrol-edilmedi') return { etiket: 'Belirsiz', sinif: 'text-slate-300 bg-slate-500/10 border-slate-500/30', ikon: Info }
  return { etiket: '—', sinif: 'text-slate-500 border-transparent', ikon: null }
}

export default function EDefterGonderimListesi() {
  const { user, office } = useAuth()
  if (!user) return <Navigate to="/giris" replace />
  const yetkiler = office?.personel_yetkileri
  const yetkiKayitli = yetkiler && Object.keys(yetkiler).length > 0
  const yetkili = ['admin', 'super_admin'].includes(user.role) ||
    (user.role === 'personel' && (!yetkiKayitli || yetkiler['beyan-takip'] || yetkiler[sayfaYolu]))
  return yetkili ? <GonderimTablosu key={`${user.authUserId}:${office?.id ?? ''}`} /> : <Navigate to="/admin" replace />
}

function GonderimTablosu() {
  const { clients, loading, error, refresh } = useClients()
  const simdikiYil = new Date().getFullYear()
  const [yil, setYil] = useState(simdikiYil)
  const [arama, setArama] = useState('')
  const [periyotFiltresi, setPeriyotFiltresi] = useState('tum')
  const [secim, setSecim] = useState(new Set())
  const [aylar, setAylar] = useState([])
  const [sonuclar, setSonuclar] = useState({})
  const [kayitYukleniyor, setKayitYukleniyor] = useState(true)
  const [kayitHatasi, setKayitHatasi] = useState('')
  const [calisiyor, setCalisiyor] = useState(false)
  const [ilerleme, setIlerleme] = useState('')
  const [sorguHatasi, setSorguHatasi] = useState('')
  const [ozet, setOzet] = useState('')
  const [aktariliyor, setAktariliyor] = useState(false)
  const iptalRef = useRef(false)
  const mountedRef = useRef(true)
  const sonuclarRef = useRef({})
  const kaydirmaRef = useRef(null)
  const surukleRef = useRef({ aktif: false, baslaX: 0, baslaScroll: 0, hareket: 0 })
  const [surukleniyor, setSurukleniyor] = useState(false)
  const kayitZamanlayiciRef = useRef(null)
  const kayitZinciriRef = useRef(Promise.resolve())
  const ayAraligi = useMemo(() => edefterAyAraligi(aylar), [aylar])

  // Tabloyu fareyle tutup sağa/sola kaydırma (sürükle-kaydır).
  // Yalnızca fare için; dokunmatik cihazlarda tarayıcının kendi kaydırması kullanılır.
  const suruklemeBaslat = olay => {
    if (olay.pointerType !== 'mouse' || olay.button !== 0) return
    if (olay.target.closest('input, button, a, select, textarea, label')) return
    const kaydirici = kaydirmaRef.current
    if (!kaydirici) return
    surukleRef.current = { aktif: true, baslaX: olay.clientX, baslaScroll: kaydirici.scrollLeft, hareket: 0 }
    setSurukleniyor(true)
    kaydirici.setPointerCapture?.(olay.pointerId)
  }
  const suruklemeHareket = olay => {
    const durum = surukleRef.current
    if (!durum.aktif) return
    const kaydirici = kaydirmaRef.current
    if (!kaydirici) return
    const fark = olay.clientX - durum.baslaX
    durum.hareket = Math.max(durum.hareket, Math.abs(fark))
    kaydirici.scrollLeft = durum.baslaScroll - fark
  }
  const suruklemeBitir = olay => {
    const durum = surukleRef.current
    if (!durum.aktif) return
    durum.aktif = false
    setSurukleniyor(false)
    const kaydirici = kaydirmaRef.current
    if (kaydirici?.hasPointerCapture?.(olay.pointerId)) kaydirici.releasePointerCapture(olay.pointerId)
  }
  // Sürükleme sonrası oluşan tıklamanın satır seçimini değiştirmesini engelle.
  const suruklemeTiklamasi = olay => {
    if (surukleRef.current.hareket > 5) {
      olay.preventDefault()
      olay.stopPropagation()
      surukleRef.current.hareket = 0
    }
  }
  const liste = useMemo(() => (clients || [])
    .filter(musteri => musteri.id != null && edefterAktif(musteri, yil))
    .sort((sol, sag) => musteriAdi(sol).localeCompare(musteriAdi(sag), 'tr')), [clients, yil])
  const gorunenler = liste.filter(musteri => {
    const metin = `${musteriAdi(musteri)} ${musteri.vkn || ''} ${musteri.tc || ''}`.toLocaleLowerCase('tr')
    return metin.includes(arama.trim().toLocaleLowerCase('tr')) && (periyotFiltresi === 'tum' || edefterPeriyot(musteri, yil) === periyotFiltresi)
  })
  const gorunenlerSecili = gorunenler.length > 0 && gorunenler.every(musteri => secim.has(musteri.id))
  const seciliSayisi = liste.filter(musteri => secim.has(musteri.id)).length

  // Seçili yılın özet sayaçları
  const sayaclar = useMemo(() => {
    let sorgulanan = 0, gonderilen = 0, eksik = 0, hatali = 0
    for (const musteri of liste) {
      const sonuc = sonuclar[sonucAnahtari(musteri.id, yil)]
      if (!sonuc) continue
      if (sonuc.hata) { hatali += 1; continue }
      sorgulanan += 1
      for (const aySonucu of sonuc.sonuclar || []) {
        if (aySonucu.durum === 'gonderildi') gonderilen += 1
        else if (aySonucu.durum === 'gonderilmedi') eksik += 1
      }
    }
    return { sorgulanan, gonderilen, eksik, hatali }
  }, [liste, sonuclar, yil])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      iptalRef.current = true
      if (kayitZamanlayiciRef.current) clearTimeout(kayitZamanlayiciRef.current)
    }
  }, [])

  // Kayıtlı sonuçları yükle (sayfadan çıkıp dönünce kaybolmasın)
  useEffect(() => {
    let iptal = false
    ;(async () => {
      try {
        const ham = await getAppSetting(SONUC_ANAHTARI)
        if (iptal || !ham) return
        const veri = typeof ham === 'string' ? JSON.parse(ham) : ham
        if (veri && typeof veri === 'object') {
          sonuclarRef.current = veri
          setSonuclar(veri)
        }
      } catch (hata) {
        if (!iptal) setKayitHatasi('Kayıtlı sonuçlar okunamadı: ' + (hata?.message || 'bilinmeyen hata'))
      } finally {
        if (!iptal) setKayitYukleniyor(false)
      }
    })()
    return () => { iptal = true }
  }, [])

  const sonuclariKaliciKaydet = () => {
    const simdi = new Date().getFullYear()
    const temiz = {}
    for (const [anahtar, deger] of Object.entries(sonuclarRef.current)) {
      const kayitYili = Number(anahtar.split(':')[1])
      if (Number.isFinite(kayitYili) && kayitYili >= simdi - 2) temiz[anahtar] = deger
    }
    const veri = JSON.stringify(temiz)
    const islem = kayitZinciriRef.current.catch(() => {}).then(() => setAppSetting(SONUC_ANAHTARI, veri))
    kayitZinciriRef.current = islem
    return islem
  }

  const sonuclariKaydet = () => {
    if (kayitZamanlayiciRef.current) clearTimeout(kayitZamanlayiciRef.current)
    kayitZamanlayiciRef.current = setTimeout(() => {
      sonuclariKaliciKaydet().then(() => {
        if (mountedRef.current) setKayitHatasi('')
      }).catch(hata => {
        if (mountedRef.current) setKayitHatasi('Sonuçlar kaydedilemedi: ' + (hata?.message || 'bilinmeyen hata'))
      })
    }, 700)
  }

  const secimiDegistir = (musteriler, secili) => setSecim(onceki => {
    const yeni = new Set(onceki)
    for (const musteri of musteriler) {
      if (secili) yeni.add(musteri.id)
      else yeni.delete(musteri.id)
    }
    return yeni
  })

  const sonucuKaydet = (musteriId, sorguYili, sonuc) => {
    if (!mountedRef.current) return
    const yeni = { ...sonuclarRef.current, [sonucAnahtari(musteriId, sorguYili)]: sonuc }
    sonuclarRef.current = yeni
    setSonuclar(yeni)
    sonuclariKaydet()
  }

  const sonuclariTemizle = async () => {
    if (!confirm('Seçili yılın kayıtlı e-Defter sonuçları silinsin mi?')) return
    const kalan = {}
    for (const [anahtar, deger] of Object.entries(sonuclarRef.current)) {
      if (Number(anahtar.split(':')[1]) !== yil) kalan[anahtar] = deger
    }
    sonuclarRef.current = kalan
    setSonuclar(kalan)
    try {
      await setAppSetting(SONUC_ANAHTARI, JSON.stringify(kalan))
      setKayitHatasi('')
    } catch (hata) {
      setKayitHatasi('Temizleme kaydedilemedi: ' + (hata?.message || 'bilinmeyen hata'))
    }
  }

  // GİB'de "Gönderildi" görünen e-Defter dönemlerini Aylık Beyan Takip'te
  // "Yüklendi" olarak işaretler (clients.beyan_durumlari).
  // zorla=true: kullanıcının açık talebi olduğundan elle işaretlenen
  // "Hazır/Eksik" hücreler de GİB sonucuna göre "Yüklendi" yapılır.
  const beyanTakipeAktar = async (sessiz = false) => {
    if (aktariliyor) return null
    setAktariliyor(true)
    try {
      const sonuc = await edefterKontrolSonuclariniUygula({ zorla: true, yil })
      if (!sonuc?.ok) throw new Error(sonuc?.error || 'Aktarım başarısız')
      if (!sessiz) setOzet(sonuc.ayrinti || 'Aktarım tamamlandı.')
      return sonuc
    } catch (hata) {
      if (!sessiz) setSorguHatasi('Beyan takibe aktarılamadı: ' + (hata?.message || 'bilinmeyen hata'))
      return null
    } finally {
      setAktariliyor(false)
    }
  }

  const sorgula = async () => {
    const secilenler = liste.filter(musteri => secim.has(musteri.id))
    if (!secilenler.length || !ayAraligi.length || calisiyor) return
    const sorguYili = yil
    const sorguAylari = [...ayAraligi]
    iptalRef.current = false
    setCalisiyor(true)
    setSorguHatasi('')
    setOzet('')
    let tamamlanan = 0
    let hatali = 0
    let atlanan = 0
    const hataMesajlari = []
    // 2.8.389: GİB bazi mukelleflerde giris sonrasi "cep telefonu guncelleme"
    // uyarisini zorunlu tutuyor ve gecis yapilamiyor. Bu durumda o mukellef
    // ATLANIR; kalan mukelleflerin sorgusuna devam edilir.
    const atlanacakMi = mesaj => {
      const m = String(mesaj || '').toLocaleLowerCase('tr')
      return m.includes('cep telefonu') || m.includes('telefon-no-guncelle') || m.includes('telefon güncelleme') || m.includes('telefon guncelleme') || m.includes('geçişi tamamlanmadı') || m.includes('gecisi tamamlanmadi')
    }
    for (let indeks = 0; indeks < secilenler.length; indeks++) {
      if (iptalRef.current || !mountedRef.current) break
      const musteri = secilenler[indeks]
      const guvenliMusteri = {
        id: musteri.id,
        vkn: musteri.vkn || musteri.taxNo || '',
        taxNo: musteri.taxNo || '',
        tc: musteri.tc || '',
      }
      setIlerleme(`${indeks + 1}/${secilenler.length} · ${musteriKisaAdi(musteri)} · Dijital Vergi Dairesi girişi hazırlanıyor`)
      try {
        const giris = await musteriGirisBilgileriGetir(musteri.id)
        // Müşteri kartındaki "Kurum Erişimi → Portal Şifreleri → Dijital Vergi
        // Dairesi" alanları clients.dvs_username / clients.dvs_password olarak
        // tutulur; musteriGirisBilgileriGetir bunları dvs_username /
        // dvs_password anahtarlarıyla döndürür (kullaniciKodu/parola değil).
        const kullaniciKodu = String(
          giris?.dvs_username || giris?.kullaniciKodu || musteri.dvs_username || musteri.dvsUsername || ''
        ).trim()
        const parola = String(
          giris?.dvs_password || giris?.parola || musteri.dvs_password || musteri.dvsPassword || ''
        ).trim()
        if (!kullaniciKodu || !parola) {
          throw new Error('Dijital Vergi Dairesi kullanıcı adı veya parolası kayıtlı değil. Müşteri Yönetimi → bu müşteri → Kurum Erişimi → Portal Şifreleri → Dijital Vergi Dairesi bölümünden kaydedin.')
        }
        const isId = await edefterSorgusuBaslat({
          musteri: guvenliMusteri,
          musteriler: [guvenliMusteri],
          yil: sorguYili,
          aylar: sorguAylari,
          kullaniciKodu,
          parola,
        })
        const sonuc = await edefterSorgusuBekle(isId, {
          iptalKontrol: () => iptalRef.current,
          ilerleme: durum => {
            if (!mountedRef.current) return
            const adim = adimEtiketi[durum.adim] || 'Sorgu çalışıyor'
            setIlerleme(`${indeks + 1}/${secilenler.length} · ${musteriKisaAdi(musteri)} · ${adim}${Number.isFinite(durum.yuzde) ? ` (%${durum.yuzde})` : ''}`)
          },
        })
        if (sonuc.musteriId == null || !Array.isArray(sonuc.sonuclar)) throw new Error('VPS doğrulanmış bir paket sonucu döndürmedi.')
        sonucuKaydet(musteri.id, sorguYili, { ...sonuc, kaydedildi: new Date().toISOString() })
        tamamlanan += 1
        if (sonuc.durduruldu) break
      } catch (hata) {
        const mesaj = hata.message || 'Sorgu tamamlanamadı.'
        // Telefon uyarısı gibi "mükellefe özel" engeller batch'i DURDURMAZ.
        const atlandi = atlanacakMi(mesaj)
        if (atlandi) atlanan += 1
        else hatali += 1
        if (!atlandi && hataMesajlari.length < 3 && !hataMesajlari.includes(mesaj)) hataMesajlari.push(mesaj)
        sonucuKaydet(musteri.id, sorguYili, {
          musteriId: musteri.id,
          yil: sorguYili,
          hata: mesaj,
          atlandi,
          sonuclar: [],
          kaydedildi: new Date().toISOString(),
        })
        if (iptalRef.current) break
      }
    }
    if (mountedRef.current) {
      setCalisiyor(false)
      setIlerleme('')
      const ekler = [
        hatali ? `, ${hatali} mükellef tamamlanamadı` : '',
        atlanan ? `, ${atlanan} mükellef atlandı (telefon güncelleme uyarısı)` : '',
      ].join('')
      const temel = iptalRef.current
        ? `Sorgu durduruldu. ${tamamlanan} mükellef tamamlandı${ekler}.`
        : `${tamamlanan} mükellef sorgulandı${ekler}.`
      try {
        if (kayitZamanlayiciRef.current) clearTimeout(kayitZamanlayiciRef.current)
        await sonuclariKaliciKaydet()
      } catch (hata) {
        setKayitHatasi('Sonuçlar kaydedilemedi: ' + (hata?.message || 'bilinmeyen hata'))
        setOzet(`${temel} Kayıt başarısız; beyan takibe aktarılmadı.`)
        return
      }
      const aktarim = await beyanTakipeAktar(true)
      const aktarimNotu = !aktarim ? ' Beyan takibe aktarım doğrulanamadı.' : aktarim.ayrinti ? ` ${aktarim.ayrinti}` : ''
      setOzet((hataMesajlari.length ? `${temel} Hata: ${hataMesajlari.join(' | ')}` : temel) + aktarimNotu)
    }
  }

  const durdur = async () => {
    iptalRef.current = true
    setIlerleme('Sorgu durduruluyor…')
    try { await edefterSorgusuDurdur() } catch (hata) { setSorguHatasi(hata.message || 'Durdurma isteği gönderilemedi.') }
  }

  const aySec = (ayNo, secili) => setAylar(onceki => secili
    ? [...new Set([...onceki, ayNo])].sort((a, b) => a - b)
    : onceki.filter(deger => deger !== ayNo))

  const tumAylarSecili = aylar.length === 12

  return (
    <div className="min-h-full bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-[112rem] px-4 py-6 sm:px-6 lg:px-8">

        {/* ===== Başlık ===== */}
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-blue-700 shadow-lg shadow-blue-900/40">
              <ShieldCheck className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-white">e-Defter Kontrol</h1>
              <p className="mt-1 max-w-2xl text-sm text-slate-400">
                Mükelleflerin GİB e-Defter paket durumunu, kayıtlı Dijital Vergi Dairesi oturumuyla sunucu üzerinden sorgular.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={refresh}
              disabled={calisiyor}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${calisiyor ? 'animate-spin' : ''}`} />
              Listeyi yenile
            </button>
            <a
              href="https://edefter.gib.gov.tr/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-sky-700/50 bg-sky-500/10 px-3.5 py-2 text-sm font-medium text-sky-300 transition hover:bg-sky-500/20"
            >
              GİB e-Defter
            </a>
          </div>
        </header>

        {/* ===== Özet kartları ===== */}
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { ad: 'e-Defter mükellefi', deger: liste.length, ikon: Users, renk: 'from-slate-700/40 to-slate-800/40 border-slate-700/60 text-slate-200' },
            { ad: 'Sorgulanan', deger: sayaclar.sorgulanan, ikon: Database, renk: 'from-sky-500/15 to-sky-600/5 border-sky-600/30 text-sky-300' },
            { ad: 'Gönderilmiş dönem', deger: sayaclar.gonderilen, ikon: CheckCircle2, renk: 'from-emerald-500/15 to-emerald-600/5 border-emerald-600/30 text-emerald-300' },
            { ad: 'Yüklenmemiş dönem', deger: sayaclar.eksik, ikon: Clock, renk: 'from-amber-500/15 to-amber-600/5 border-amber-600/30 text-amber-300' },
          ].map(kart => (
            <div key={kart.ad} className={`rounded-2xl border bg-gradient-to-br p-4 ${kart.renk}`}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wide opacity-80">{kart.ad}</span>
                <kart.ikon className="h-4 w-4 opacity-70" />
              </div>
              <div className="mt-2 text-2xl font-bold tabular-nums">{kayitYukleniyor ? '—' : kart.deger}</div>
            </div>
          ))}
        </div>

        {/* ===== Filtreler ===== */}
        <section className="mt-6 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 backdrop-blur">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-400">Defter yılı</span>
              <div className="relative">
                <CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <select
                  value={yil}
                  disabled={calisiyor}
                  onChange={olay => { setYil(Number(olay.target.value)); setSecim(new Set()) }}
                  className="w-full appearance-none rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-9 pr-8 text-sm text-slate-100 outline-none transition focus:border-sky-500 disabled:opacity-50"
                >
                  {Array.from({ length: 11 }, (_, sira) => simdikiYil + 1 - sira).map(tekYil => <option key={tekYil}>{tekYil}</option>)}
                </select>
              </div>
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-400">Müşteri veya vergi numarası</span>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input
                  value={arama}
                  onChange={olay => setArama(olay.target.value)}
                  placeholder="Ünvan, VKN veya TCKN ile ara…"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-9 pr-3 text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-sky-500"
                />
              </div>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-slate-400">Periyot</span>
              <select
                value={periyotFiltresi}
                onChange={olay => setPeriyotFiltresi(olay.target.value)}
                className="w-full appearance-none rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 outline-none transition focus:border-sky-500"
              >
                <option value="tum">Tümü</option>
                <option value="aylik">Aylık</option>
                <option value="3aylik">3 aylık</option>
                <option value="belirsiz">Belirsiz</option>
              </select>
            </label>
          </div>

          {/* Ay seçimi */}
          <div className="mt-4 border-t border-slate-800 pt-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium uppercase tracking-wide text-slate-400">İşlenecek aylar</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={calisiyor}
                  onClick={() => setAylar(tumAylarSecili ? [] : Array.from({ length: 12 }, (_, i) => i + 1))}
                  className="rounded-lg px-2.5 py-1 text-xs font-medium text-sky-300 transition hover:bg-sky-500/10 disabled:opacity-50"
                >
                  {tumAylarSecili ? 'Tümünü kaldır' : 'Tümünü seç'}
                </button>
                <span className="text-xs text-slate-500">
                  {ayAraligi.length ? `${yil}: ${EDEFTER_AYLAR[ayAraligi[0] - 1]} – ${EDEFTER_AYLAR[ayAraligi[ayAraligi.length - 1] - 1]}` : 'Ay seçilmedi'}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {EDEFTER_AYLAR.map((ay, indeks) => {
                const secili = aylar.includes(indeks + 1)
                return (
                  <button
                    key={ay}
                    type="button"
                    disabled={calisiyor}
                    onClick={() => aySec(indeks + 1, !secili)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                      secili
                        ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
                        : 'border-slate-700 bg-slate-950 text-slate-400 hover:border-slate-600 hover:text-slate-200'
                    }`}
                  >
                    {ay}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Aksiyonlar */}
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-4">
            <button
              type="button"
              disabled={!seciliSayisi || !ayAraligi.length || calisiyor}
              onClick={sorgula}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-600 to-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-900/30 transition hover:from-sky-500 hover:to-blue-600 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {calisiyor ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              Seçilenleri GİB’de sorgula
            </button>
            {calisiyor && (
              <button
                type="button"
                onClick={durdur}
                className="inline-flex items-center gap-2 rounded-xl border border-rose-600/50 bg-rose-600/15 px-4 py-2.5 text-sm font-semibold text-rose-300 transition hover:bg-rose-600/25"
              >
                <Square className="h-4 w-4" /> Durdur
              </button>
            )}
            <button
              type="button"
              disabled={calisiyor}
              onClick={() => secimiDegistir(gorunenler, !gorunenlerSecili)}
              className="rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50"
            >
              {gorunenlerSecili ? 'Görünen seçimi kaldır' : 'Görünenleri seç'}
            </button>
            <button
              type="button"
              disabled={!seciliSayisi || calisiyor}
              onClick={() => setSecim(new Set())}
              className="rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm font-medium text-slate-200 transition hover:border-slate-600 hover:bg-slate-800 disabled:opacity-50"
            >
              Seçimi temizle
            </button>
            <div className="ml-auto flex items-center gap-3">
              <span className="text-sm text-slate-400">
                {ilerleme || `${seciliSayisi} mükellef seçili · ${ayAraligi.length} ay`}
              </span>
              <button
                type="button"
                disabled={calisiyor || kayitYukleniyor || aktariliyor}
                onClick={() => beyanTakipeAktar(false)}
                title="Seçili yılda GİB'de 'Gönderildi' görünen e-Defter dönemlerini Aylık Beyan Takip'te 'Yüklendi' olarak işaretler (elle girilen Hazır/Eksik işaretleri de GİB sonucuna göre güncellenir)"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-50"
              >
                {aktariliyor ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                {aktariliyor ? 'Aktarılıyor…' : 'Beyan takibe aktar'}
              </button>
              <button
                type="button"
                disabled={calisiyor}
                onClick={sonuclariTemizle}
                title="Bu yılın kayıtlı sonuçlarını sil"
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" /> Kayıtları sil
              </button>
            </div>
          </div>
        </section>

        {/* ===== Uyarılar ===== */}
        {ozet && (
          <div role="status" className="mt-4 flex items-start gap-3 rounded-xl border border-sky-700/40 bg-sky-500/10 p-3.5 text-sm text-sky-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{ozet}</span>
          </div>
        )}
        {sorguHatasi && (
          <div role="alert" className="mt-4 flex items-start gap-3 rounded-xl border border-rose-700/40 bg-rose-500/10 p-3.5 text-sm text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{sorguHatasi}</span>
          </div>
        )}
        {kayitHatasi && (
          <div role="alert" className="mt-4 flex items-start gap-3 rounded-xl border border-amber-700/40 bg-amber-500/10 p-3.5 text-sm text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{kayitHatasi}</span>
          </div>
        )}

        {/* ===== Tablo ===== */}
        {loading || kayitYukleniyor ? (
          <div className="mt-6 flex items-center justify-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-12 text-sm text-slate-400">
            <Loader2 className="h-5 w-5 animate-spin text-sky-400" />
            {loading ? 'Müşteriler yükleniyor…' : 'Kayıtlı sonuçlar yükleniyor…'}
          </div>
        ) : error ? (
          <div role="alert" className="mt-6 rounded-2xl border border-rose-700/40 bg-rose-500/10 p-6 text-sm text-rose-200">
            {error}
          </div>
        ) : !gorunenler.length ? (
          <div className="mt-6 rounded-2xl border border-slate-800 bg-slate-900/60 p-12 text-center">
            <Users className="mx-auto h-8 w-8 text-slate-600" />
            <p className="mt-3 text-sm text-slate-400">
              {liste.length ? 'Filtrelere uyan mükellef yok.' : `${yil} yılı için e-Defter aktif mükellef bulunamadı.`}
            </p>
          </div>
        ) : (
          <div className="mt-6 overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60">
            <div
              ref={kaydirmaRef}
              onPointerDown={suruklemeBaslat}
              onPointerMove={suruklemeHareket}
              onPointerUp={suruklemeBitir}
              onPointerCancel={suruklemeBitir}
              onPointerLeave={suruklemeBitir}
              onClickCapture={suruklemeTiklamasi}
              className={`overflow-x-auto ${surukleniyor ? 'cursor-grabbing select-none' : 'cursor-grab'}`}
            >
              <table className="w-full min-w-max border-separate border-spacing-0 text-left text-sm">
                <thead className="sticky top-0 z-10 bg-slate-900/95 backdrop-blur">
                  <tr>
                    <th scope="col" className="sticky left-0 z-30 w-56 min-w-[14rem] max-w-[14rem] border-b border-r border-slate-800 bg-slate-900 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-400">Mükellef</th>
                    <th scope="col" className="sticky left-[14rem] z-30 w-24 min-w-[6rem] border-b border-r border-slate-800 bg-slate-900 px-3 py-3 text-xs font-semibold uppercase tracking-wide text-slate-400 shadow-[6px_0_10px_-6px_rgba(0,0,0,0.75)]">Periyot</th>
                    {EDEFTER_AYLAR.map(ay => (
                      <th scope="col" key={ay} className="border-b border-slate-800 px-2 py-3 text-center text-xs font-semibold uppercase tracking-wide text-slate-400">{ay.slice(0, 3)}</th>
                    ))}
                    <th scope="col" className="border-b border-slate-800 px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-400">Son sorgu</th>
                  </tr>
                </thead>
                <tbody>
                  {gorunenler.map((musteri, sira) => {
                    const sonuc = sonuclar[sonucAnahtari(musteri.id, yil)]
                    const periyot = sonuc?.tercih || edefterPeriyot(musteri, yil)
                    const secili = secim.has(musteri.id)
                    return (
                      <tr
                        key={musteri.id}
                        className={`group transition ${secili ? 'bg-sky-500/5' : sira % 2 ? 'bg-slate-900/30' : ''} hover:bg-slate-800/40`}
                      >
                        <th scope="row" className={`sticky left-0 z-20 w-56 min-w-[14rem] max-w-[14rem] border-b border-r border-slate-800/60 px-4 py-2.5 font-medium ${secili ? 'bg-sky-950' : 'bg-slate-900'} group-hover:bg-slate-800`}>
                          <label className="flex cursor-pointer items-center gap-3">
                            <input
                              type="checkbox"
                              disabled={calisiyor}
                              checked={secili}
                              onChange={olay => secimiDegistir([musteri], olay.target.checked)}
                              className="h-4 w-4 shrink-0 rounded border-slate-600 bg-slate-950 text-sky-500 focus:ring-sky-500 focus:ring-offset-slate-900"
                            />
                            <span className="min-w-0">
                              <span className="block truncate text-slate-100" title={musteriAdi(musteri)}>{musteriKisaAdi(musteri)}<EimzaMusavirYildizi client={musteri} /></span>
                              <span className="flex items-center gap-1.5 font-mono text-[11px] text-slate-500">
                                {kimlikNo(musteri)}
                                {sonuc?.atlandi && (
                                  <span
                                    title={sonuc.hata || 'Telefon güncelleme uyarısı nedeniyle atlandı'}
                                    className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-sans text-[10px] font-medium text-amber-300"
                                  >
                                    <AlertTriangle className="h-2.5 w-2.5" /> Atlandı
                                  </span>
                                )}
                              </span>
                            </span>
                          </label>
                        </th>
                        <td className={`sticky left-[14rem] z-20 w-24 min-w-[6rem] border-b border-r border-slate-800/60 px-3 py-2.5 shadow-[6px_0_10px_-6px_rgba(0,0,0,0.75)] ${secili ? 'bg-sky-950' : 'bg-slate-900'} group-hover:bg-slate-800`}>
                          <span className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                            periyot === '3aylik'
                              ? 'border-violet-500/30 bg-violet-500/10 text-violet-300'
                              : periyot === 'aylik'
                                ? 'border-slate-600/50 bg-slate-700/30 text-slate-300'
                                : 'border-slate-700 bg-slate-800/40 text-slate-500'
                          }`}>
                            {periyot === '3aylik' ? '3 aylık' : periyot === 'aylik' ? 'Aylık' : 'Belirsiz'}
                          </span>
                        </td>
                        {EDEFTER_AYLAR.map((ay, indeks) => {
                          const aySonucu = sonuc?.sonuclar?.find(deger => deger.ay === indeks + 1)
                          const durum = ayDurumu(sonuc, aySonucu)
                          const Ikon = durum.ikon
                          const seciliAy = ayAraligi.includes(indeks + 1)
                          const detay = sonuc?.hata || aySonucu?.aciklama || ''
                          return (
                            <td key={ay} className={`border-b border-slate-800/60 px-1.5 py-2.5 text-center ${seciliAy ? 'bg-sky-500/[0.07]' : ''}`}>
                              <span
                                title={`${ay} ${yil}${detay ? ` — ${detay}` : ''}`}
                                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-1 text-[11px] font-medium ${durum.sinif}`}
                              >
                                {Ikon && <Ikon className="h-3 w-3 shrink-0" />}
                                {durum.etiket}
                              </span>
                              <span className="mt-0.5 block text-[10px] text-slate-600">{edefterDonemEtiketi(periyot, indeks + 1)}</span>
                            </td>
                          )
                        })}
                        <td className="whitespace-nowrap border-b border-slate-800/60 px-4 py-2.5 text-right text-[11px] text-slate-500">
                          {sonuc?.kaydedildi ? trTarih(sonuc.kaydedildi) : '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ===== Bilgi notu ===== */}
        <div className="mt-4 flex items-start gap-3 rounded-xl border border-slate-800 bg-slate-900/40 p-3.5 text-xs leading-relaxed text-slate-400">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          <span>
            Sorgulama, VPS üzerinde mükellefin Dijital Vergi Dairesi oturumuyla yapılır ve sonuçlar kaydedilir; sayfadan ayrılıp döndüğünüzde korunur.
            “Yüklenmedi”, GİB yanıtında o dönem için hiç paket bulunmadığı anlamına gelir. “Belirsiz” ise paket listelendiği halde son durumun kesinleşmediğini gösterir;
            paket listelenmesi, dönemin tüm defter ve beratlarının eksiksiz olduğunu tek başına kanıtlamaz.
          </span>
        </div>
      </div>
    </div>
  )
}
