import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, Building2, CheckCircle2, Download, Eye, FileText, Loader2,
  Mail, MessageCircle, Plus, RefreshCw, Send, ShieldCheck, Square, Trash2, X,
} from 'lucide-react'
import { sgkIsyerleriniGetir } from '../utils/sgkIsyerleri'
import {
  borcuYokBelgeKaydet, borcuYokIsiDurdur, borcuYokTalebiGuncelle, borcuYokTalebiKaydet, borcuYokTalepleriGetir,
  borcuYokTalebiSil,
  dvsDilekceIndir, dvsDilekceListele, dvsDilekceTalepEt, sgkBorcuYokIndir,
} from '../services/borcuYokService'
import { sendDocumentViaWhatsAppChannel, sendEmail } from '../services/whatsappService'

const SGK_ISLEMLER = [
  'İhalelere Katılmak İçin',
  'İhale Konusu Olmayan Türkiye Geneli',
  'İhale Konusu Olmayan Tek İşyeri',
  "KOSGEB'e Verilmek Üzere",
  "TÜBİTAK'a Verilmek Üzere",
  "Hazine ve Maliye Bakanlığı'na Verilmek Üzere",
  'Sanayi ve Teknoloji Bakanlığı\u2019na Verilmek Üzere',
  'Kredi Garanti Fonuna Verilmek Üzere',
  'E-Borcu Yoktur Belgesi Kontrol',
]
const SGK_DOKUM_TIPLERI = ['Barkodlu/Barkodsuz Döküm', 'Barkodlu', 'Barkodsuz']

const KURUMLAR = [
  'Kredi Garanti Fonu',
  'İlgili Belediye Başkanlığına',
  "KOSGEB'e",
  "Tarım ve Orman Bakanlığı'na",
  'Çevre, Şehircilik ve İklim Değişikliği Bakanlığına',
  'Emniyet Genel Müdürlüğüne',
  'Çalışma ve Sosyal Güvenlik Bakanlığına',
  'Enerji ve Tabii Kaynaklar Bakanlığına',
  'Diğer Kurum Kuruluşlara',
]
const TALEP_NEDENLERI = [
  'Kamu İhale Mevzuatı/İhaleye girmek için',
  '6183/22-A/Kamu kurum ve kuruluşlarından ödeme alabilmek için',
  'Diğer',
]
const ISYERI_TURLERI = ['Merkez', 'Şube']

const VARSAYILAN_EPOSTA = 'koraycilekci@gmail.com'
// VPS otomasyonu telefon güncelleme ekranına takıldığında hatayı bu işaretle
// döndürür; bu durumda kırmızı hata değil, "atlandı" uyarısı gösterilir.
const TELEFON_MARKER = '[telefon-guncelleme] '
const SEKMELER = [
  { id: 'sgk', baslik: 'SGK Borcu Yok' },
  { id: 'vergi', baslik: 'Vergi Borcu Yok' },
  { id: 'mukellefiyet', baslik: 'Mükellefiyet Yazısı' },
]

const tarihYaz = deger => {
  if (!deger) return '—'
  try { return new Date(deger).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) }
  catch { return '—' }
}
const bugunIso = () => new Date().toISOString().slice(0, 10)
const isoBenzeriYerel = metin => {
  const m = /(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})(?:[ T](\d{1,2}):(\d{2}))?/.exec(String(metin || ''))
  if (!m) return null
  const [, g, a, y, sa, dk] = m
  const d = new Date(Number(y), Number(a) - 1, Number(g), Number(sa || 0), Number(dk || 0))
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}
const musteriAdi = c => c?.company || c?.name || c?.shortName || 'Müşteri'
const kimlikNo = c => c?.vkn || c?.taxNo || c?.tc || ''

// base64 PDF'i tarayıcıda görüntülenebilir/indirilebilir adrese çevirir
// (talep geçmişi tablosu yokken arşive yazılamadığında kullanılır).
const base64Adres = base64 => {
  try {
    const ikili = atob(String(base64 || ''))
    const baytlar = new Uint8Array(ikili.length)
    for (let i = 0; i < ikili.length; i++) baytlar[i] = ikili.charCodeAt(i)
    return URL.createObjectURL(new Blob([baytlar], { type: 'application/pdf' }))
  } catch { return '' }
}

// Talep geçmişi tablosu henüz kurulmamış olabilir. Bu durumda işlem
// engellenmez: belge yine alınır, yalnızca geçmiş kaydı tutulmaz.
const tabloYok = mesaj => /borcu_yok_talepleri|schema cache|does not exist|relation/i.test(String(mesaj || ''))

async function talebiKaydetGuvenli(kayit) {
  try {
    return await borcuYokTalebiKaydet(kayit)
  } catch (hata) {
    if (!tabloYok(hata?.message)) throw hata
    return { id: null, ...kayit, _kayitYok: true }
  }
}

async function talebiGuncelleGuvenli(id, alanlar) {
  if (!id) return null
  try { return await borcuYokTalebiGuncelle(id, alanlar) }
  catch (hata) { if (!tabloYok(hata?.message)) throw hata; return null }
}

export default function BorcuYokIcerik({ clientId, client, baslangicSekme = 'sgk', sadeceSekme = null }) {
  const [sekme, setSekme] = useState(baslangicSekme)
  const [talepler, setTalepler] = useState([])
  const [yukleniyor, setYukleniyor] = useState(true)
  const [hata, setHata] = useState('')
  const [uyari, setUyari] = useState('')
  const [bilgi, setBilgi] = useState('')
  const [islemde, setIslemde] = useState(false)
  const [durduruluyor, setDurduruluyor] = useState(false)
  const durdurRef = useRef(false)
  const [izleyici, setIzleyici] = useState(null)
  const [gonderim, setGonderim] = useState(null)

  // "Durdur": yerel bekleme döngüsünü keser ve VPS'e durdurma bayrağı gönderir
  // (SGK/DVS otomasyonu her adımda bu bayrağı kontrol eder).
  const islemiDurdur = async () => {
    durdurRef.current = true
    setDurduruluyor(true)
    setBilgi('Durdurma isteği gönderiliyor…')
    const sonuc = await borcuYokIsiDurdur()
    if (!sonuc.ok) {
      setUyari(sonuc.hata || 'Durdurma isteği gönderilemedi; işlem kısa süre sonra kendiliğinden bitebilir.')
    }
  }
  const iptalKontrol = () => durdurRef.current

  useEffect(() => { setSekme(sadeceSekme || baslangicSekme) }, [sadeceSekme, baslangicSekme])

  const isyerleri = useMemo(() => sgkIsyerleriniGetir(client || {}), [client])
  const [sgkForm, setSgkForm] = useState({ isyeriKodu: '', islem: SGK_ISLEMLER[0], dokumTipi: SGK_DOKUM_TIPLERI[0] })
  useEffect(() => {
    setSgkForm(onceki => ({ ...onceki, isyeriKodu: isyerleri[0]?.isyeriKodu || '' }))
  }, [isyerleri])

  const [dilekceForm, setDilekceForm] = useState(null)

  const yukle = async () => {
    if (!clientId) { setYukleniyor(false); return }
    setYukleniyor(true)
    setHata('')
    try {
      let liste = await borcuYokTalepleriGetir(clientId)
      // Yarım kalan SGK indirmeleri: sayfa kapatıldığında istemci akışı kopar,
      // hata VPS'e düşse bile satır "bekliyor"da kalır. 10 dakikadan eski
      // bekleyen SGK talepleri hata olarak işaretlenir (yeniden denenebilir).
      // (DVS dilekçe talepleri asenkron yanıt beklediği için bu kurala girmez.)
      const eskiBekleyenler = liste.filter(t =>
        t.tur === 'sgk_borcu_yok' && t.durum === 'bekliyor' &&
        Date.now() - Date.parse(t.updated_at || t.created_at || 0) > 10 * 60 * 1000)
      if (eskiBekleyenler.length) {
        const hataMetni = 'İşlem tamamlanamadı (tarayıcı kapatıldı veya bağlantı koptu). Tekrar deneyin.'
        for (const t of eskiBekleyenler) {
          try { await borcuYokTalebiGuncelle(t.id, { durum: 'hata', hata: hataMetni }) } catch { /* yoksay */ }
        }
        const eskiIdler = new Set(eskiBekleyenler.map(t => t.id))
        liste = liste.map(t => eskiIdler.has(t.id) ? { ...t, durum: 'hata', hata: hataMetni } : t)
      }
      setTalepler(liste)
    }
    catch (e) {
      const mesaj = e.message || 'Talepler alınamadı.'
      if (tabloYok(mesaj)) {
        // Tablo kurulmamış: işlemleri engelleme, yalnızca bilgi ver.
        setTalepler([])
        setBilgi('Talep geçmişi tablosu (borcu_yok_talepleri) henüz kurulmadı. Belgeler alınabilir; geçmiş listesi boş kalır.')
      } else {
        setHata(mesaj)
      }
    }
    finally { setYukleniyor(false) }
  }
  useEffect(() => { void yukle() }, [clientId])

  // 2.8.486: Cevap bekleyen DVS dilekçesi (Vergi Borcu Yok / Mükellefiyet)
  // varken sayfa açıkken 10 dakikada bir kayıtlar yeniden okunur. Arka planda
  // VPS yardımcısı DVS'ye bağlanıp durumu günceller ve cevap gelince bildirim
  // oluşturur; burada yalnız liste tazelenir.
  const bekleyenDilekceVar = talepler.some(t =>
    t.durum === 'bekliyor' && (t.tur === 'vergi_borcu_yok' || t.tur === 'mukellefiyet'))
  useEffect(() => {
    if (!clientId || !bekleyenDilekceVar) return undefined
    const zamanlayici = setInterval(() => { void yukle() }, 10 * 60 * 1000)
    return () => clearInterval(zamanlayici)
  }, [clientId, bekleyenDilekceVar])

  const gorunurSekmeler = sadeceSekme ? SEKMELER.filter(s => s.id === sadeceSekme) : SEKMELER
  const sekmeTalepleri = tur => talepler.filter(t => t.tur === tur)

  // Hata mesajını sınıflandırır: telefon güncelleme engeli ise "atlandı"
  // uyarısına çevirir (akış devam eder), diğerleri kırmızı hata olarak kalır.
  const hataIsle = (hataNesnesi, talep) => {
    const ham = hataNesnesi?.message || 'İşlem tamamlanamadı.'
    // Kullanıcı "Durdur"a bastıysa bu bir hata değil: bilgi olarak göster,
    // kaydı "atlandı" işaretle (DB kısıtı: bekliyor/cevaplandi/hata/atlandi).
    if (/durduruldu/i.test(ham)) {
      const metin = 'İşlem kullanıcı tarafından durduruldu.'
      setBilgi(metin)
      if (talep?.id) {
        talebiGuncelleGuvenli(talep.id, { durum: 'atlandi', hata: metin }).catch(() => {})
        setTalepler(onceki => onceki.map(t => t.id === talep.id ? { ...t, durum: 'atlandi', hata: metin } : t))
      }
      return
    }
    if (ham.startsWith(TELEFON_MARKER)) {
      const temiz = ham.slice(TELEFON_MARKER.length).trim()
      setUyari(temiz || 'Telefon güncelleme uyarısı nedeniyle atlandı.')
      if (talep?.id) {
        talebiGuncelleGuvenli(talep.id, { durum: 'atlandi', hata: temiz }).catch(() => {})
        setTalepler(onceki => onceki.map(t => t.id === talep.id ? { ...t, durum: 'atlandi', hata: temiz } : t))
      }
      return
    }
    setHata(ham)
    if (talep?.id) {
      talebiGuncelleGuvenli(talep.id, { durum: 'hata', hata: ham }).catch(() => {})
      setTalepler(onceki => onceki.map(t => t.id === talep.id ? { ...t, durum: 'hata', hata: ham } : t))
    }
  }

  // ---- SGK e-Borcu Yoktur ----
  const sgkBelgeOlustur = async () => {
    if (!clientId) return
    durdurRef.current = false
    setDurduruluyor(false)
    setHata(''); setBilgi(''); setUyari(''); setIslemde(true)
    let talep
    try {
      talep = await talebiKaydetGuvenli({
        client_id: clientId,
        tur: 'sgk_borcu_yok',
        durum: 'bekliyor',
        isyeri_kodu: sgkForm.isyeriKodu || null,
        isyeri_adi: isyerleri.find(i => i.isyeriKodu === sgkForm.isyeriKodu)?.kisaAd || null,
        islem: sgkForm.islem,
        dokum_tipi: sgkForm.dokumTipi,
        veri: { ekran: 'sgk' },
      })
      setTalepler(onceki => [talep, ...onceki])
      const sonuc = await sgkBorcuYokIndir({ clientId, ...sgkForm }, { iptalKontrol })
      // "E-Borcu Yoktur Belgesi Kontrol" işlemi PDF üretmez; yalnızca sorgu
      // ekranı açılır. Bu durumda base64 yerine açıklama metni döner.
      if (!sonuc?.base64 && sonuc?.metin) {
        setBilgi('Belge kontrol ekranı açıldı. Barkod numarasını DVS/SGK ekranından sorgulayabilirsiniz.')
        if (talep?.id) {
          talebiGuncelleGuvenli(talep.id, { durum: 'cevaplandi', hata: null }).catch(() => {})
          setTalepler(onceki => onceki.map(t => t.id === talep.id ? { ...t, durum: 'cevaplandi' } : t))
        }
        return
      }
      if (!sonuc?.base64) throw new Error(sonuc?.error || 'SGK belgesi indirilemedi.')
      const dosyaAdi = sonuc.dosyaAdi || `SGK_Borcu_Yok_${bugunIso()}.pdf`
      if (!talep.id) {
        // Geçmiş tablosu yok: belgeyi doğrudan göster/indir.
        const adres = base64Adres(sonuc.base64)
        setBilgi('SGK e-Borcu Yoktur belgesi oluşturuldu. (Talep geçmişi tablosu kurulmadığı için kayıt tutulmadı.)')
        setIzleyici({ file_url: adres, dosya_adi: dosyaAdi, gecici: true })
        return
      }
      const kayit = await borcuYokBelgeKaydet({
        clientId,
        talepId: talep.id,
        pdfBase64: sonuc.base64,
        dosyaAdi,
      })
      setTalepler(onceki => onceki.map(t => t.id === talep.id ? { ...t, durum: 'cevaplandi', file_url: kayit.file_url, dosya_adi: kayit.dosya_adi } : t))
      setBilgi('SGK e-Borcu Yoktur belgesi oluşturuldu.')
      setIzleyici({ file_url: kayit.file_url, dosya_adi: kayit.dosya_adi })
    } catch (e) {
      hataIsle(e, talep)
    } finally { setIslemde(false); setDurduruluyor(false) }
  }

  // ---- DVS dilekçe talebi ----
  const dilekceAc = tur => {
    setHata(''); setBilgi(''); setUyari('')
    setDilekceForm({
      tur,
      // Mükellefiyet yazısında DVS yalnızca işyeri türü + VKN + e-posta ister.
      isyeriTuru: 'Merkez',
      kurum: KURUMLAR[0],
      talepNedeni: TALEP_NEDENLERI[0],
      eposta: client?.email || VARSAYILAN_EPOSTA,
    })
  }

  const dilekceOlustur = async () => {
    if (!dilekceForm) return
    const { tur, kurum, talepNedeni, eposta, isyeriTuru } = dilekceForm
    durdurRef.current = false
    setDurduruluyor(false)
    setHata(''); setBilgi(''); setUyari(''); setIslemde(true)
    let talep
    try {
      talep = await talebiKaydetGuvenli({
        client_id: clientId,
        tur,
        durum: 'bekliyor',
        kurum: tur === 'mukellefiyet' ? null : kurum,
        talep_nedeni: tur === 'mukellefiyet' ? null : talepNedeni,
        isyeri_turu: tur === 'mukellefiyet' ? isyeriTuru : null,
        bildirim_eposta: eposta,
        veri: { ekran: tur },
      })
      setTalepler(onceki => [talep, ...onceki])
      await dvsDilekceTalepEt({
        clientId, tur, bildirimEposta: eposta,
        kurum: tur === 'mukellefiyet' ? '' : kurum,
        talepNedeni: tur === 'mukellefiyet' ? '' : talepNedeni,
        isyeriTuru: tur === 'mukellefiyet' ? isyeriTuru : '',
      }, { iptalKontrol })
      setDilekceForm(null)
      setBilgi(tur === 'mukellefiyet'
        ? 'Mükellefiyet yazısı talebiniz oluşturuldu. Belge, belirttiğiniz e-posta adresine en kısa sürede gönderilecektir.'
        : 'Borç durum yazısı talebiniz oluşturuldu. Belge, belirttiğiniz e-posta adresine en kısa sürede gönderilecektir.')
    } catch (e) {
      hataIsle(e, talep)
    } finally { setIslemde(false); setDurduruluyor(false) }
  }

  // ---- DVS listeyi yenile ----
  const listeyiYenile = async () => {
    durdurRef.current = false
    setDurduruluyor(false)
    setHata(''); setBilgi(''); setUyari(''); setIslemde(true)
    try {
      const sonuc = await dvsDilekceListele({ clientId }, { iptalKontrol })
      const satirlar = Array.isArray(sonuc?.satirlar) ? sonuc.satirlar : []
      // DVS'den gelen cevapları, aynı dilekçe adı + onay tarihiyle eşleşen
      // yerel taleplere işle; eşleşmeyenleri yeni kayıt olarak ekle.
      let yerel = []
      try { yerel = await borcuYokTalepleriGetir(clientId) }
      catch (e) { if (!tabloYok(e?.message)) throw e }
      for (const satir of satirlar) {
        const iso = satir.onayTarihi ? (isoBenzeriYerel(satir.onayTarihi) || satir.onayTarihi) : null
        const eslesen = yerel.find(t =>
          (t.dilekce_adi || '').toLocaleLowerCase('tr') === String(satir.dilekceAdi || '').toLocaleLowerCase('tr') &&
          t.tur !== 'sgk_borcu_yok' &&
          (!iso || !t.onay_tarihi || new Date(t.onay_tarihi).toDateString() === new Date(iso).toDateString())
        )
        const alanlar = {
          dilekce_adi: satir.dilekceAdi || null,
          onay_tarihi: iso ? new Date(iso).toISOString() : null,
          cevap_eposta: satir.eposta || null,
          durum: /cevapland/i.test(satir.durum || '') ? 'cevaplandi' : 'bekliyor',
          veri: { dvsSatir: satir },
        }
        if (eslesen) {
          await talebiGuncelleGuvenli(eslesen.id, alanlar)
          Object.assign(eslesen, alanlar)
        } else if (satir.dilekceAdi) {
          const yeni = await talebiKaydetGuvenli({
            client_id: clientId,
            tur: /mükellefiyet/i.test(satir.dilekceAdi) ? 'mukellefiyet' : 'vergi_borcu_yok',
            ...alanlar,
          })
          yerel.push(yeni)
        }
      }
      await yukle()
      setBilgi(satirlar.length ? `${satirlar.length} dilekçe kaydı güncellendi.` : 'Güncel dilekçe kaydı bulunamadı.')
    } catch (e) { hataIsle(e) }
    finally { setIslemde(false); setDurduruluyor(false) }
  }

  // ---- DVS belgeyi görüntüle/indir ----
  const belgeyiGetir = async talep => {
    durdurRef.current = false
    setDurduruluyor(false)
    setHata(''); setBilgi(''); setUyari(''); setIslemde(true)
    try {
      const sonuc = await dvsDilekceIndir({
        clientId,
        satir: { dilekceAdi: talep.dilekce_adi, onayTarihi: talep.onay_tarihi },
      })
      if (!sonuc?.base64) throw new Error('Belge indirilemedi.')
      const dosyaAdi = sonuc.dosyaAdi || `${talep.dilekce_adi || 'Belge'}_${bugunIso()}.pdf`
      if (!talep.id) {
        setBilgi('Belge indirildi. (Talep geçmişi tablosu kurulmadığı için kayıt tutulmadı.)')
        setIzleyici({ file_url: base64Adres(sonuc.base64), dosya_adi: dosyaAdi, gecici: true })
        return
      }
      const kayit = await borcuYokBelgeKaydet({
        clientId,
        talepId: talep.id,
        pdfBase64: sonuc.base64,
        dosyaAdi,
      })
      setTalepler(onceki => onceki.map(t => t.id === talep.id ? { ...t, durum: 'cevaplandi', file_url: kayit.file_url, dosya_adi: kayit.dosya_adi } : t))
      setIzleyici({ file_url: kayit.file_url, dosya_adi: kayit.dosya_adi })
    } catch (e) {
      // 2.8.485: Cevaplanmamış dilekçe için DVS "Uyarı! Dilekçe Durum
      // Cevaplanmadı !" PDF'i döndürüyordu; bu belge kaydedilip talep yanlışlıkla
      // "Cevaplandı" işaretleniyordu. Artık VPS cevaplanmamış satırı indirmiyor,
      // burada hata durumu değil bilgi olarak gösterilir ve satır "Cevap Bekliyor" kalır.
      const mesaj = String(e?.message || '')
      if (/henüz cevaplanmadı|cevap bekliyor|değerlendiriliyor/i.test(mesaj)) {
        setBilgi(mesaj.replace(/^DVS:\s*/i, ''))
        if (talep?.id) {
          talebiGuncelleGuvenli(talep.id, { durum: 'bekliyor', hata: null }).catch(() => {})
          setTalepler(onceki => onceki.map(t => t.id === talep.id ? { ...t, durum: 'bekliyor', hata: null } : t))
        }
        return
      }
      hataIsle(e, talep)
    }
    finally { setIslemde(false); setDurduruluyor(false) }
  }

  // ---- Kaydı sil (İşlemler > Sil) ----
  const talebiSil = async talep => {
    if (!talep?.id) return
    if (!window.confirm('Bu kayıt kalıcı olarak silinsin mi?')) return
    setHata(''); setBilgi(''); setUyari(''); setIslemde(true)
    try {
      await borcuYokTalebiSil(talep.id)
      setTalepler(onceki => onceki.filter(t => t.id !== talep.id))
      setBilgi('Kayıt silindi.')
    } catch (e) {
      setHata(e.message || 'Kayıt silinemedi.')
    } finally { setIslemde(false) }
  }

  if (!clientId) {
    return <div className="rounded-2xl border border-blue-700/30 bg-blue-900/30 p-6 text-sm text-blue-200">Belge almak için önce bir müşteri seçin.</div>
  }

  return (
    <div className="space-y-4">
      {gorunurSekmeler.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {gorunurSekmeler.map(s => (
            <button key={s.id} type="button" onClick={() => { setSekme(s.id); setHata(''); setBilgi(''); setUyari(''); setUyari('') }}
              className={`rounded-xl px-4 py-2 text-sm font-medium transition ${sekme === s.id ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/40' : 'border border-blue-700/40 bg-blue-950/40 text-blue-200 hover:bg-blue-800/40'}`}>
              {s.baslik}
            </button>
          ))}
        </div>
      )}

      {hata && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-700/40 bg-rose-500/10 p-3 text-sm text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>{hata}</span>
        </div>
      )}
      {uyari && (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-600/40 bg-amber-500/10 p-3 text-sm text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1">
            <strong className="font-semibold">Telefon güncelleme uyarısı nedeniyle atlandı.</strong>{' '}
            {uyari} Bu mükellef için belge alınmadı; sıradaki müşteriye geçebilirsiniz.
          </span>
          <button type="button" onClick={() => setUyari('')} aria-label="Uyarıyı kapat" className="rounded p-0.5 text-amber-300 hover:bg-amber-500/20"><X className="h-4 w-4" /></button>
        </div>
      )}
      {bilgi && (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-emerald-700/40 bg-emerald-500/10 p-3 text-sm text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /><span>{bilgi}</span>
        </div>
      )}

      <div className="rounded-2xl border border-blue-700/30 bg-blue-900/30 p-4 sm:p-5">
        <div className="flex items-center gap-2 text-white">
          <Building2 className="h-5 w-5 text-blue-300" />
          <span className="font-semibold">{musteriAdi(client)}</span>
          {kimlikNo(client) && <span className="font-mono text-xs text-blue-300">{kimlikNo(client)}</span>}
        </div>
      </div>

      {yukleniyor && (
        <div className="flex items-center gap-2 text-xs text-blue-300"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Kayıtlar yükleniyor…</div>
      )}

      {sekme === 'sgk' && (
        <section className="rounded-2xl border border-blue-700/30 bg-blue-900/30 p-4 sm:p-5">
          <h3 className="text-base font-semibold text-white">SGK e-Borcu Yoktur Belgesi</h3>
          <p className="mt-1 text-xs text-blue-300">SGK İşveren Sistemi'nden seçilen işyeri ve işlem için resmî belge indirilir.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="block text-sm text-blue-200">
              <span className="mb-1 block text-xs text-blue-300">İşyeri</span>
              <select value={sgkForm.isyeriKodu} onChange={e => setSgkForm(f => ({ ...f, isyeriKodu: e.target.value }))}
                className="w-full rounded-lg border border-blue-700/40 bg-blue-950/60 px-3 py-2 text-white">
                <option value="">Tüm işyerleri / seçiniz</option>
                {isyerleri.map(i => <option key={i.id} value={i.isyeriKodu}>{i.kisaAd}{i.isyeriKodu ? ` · ${i.isyeriKodu}` : ''}</option>)}
              </select>
            </label>
            <label className="block text-sm text-blue-200">
              <span className="mb-1 block text-xs text-blue-300">E-Borcu Yoktur İşlemi</span>
              <select value={sgkForm.islem} onChange={e => setSgkForm(f => ({ ...f, islem: e.target.value }))}
                className="w-full rounded-lg border border-blue-700/40 bg-blue-950/60 px-3 py-2 text-white">
                {SGK_ISLEMLER.map(i => <option key={i} value={i}>{i}</option>)}
              </select>
            </label>
            <label className="block text-sm text-blue-200">
              <span className="mb-1 block text-xs text-blue-300">Döküm Tipi</span>
              <select value={sgkForm.dokumTipi} onChange={e => setSgkForm(f => ({ ...f, dokumTipi: e.target.value }))}
                className="w-full rounded-lg border border-blue-700/40 bg-blue-950/60 px-3 py-2 text-white">
                {SGK_DOKUM_TIPLERI.map(i => <option key={i} value={i}>{i}</option>)}
              </select>
            </label>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" onClick={sgkBelgeOlustur} disabled={islemde}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60">
              {islemde ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Belgeyi İndir
            </button>
            {islemde && (
              <button type="button" onClick={islemiDurdur} disabled={durduruluyor}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-500/60 bg-rose-600/20 px-4 py-2 text-sm font-semibold text-rose-100 hover:bg-rose-600/40 disabled:opacity-60">
                <Square className="h-4 w-4" /> {durduruluyor ? 'Durduruluyor…' : 'Durdur'}
              </button>
            )}
          </div>
          <TalepTablosu talepler={sekmeTalepleri('sgk_borcu_yok')} islemde={islemde}
            onGoruntule={t => setIzleyici({ file_url: t.file_url, dosya_adi: t.dosya_adi })}
            onIndir={t => t.file_url && window.open(t.file_url, '_blank')}
            onWhatsApp={t => setGonderim({ kanal: 'whatsapp', talep: t })}
            onEposta={t => setGonderim({ kanal: 'eposta', talep: t })}
            onSil={talebiSil} />
        </section>
      )}

      {(sekme === 'vergi' || sekme === 'mukellefiyet') && (
        <section className="rounded-2xl border border-blue-700/30 bg-blue-900/30 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-white">{sekme === 'mukellefiyet' ? 'Vergi Mükellefiyet Yazısı' : 'Vergi Borcu Yoktur Yazısı'}</h3>
              <p className="mt-1 text-xs text-blue-300">Dijital Vergi Dairesi dilekçe talebi oluşturulur; cevap e-posta ile gönderilir. Cevap bekleyen dilekçeler 10 dakikada bir otomatik kontrol edilir; cevaplandığında bildirim gelir.</p>
            </div>
            <div className="flex gap-2">
              {islemde && (
                <button type="button" onClick={islemiDurdur} disabled={durduruluyor}
                  className="inline-flex items-center gap-2 rounded-lg border border-rose-500/60 bg-rose-600/20 px-3 py-2 text-sm font-semibold text-rose-100 hover:bg-rose-600/40 disabled:opacity-60">
                  <Square className="h-4 w-4" /> {durduruluyor ? 'Durduruluyor…' : 'Durdur'}
                </button>
              )}
              <button type="button" onClick={listeyiYenile} disabled={islemde}
                className="inline-flex items-center gap-2 rounded-lg border border-blue-600/50 px-3 py-2 text-sm font-medium text-blue-100 hover:bg-blue-800/40 disabled:opacity-60">
                {islemde ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Yenile
              </button>
              <button type="button" onClick={() => dilekceAc(sekme === 'mukellefiyet' ? 'mukellefiyet' : 'vergi_borcu_yok')} disabled={islemde}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60">
                <Plus className="h-4 w-4" /> Yeni Talep
              </button>
            </div>
          </div>
          <TalepTablosu
            talepler={sekmeTalepleri(sekme === 'mukellefiyet' ? 'mukellefiyet' : 'vergi_borcu_yok')}
            islemde={islemde}
            dilekce
            onGoruntule={t => t.file_url ? setIzleyici({ file_url: t.file_url, dosya_adi: t.dosya_adi }) : belgeyiGetir(t)}
            onIndir={t => t.file_url ? window.open(t.file_url, '_blank') : belgeyiGetir(t)}
            onWhatsApp={t => t.file_url ? setGonderim({ kanal: 'whatsapp', talep: t }) : setHata('Önce belgeyi görüntüleyip indirin.')}
            onEposta={t => t.file_url ? setGonderim({ kanal: 'eposta', talep: t }) : setHata('Önce belgeyi görüntüleyip indirin.')}
            onSil={talebiSil} />
        </section>
      )}

      {dilekceForm && (
        <DilekceModal form={dilekceForm} setForm={setDilekceForm} islemde={islemde}
          musteriKimlik={kimlikNo(client)} onKapat={() => setDilekceForm(null)} onOlustur={dilekceOlustur} />
      )}
      {izleyici && <BelgeGoruntule belge={izleyici} onKapat={() => setIzleyici(null)} />}
      {gonderim && (
        <GonderimModal gonderim={gonderim} client={client} onKapat={() => setGonderim(null)}
          onGonder={async (hedef, kanal) => {
            const talep = gonderim.talep
            const belge = { url: talep.file_url, ad: talep.dosya_adi || 'belge.pdf' }
            if (kanal === 'whatsapp') {
              await sendDocumentViaWhatsAppChannel({
                phone: hedef, documentUrl: belge.url, documentName: belge.ad,
                caption: `${musteriAdi(client)} - ${talep.dilekce_adi || 'Borcu Yok Belgesi'}`,
                clientId, documentType: 'borcu-yok',
              })
            } else {
              await sendEmail({
                toEmail: hedef, toName: musteriAdi(client),
                subject: `${musteriAdi(client)} - ${talep.dilekce_adi || 'Borcu Yok Belgesi'}`,
                message: 'Belge ektedir.', documentUrl: belge.url, clientId,
              })
            }
            setBilgi(kanal === 'whatsapp' ? 'Belge WhatsApp ile gönderildi.' : 'Belge e-posta ile gönderildi.')
            setGonderim(null)
          }} />
      )}
    </div>
  )
}

function TalepTablosu({ talepler, dilekce = false, islemde, onGoruntule, onIndir, onWhatsApp, onEposta, onSil }) {
  if (!talepler.length) {
    return <p className="mt-4 rounded-xl border border-blue-800/50 bg-blue-950/40 p-4 text-sm text-blue-300">Henüz kayıt yok.</p>
  }
  return (
    <div className="mt-4 overflow-x-auto rounded-xl border border-blue-800/50">
      <table className="w-full min-w-max text-left text-sm">
        <thead className="bg-blue-950/70 text-xs uppercase tracking-wide text-blue-300">
          <tr>
            <th className="px-3 py-3">Belge</th>
            {dilekce && <th className="px-3 py-3">Onay Tarihi</th>}
            {dilekce && <th className="px-3 py-3">e-Posta</th>}
            <th className="px-3 py-3">Durum</th>
            <th className="px-3 py-3 text-right">İşlemler</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-blue-800/40 text-blue-100">
          {talepler.map(t => (
            <tr key={t.id} className="hover:bg-blue-800/20">
              <td className="px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 shrink-0 text-blue-400" />
                  <span>{t.dilekce_adi || t.islem || (t.tur === 'sgk_borcu_yok' ? 'SGK e-Borcu Yoktur' : 'Belge')}</span>
                </div>
                {t.tur === 'sgk_borcu_yok' && t.dokum_tipi && <div className="pl-6 text-[11px] text-blue-400">{t.dokum_tipi}{t.isyeri_adi ? ` · ${t.isyeri_adi}` : ''}</div>}
                {t.durum === 'hata' && t.hata && <div className="pl-6 text-[11px] text-rose-300">{t.hata}</div>}
              </td>
              {dilekce && <td className="px-3 py-2.5 text-blue-200">{tarihYaz(t.onay_tarihi || t.created_at)}</td>}
              {dilekce && <td className="px-3 py-2.5 text-blue-200">{t.cevap_eposta || t.bildirim_eposta || '—'}</td>}
              <td className="px-3 py-2.5">
                <Durum etiket={t.durum === 'cevaplandi' ? 'Cevaplandı' : t.durum === 'hata' ? 'Hata' : t.durum === 'atlandi' ? (/durduruldu/i.test(t.hata || '') ? 'Durduruldu' : 'Atlandı (telefon güncelleme)') : 'Cevap Bekliyor'} tur={t.durum} />
              </td>
              <td className="px-3 py-2.5">
                <div className="flex flex-wrap justify-end gap-1.5">
                  <IkonBtn baslik="Görüntüle" onClick={() => onGoruntule(t)} disabled={islemde}><Eye className="h-3.5 w-3.5" /></IkonBtn>
                  <IkonBtn baslik="İndir" onClick={() => onIndir(t)} disabled={islemde}><Download className="h-3.5 w-3.5" /></IkonBtn>
                  <IkonBtn baslik="WhatsApp ile gönder" onClick={() => onWhatsApp(t)} disabled={islemde}><MessageCircle className="h-3.5 w-3.5" /></IkonBtn>
                  <IkonBtn baslik="E-posta ile gönder" onClick={() => onEposta(t)} disabled={islemde}><Mail className="h-3.5 w-3.5" /></IkonBtn>
                  {onSil && (
                    <IkonBtn baslik="Sil" onClick={() => onSil(t)} disabled={islemde}>
                      <Trash2 className="h-3.5 w-3.5 text-rose-300" />
                    </IkonBtn>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Durum({ etiket, tur }) {
  const sinif = tur === 'cevaplandi'
    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
    : tur === 'hata' ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
      : tur === 'atlandi' ? 'border-amber-500/40 bg-amber-500/10 text-amber-300'
        : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
  return <span className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium ${sinif}`}>{etiket}</span>
}

function IkonBtn({ baslik, onClick, disabled, children }) {
  return (
    <button type="button" title={baslik} aria-label={baslik} onClick={onClick} disabled={disabled}
      className="rounded-lg border border-blue-700/50 bg-blue-950/40 p-1.5 text-blue-200 hover:bg-blue-700/40 hover:text-white disabled:opacity-50">
      {children}
    </button>
  )
}

function DilekceModal({ form, setForm, islemde, musteriKimlik, onKapat, onOlustur }) {
  const mukellefiyet = form.tur === 'mukellefiyet'
  const baslik = mukellefiyet ? 'Mükellefiyet Yazısı Talebi' : 'Borç Durum Yazısı Talebi'
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onKapat}>
      <section role="dialog" aria-modal="true" aria-label={baslik}
        className="w-full max-w-2xl rounded-2xl border border-blue-700/50 bg-blue-950 p-5 text-white shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <h3 className="text-lg font-semibold">{baslik}</h3>
          <button type="button" onClick={onKapat} aria-label="Kapat" className="rounded-lg p-1 text-blue-300 hover:bg-white/10"><X className="h-5 w-5" /></button>
        </div>

        {mukellefiyet ? (
          <>
            <p className="mt-3 text-sm text-blue-200">Mükellefiyet yazısı talep ettiğiniz iş yer türünü seçiniz.</p>
            <div className="mt-3 flex flex-wrap gap-4">
              {ISYERI_TURLERI.map(tur => (
                <label key={tur} className="inline-flex cursor-pointer items-center gap-2 text-sm text-blue-100">
                  <input
                    type="radio"
                    name="isyeriTuru"
                    value={tur}
                    checked={form.isyeriTuru === tur}
                    onChange={() => setForm(f => ({ ...f, isyeriTuru: tur }))}
                    className="h-4 w-4 border-blue-500 bg-blue-950 text-sky-500 focus:ring-sky-500"
                  />
                  {tur}
                </label>
              ))}
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block text-xs text-blue-300">Vergi Kimlik Numarası</span>
                <input readOnly value={musteriKimlik || ''} className="w-full rounded-lg border border-blue-800 bg-blue-900/60 px-3 py-2 text-blue-200" />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-xs text-blue-300">e-Posta Adresi</span>
                <input type="email" value={form.eposta} onChange={e => setForm(f => ({ ...f, eposta: e.target.value }))}
                  className="w-full rounded-lg border border-blue-700/50 bg-blue-900/60 px-3 py-2 text-white" />
              </label>
            </div>
          </>
        ) : (
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block text-xs text-blue-300">T.C. Kimlik Numarası</span>
              <input readOnly value={musteriKimlik || ''} className="w-full rounded-lg border border-blue-800 bg-blue-900/60 px-3 py-2 text-blue-200" />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-xs text-blue-300">Dilekçenin Verileceği Kurum</span>
              <select value={form.kurum} onChange={e => setForm(f => ({ ...f, kurum: e.target.value }))}
                className="w-full rounded-lg border border-blue-700/50 bg-blue-900/60 px-3 py-2 text-white">
                {KURUMLAR.map(k => <option key={k} value={k}>{k}</option>)}
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-xs text-blue-300">Yazı Talep Nedeni</span>
              <select value={form.talepNedeni} onChange={e => setForm(f => ({ ...f, talepNedeni: e.target.value }))}
                className="w-full rounded-lg border border-blue-700/50 bg-blue-900/60 px-3 py-2 text-white">
                {TALEP_NEDENLERI.map(k => <option key={k} value={k}>{k}</option>)}
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-xs text-blue-300">Dilekçe sonucunun gönderileceği e-posta</span>
              <input type="email" value={form.eposta} onChange={e => setForm(f => ({ ...f, eposta: e.target.value }))}
                className="w-full rounded-lg border border-blue-700/50 bg-blue-900/60 px-3 py-2 text-white" />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-xs text-blue-300">Yazının Hazırlanacağı Tarih</span>
              <input readOnly value="Güncel" className="w-full rounded-lg border border-blue-800 bg-blue-900/40 px-3 py-2 text-blue-300" />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-xs text-blue-300">Dilekçe Bitiş Tarihi</span>
              <input readOnly value={bugunIso()} className="w-full rounded-lg border border-blue-800 bg-blue-900/40 px-3 py-2 text-blue-300" />
            </label>
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onKapat} className="rounded-lg border border-blue-600/50 px-4 py-2 text-sm text-blue-100 hover:bg-blue-800/40">İptal</button>
          <button type="button" onClick={onOlustur} disabled={islemde || !/.+@.+\..+/.test(form.eposta)}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60">
            {islemde ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Talep Oluştur
          </button>
        </div>
      </section>
    </div>
  )
}

function BelgeGoruntule({ belge, onKapat }) {
  useEffect(() => {
    const dinle = e => { if (e.key === 'Escape') onKapat() }
    window.addEventListener('keydown', dinle)
    return () => window.removeEventListener('keydown', dinle)
  }, [onKapat])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <section role="dialog" aria-modal="true" aria-label="Belge görüntüle" className="flex h-[90vh] w-full max-w-4xl flex-col rounded-2xl border border-blue-700/50 bg-blue-950 shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-blue-800/60 p-3">
          <div className="flex items-center gap-2 text-white"><ShieldCheck className="h-5 w-5 text-emerald-400" /><span className="text-sm font-medium">{belge.dosya_adi || 'Belge'}</span></div>
          <div className="flex gap-2">
            <a href={belge.file_url} target="_blank" rel="noreferrer" download className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-500"><Download className="h-4 w-4" /> İndir</a>
            <button type="button" onClick={onKapat} aria-label="Kapat" className="rounded-lg p-1.5 text-blue-200 hover:bg-white/10"><X className="h-5 w-5" /></button>
          </div>
        </div>
        <iframe title="Belge" src={belge.file_url} className="h-full w-full flex-1 rounded-b-2xl bg-white" />
      </section>
    </div>
  )
}

function GonderimModal({ gonderim, client, onKapat, onGonder }) {
  const [hedef, setHedef] = useState(gonderim.kanal === 'eposta' ? (client?.email || '') : (client?.phone || client?.telefon || ''))
  const [gonderiliyor, setGonderiliyor] = useState(false)
  const [hata, setHata] = useState('')
  const baslik = gonderim.kanal === 'whatsapp' ? 'WhatsApp ile Gönder' : 'E-posta ile Gönder'
  const gonder = async () => {
    setHata(''); setGonderiliyor(true)
    try { await onGonder(hedef.trim(), gonderim.kanal) }
    catch (e) { setHata(e.message || 'Gönderilemedi.') }
    finally { setGonderiliyor(false) }
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onKapat}>
      <section role="dialog" aria-modal="true" aria-label={baslik} className="w-full max-w-md rounded-2xl border border-blue-700/50 bg-blue-950 p-5 text-white shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-lg font-semibold">{baslik}</h3>
          <button type="button" onClick={onKapat} aria-label="Kapat" className="rounded-lg p-1 text-blue-300 hover:bg-white/10"><X className="h-5 w-5" /></button>
        </div>
        <label className="mt-4 block text-sm">
          <span className="mb-1 block text-xs text-blue-300">{gonderim.kanal === 'whatsapp' ? 'Telefon numarası' : 'E-posta adresi'}</span>
          <input value={hedef} onChange={e => setHedef(e.target.value)}
            placeholder={gonderim.kanal === 'whatsapp' ? '05xx xxx xx xx' : 'ornek@eposta.com'}
            className="w-full rounded-lg border border-blue-700/50 bg-blue-900/60 px-3 py-2 text-white" />
        </label>
        {hata && <p className="mt-2 text-xs text-rose-300">{hata}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onKapat} className="rounded-lg border border-blue-600/50 px-4 py-2 text-sm text-blue-100 hover:bg-blue-800/40">İptal</button>
          <button type="button" onClick={gonder} disabled={gonderiliyor || !hedef.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60">
            {gonderiliyor ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Gönder
          </button>
        </div>
      </section>
    </div>
  )
}
