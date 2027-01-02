import { useState, useEffect, useRef, useCallback } from 'react'
import { useClients } from '../hooks/useClients'
import { getAllAccountingFees, getAllPayments, addPayment, addPreviousYearPayment, deletePayment, updatePayment, saveAccountingFee, savePreviousYearDebt, deletePreviousYearDebt, deleteDefterTasdikFee, deleteAylikUcretTarifesi, clearPreviousPeriodDebt, hesaplaBorcOzeti, getActivePaymentProvider, getBankInfo, buildBorcMesaji } from '../services/paymentService'
import {
  DollarSign, Users, Search, FileSpreadsheet, FileText,
  CheckCircle, AlertTriangle, Clock, X, CreditCard, Copy, Mail, MessageCircle, Minus, Plus, Trash2, Pencil,
  Check, CheckCheck, LogOut, ExternalLink, Download, ChevronDown, Layers
} from 'lucide-react'
import * as XLSX from 'xlsx-js-style'
import JSZip from 'jszip'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { parseTurkishNumber, parseMoneyInput, formatTurkishInput, hamTutarGirdisi } from '../utils/numberFormat'
import { sendEmail, sendShareDocumentsViaWhatsApp, logWhatsAppWebSend, getWhatsAppChannel, openWhatsAppWeb, musteriWhatsAppNumaralari } from '../services/whatsappService'
import { getSettings } from '../services/settingsService'
import { buildDebtPayload } from '../services/debtNotificationService'
import { getClient } from '../services/clientService'
import { ODEME_TEST_MESAJI, odemeGonderimAdresleri, whatsappBorcHedefleri, odemeGonderimKuyrugunuCalistir } from '../utils/odemeGonderimKuyrugu'
import { aylikDonem, aylikOdemeDurumu, aylikUcretGetir, defterTasdikUcretiGetir, hesaplaAylikTahsilatOzeti, normalizeDonem, odemeDonemi, tahsilEdildi, tasdikDonemi, ucretBaslangicOncesiAy, ucretTarifeleri } from '../utils/muhasebeUcretleri'
import { kapanisSonrasiAy } from '../utils/beyanKapanis'
import AylikUcretTarifeleri from '../components/AylikUcretTarifeleri'
import {
  esmmTaslakBirlestir,
  esmmGonderilmisOdemeIdleri,
  faturaHaricIsaretle,
  faturaKesenGetir,
  kapsananAylar,
  odemeBilgiMesaji,
  odemeGonderimKaydet,
  odemeGonderimleriGetir,
  odemeGonderimSil,
  odemeMesajiGonderMail,
  odemeMesajiGonderWhatsApp,
  MAKBUZ_LOG_TURU,
} from '../services/odemeBildirimService'
import { defterMakbuzuHazirla, odemeSekliEtiketi } from '../services/makbuzService'
import { defterMakbuzKonusu, defterMakbuzMesaji } from '../utils/odemeBildirimMetni'
import { topluBekleyenOku, topluBekleyenYaz, topluBekleyenTemizle, topluTercihOku, topluTercihYaz, topluOdemeKaydi, topluOdemeBilgiMesaji, topluOdemeKalemi, topluOdemeEtiketi, topluBekleyenTumu } from '../utils/topluOdeme'
import { getVeriYedekleri, geriYukleVeriYedegi, yedekOzeti, yedekTarihi } from '../services/veriYedekService'

const AYLER = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']

// Uzun isim/unvanlari 15 karakterde kisalt
const kisaAd = (ad) => {
  const s = (ad || '').trim()
  return s.length > 15 ? s.slice(0, 14).trimEnd() + '…' : s
}

// PDF icin Turkce karakter destekli DejaVuSans fontu (bir kez yuklenir, cache'lenir)
// ONCE yerel dosya (/fonts/DejaVuSans.ttf) denenir: hizli ve harici bagimlilik yok.
// Yerel yoksa unpkg yedegi kullanilir.
let _trFont // undefined: denenmedi, null: basarisiz, { base64 }: hazir
async function fontIndir(url) {
  const res = await fetch(url, { cache: 'force-cache' })
  if (!res.ok) throw new Error('HTTP ' + res.status)
  const bytes = new Uint8Array(await res.arrayBuffer())
  if (bytes.length < 50000) throw new Error('font dosyasi cok kucuk')
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}
async function loadTurkishFont() {
  if (_trFont !== undefined) return _trFont
  const kaynaklar = [
    '/fonts/DejaVuSans.ttf',
    'https://unpkg.com/dejavu-fonts-ttf@2.37.3/ttf/DejaVuSans.ttf'
  ]
  for (const url of kaynaklar) {
    try {
      _trFont = { base64: await fontIndir(url) }
      return _trFont
    } catch (err) {
      console.warn(`PDF font yuklenemedi (${url}):`, err.message)
    }
  }
  _trFont = null
  return _trFont
}

// Font yuklenemezse Turkce karakterleri ASCII'ye cevir
const trAscii = (s) => String(s ?? '')
  .replace(/İ/g, 'I').replace(/ı/g, 'i')
  .replace(/Ş/g, 'S').replace(/ş/g, 's')
  .replace(/Ğ/g, 'G').replace(/ğ/g, 'g')
  .replace(/Ü/g, 'U').replace(/ü/g, 'u')
  .replace(/Ö/g, 'O').replace(/ö/g, 'o')
  .replace(/Ç/g, 'C').replace(/ç/g, 'c')

const ODEME_TURLERI = [
  { value: 'nakit', label: 'Nakit', renk: 'bg-green-500/20 border-green-500/50 text-green-400' },
  { value: 'eft', label: 'EFT / Havale', renk: 'bg-blue-500/20 border-blue-500/50 text-blue-400' },
  { value: 'kredi_karti', label: 'Kredi Kartı', renk: 'bg-purple-500/20 border-purple-500/50 text-purple-400' }
]

export default function OdemeTakip() {
  const { clients } = useClients()
  const [fees, setFees] = useState([])

  // Fareyle tutup sürükleyerek ayları kaydırma (drag-to-scroll)
  const tabloRef = useRef(null)
  const surukleRef = useRef({ aktif: false, startX: 0, baslangicScroll: 0, tasinan: false })
  const [surukleModu, setSurukleModu] = useState(false)

  const tabloMouseDown = useCallback((e) => {
    const el = tabloRef.current
    if (!el || e.button !== 0) return
    // Metin kutusu / buton / onay kutusu üstünde sürüklemeyi başlatma
    if (e.target.closest('input, button, select, textarea, a')) return
    surukleRef.current = { aktif: true, startX: e.pageX, baslangicScroll: el.scrollLeft, tasinan: false }
    setSurukleModu(true)
  }, [])

  const tabloMouseMove = useCallback((e) => {
    const s = surukleRef.current
    const el = tabloRef.current
    if (!s.aktif || !el) return
    const dx = e.pageX - s.startX
    if (!s.tasinan && Math.abs(dx) > 6) s.tasinan = true
    if (s.tasinan) el.scrollLeft = s.baslangicScroll - dx
  }, [])

  const tabloMouseUp = useCallback(() => {
    surukleRef.current.aktif = false
    setSurukleModu(false)
  }, [])

  // Sürükleme sonrası yanlış tıklamayı engelle (ödeme hücresi açılmasın)
  const tabloClickKontrol = useCallback((e) => {
    if (surukleRef.current.tasinan) {
      e.stopPropagation()
      e.preventDefault()
      surukleRef.current.tasinan = false
    }
  }, [])

  const [payments, setPayments] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [filter, setFilter] = useState('all') // all | borcu_var | borcu_yok
  const [yil, setYil] = useState(new Date().getFullYear())
  const [buAyVurgu, setBuAyVurgu] = useState(false)

  // Toplu borc bildirimi (WhatsApp / Mail)
  const [selectedIds, setSelectedIds] = useState([])
  const [topluGonderiyor, setTopluGonderiyor] = useState(false)
  const [gonderimKuyrugu, setGonderimKuyrugu] = useState(null)
  const [otomatikGonder, setOtomatikGonder] = useState(false)
  const [mesajOnizleme, setMesajOnizleme] = useState('')
  const kuyrukRef = useRef(null)
  const durdurRef = useRef(false)
  const calisiyorRef = useRef(false)
  const ekranAcikRef = useRef(true)

  useEffect(() => {
    ekranAcikRef.current = true
    return () => { ekranAcikRef.current = false; durdurRef.current = true }
  }, [])

  // Ay hucrelerindeki Odeme Kaydi modal
  const [odemeModal, setOdemeModal] = useState(null) // { clientId, name, kalem, aylikUcret }
  // Toplu ödeme: aynı mükellefe girilen ödemeler biriktirilip tek WhatsApp mesajıyla gönderilir
  const [topluBekleyenListe, setTopluBekleyenListe] = useState([])
  const [topluOdemeGonderiyor, setTopluOdemeGonderiyor] = useState(false)
  const [topluBekleyenOzet, setTopluBekleyenOzet] = useState([])
  const [duzenlenenOdeme, setDuzenlenenOdeme] = useState(null) // düzeltilen mevcut ödeme kaydı
  const [odemeForm, setOdemeForm] = useState({ tutar: '', odeme_tipi: 'nakit', odeme_tarihi: new Date().toISOString().split('T')[0], aciklama: '', mesajGonder: true, faturaTaslak: true, topluOdeme: false })
  // Ödeme sonrası gönderim/taslak sonucu (modal kapanınca üstte gösterilir)
  const [bildirimSonuc, setBildirimSonuc] = useState(null)
  // Gönderilen ödeme mesajları listesi
  const [mesajListesiAcik, setMesajListesiAcik] = useState(false)
  const [mesajListesi, setMesajListesi] = useState([])
  const [mesajListesiYukleniyor, setMesajListesiYukleniyor] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const odemeFormRef = useRef(null)
  const odemeTutarRef = useRef(null)

  // 2.8.320: Aylık Ücret / Defter Tasdik / Önceki Dönem tutarlarını doğrudan
  // hücreye tıklayıp düzenleme (accounting_fees kaydı).
  const [feeModal, setFeeModal] = useState(null) // { clientId, name, alan, etiket }
  const [feeTutar, setFeeTutar] = useState('')
  const [feeAy, setFeeAy] = useState(new Date().getMonth() + 1)
  const [feeYil, setFeeYil] = useState(new Date().getFullYear())
  const [feeSaving, setFeeSaving] = useState(false)
  const [feeError, setFeeError] = useState('')
  const [borcSilinenId, setBorcSilinenId] = useState(null)
  const [oncekiModalId, setOncekiModalId] = useState(null)
  const [tasdikModalId, setTasdikModalId] = useState(null)
  const [tasdikMesaj, setTasdikMesaj] = useState(true)
  const [tasdikSilinenId, setTasdikSilinenId] = useState(null)

  // Ödeme Takip penceresi: yıl / ay ('' = Tüm Yıl) seçimi ve döküm
  const [odemeTakipModal, setOdemeTakipModal] = useState(false)
  const [odemeTakipYil, setOdemeTakipYil] = useState(new Date().getFullYear())
  const [odemeTakipAy, setOdemeTakipAy] = useState(String(new Date().getMonth() + 1))
  const [odemeTakipTur, setOdemeTakipTur] = useState('tumu')
  const [odemeTakipArama, setOdemeTakipArama] = useState('') // pencere ici musteri adi/soyadi/unvan aramasi
  const [odemeTakipDokumAcik, setOdemeTakipDokumAcik] = useState(false)
  const [ustDokumAcik, setUstDokumAcik] = useState(false)
  const [ustDokumKonum, setUstDokumKonum] = useState({ top: 0, right: 0 })

  // Yedekler penceresi (silinen/değişen ödeme ve ücret kayıtlarını geri yükleme)
  const [yedekModal, setYedekModal] = useState(false)
  const [yedekler, setYedekler] = useState([])
  const [yedeklerYukleniyor, setYedeklerYukleniyor] = useState(false)
  const [yedekHata, setYedekHata] = useState('')
  const [yedekGeriYukleniyor, setYedekGeriYukleniyor] = useState(null)

  const FEE_ALANLARI = {
    aylik_ucret: { etiket: 'Aylık Ücret', alan: 'aylik_ucret' },
    defter_tasdik_ucreti: { etiket: 'Defter Tasdik', alan: 'defter_tasdik_ucreti' },
    onceki_donem_borc: { etiket: 'Önceki Dönem Borcu', alan: 'onceki_donem_borc' },
    onceki_borc_yillari: { etiket: 'Geçmiş Yıl Borcu', alan: 'onceki_borc_yillari' }
  }

  const feeDonemiSec = (fee, alan, secilenYil, secilenAy) => {
    const bedel = alan === 'aylik_ucret' ? aylikUcretGetir(fee, secilenYil, secilenAy)
      : alan === 'defter_tasdik_ucreti' ? defterTasdikUcretiGetir(fee, secilenYil)
        : alan === 'onceki_borc_yillari' ? Number(fee?.onceki_borc_yillari?.[secilenYil]) || 0 : Number(fee?.onceki_donem_borc) || 0
    setFeeYil(secilenYil)
    setFeeAy(secilenAy)
    setFeeTutar(bedel ? formatTurkishInput(bedel) : '')
  }

  const openFeeModal = (row, alan, secenekler = {}) => {
    const hedefYil = Number(secenekler.yil) || (alan === 'onceki_borc_yillari' ? Math.min(yil - 1, 2025) : yil)
    const hedefAy = Number(secenekler.ay) || (hedefYil === nowY ? nowM : 1)
    feeDonemiSec(row.fee, alan, hedefYil, hedefAy)
    setFeeError('')
    setFeeModal({ clientId: row.id, name: row.name || row.company || 'Müşteri', fee: row.fee, alan, etiket: FEE_ALANLARI[alan]?.etiket || alan })
  }

  const saveFee = async (e) => {
    e.preventDefault()
    if (!feeModal) return
    setFeeSaving(true)
    setFeeError('')
    try {
      if (feeModal.alan === 'onceki_borc_yillari') {
        await savePreviousYearDebt(feeModal.clientId, feeYil, feeTutar)
      } else {
        await saveAccountingFee(feeModal.clientId, {
          [feeModal.alan]: feeTutar,
          baslangic_ay: feeAy,
          baslangic_yil: feeYil,
          tasdik_yili: feeYil
        })
      }
      setFeeModal(null)
      await loadData()
    } catch (err) {
      setFeeError(err?.message || 'Kaydedilemedi')
    } finally {
      setFeeSaving(false)
    }
  }

  const handleOncekiBorcSil = async (row) => {
    if (borcSilinenId !== null || row.oncekiDonem <= 0) return
    const ad = row.name || row.company || 'Müşteri'
    const kalanAciklama = row.oncekiDonemToplam > row.oncekiDonem
      ? '\nGeçmiş aylardan hesaplanan borç ve ödeme kayıtları korunacaktır.'
      : '\nÖdeme kayıtları korunacaktır.'
    if (!confirm(`${ad} için elle girilen önceki dönem borcu silinsin mi?${kalanAciklama}`)) return
    setBorcSilinenId(row.id)
    try {
      const updated = await clearPreviousPeriodDebt(row.id)
      setFees(current => current.map(fee => fee.client_id === row.id ? { ...fee, ...updated } : fee))
    } catch (err) {
      alert('Önceki dönem borcu silinemedi: ' + (err?.message || 'Bilinmeyen hata'))
    } finally {
      setBorcSilinenId(null)
    }
  }

  const handleOncekiYilBorcSil = async (row, kayit) => {
    if (borcSilinenId !== null) return
    if (!confirm(`${row.name || row.company || 'Müşteri'} için ${kayit.yil} yılının elle girilen borcu silinsin mi?`)) return
    setBorcSilinenId(`${row.id}-${kayit.yil}`)
    try {
      await deletePreviousYearDebt(row.id, kayit.yil)
      await loadData()
      setOncekiModalId(null)
    } catch (err) {
      alert('Önceki dönem borcu silinemedi: ' + (err?.message || 'Bilinmeyen hata'))
    } finally {
      setBorcSilinenId(null)
    }
  }

  const handleDefterTasdikSil = async () => {
    if (!feeModal || feeModal.alan !== 'defter_tasdik_ucreti' || feeSaving) return
    if (!confirm(`${feeModal.name} için ${feeYil} defter tasdik ücreti silinsin mi?`)) return
    setFeeSaving(true)
    setFeeError('')
    try {
      await deleteDefterTasdikFee(feeModal.clientId, feeYil)
      setFeeModal(null)
      await loadData()
    } catch (err) {
      setFeeError(err?.message || 'Defter tasdik ücreti silinemedi')
    } finally {
      setFeeSaving(false)
    }
  }

  // Yıl listesindeki (Defter Tasdik Borçları) tek yılın ücretini siler.
  // RPC, o yıla ait tasdik ödemesi varken silmeyi engeller.
  const handleTasdikYilSil = async (row, kayit) => {
    if (tasdikSilinenId !== null) return
    if (!confirm(`${row.name || row.company || 'Müşteri'} için ${kayit.yil} defter tasdik ücreti silinsin mi?`)) return
    setTasdikSilinenId(`${row.id}-${kayit.yil}`)
    try {
      await deleteDefterTasdikFee(row.id, kayit.yil)
      await loadData()
    } catch (err) {
      alert('Defter tasdik ücreti silinemedi: ' + (err?.message || 'Bilinmeyen hata'))
    } finally {
      setTasdikSilinenId(null)
    }
  }

  const handleAylikTarifeSil = async (tarife) => {
    if (!feeModal || feeModal.alan !== 'aylik_ucret' || feeSaving) return
    // Tarifenin kapsadığı aralık: bu başlangıç ayından sonraki tarifenin başına kadar
    const tumTarifeler = ucretTarifeleri(feeModal.fee)
    const sira = tumTarifeler.findIndex(kayit => kayit.donem === tarife.donem)
    const sonrakiDonem = sira >= 0 ? tumTarifeler[sira + 1]?.donem : null
    const kapsamOdemesi = payments.find(p => p.client_id === feeModal.clientId && p.durum !== 'reddedildi'
      && /^\d{4}-(0[1-9]|1[0-2])$/.test(odemeDonemi(p)) && odemeDonemi(p) >= tarife.donem && (!sonrakiDonem || odemeDonemi(p) < sonrakiDonem))
    if (kapsamOdemesi) {
      setFeeError('Bu tarifenin kapsadığı aylara ait ödeme kaydı varken tarife silinemez.')
      return
    }
    if (!confirm(`${feeModal.name} için ${tarife.donem} başlangıçlı ₺ ${fmt(tarife.tutar)} aylık ücret tarifesi silinsin mi?`)) return
    setFeeSaving(true)
    setFeeError('')
    try {
      const guncelFee = await deleteAylikUcretTarifesi(feeModal.clientId, tarife.donem)
      await loadData()
      setFeeModal(m => m ? { ...m, fee: guncelFee } : m)
      // Silinen tarife form alanlarında seçili kalmasın; aksi halde "Kaydet"e
      // basıldığında aynı dönem/tutar yeniden eklenir ve silme gerçekleşmemiş gibi görünür.
      const kalanTarifeler = ucretTarifeleri(guncelFee)
      const oncekiTarife = kalanTarifeler.find(t => t.donem < tarife.donem) || kalanTarifeler[kalanTarifeler.length - 1]
      if (oncekiTarife) {
        const [kalanYil, kalanAy] = oncekiTarife.donem.split('-').map(Number)
        feeDonemiSec(guncelFee, 'aylik_ucret', kalanYil, kalanAy)
      } else {
        setFeeYil(nowY)
        setFeeAy(nowM)
        setFeeTutar('')
      }
    } catch (err) {
      setFeeError(err?.message || 'Aylık ücret tarifesi silinemedi')
    } finally {
      setFeeSaving(false)
    }
  }

  // Online odeme linki (musteri bazli)
  const [selectedClient, setSelectedClient] = useState(null)
  const [showLinkModal, setShowLinkModal] = useState(false)
  const [linkAmount, setLinkAmount] = useState('')
  const [linkProvider, setLinkProvider] = useState('paytr')
  const [linkLoading, setLinkLoading] = useState(false)
  const [linkUrl, setLinkUrl] = useState('')
  const [linkError, setLinkError] = useState('')
  const [linkMessage, setLinkMessage] = useState('')
  const [linkSending, setLinkSending] = useState('') // 'mail' | 'whatsapp' | ''

  useEffect(() => {
    loadData()
    getActivePaymentProvider().then(setLinkProvider).catch(() => setLinkProvider('paytr'))
  }, [])

  const loadData = async () => {
    try {
      setLoading(true)
      const [f, p] = await Promise.all([getAllAccountingFees(), getAllPayments()])
      setFees(f)
      setPayments(p)
    } catch (err) {
      console.error('Veri yukleme hatasi:', err)
    } finally {
      setLoading(false)
    }
  }

  const simdi = new Date()
  const nowY = simdi.getFullYear()
  const nowM = simdi.getMonth() + 1

  const fmt = (n) => Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2 })
// Dar hucreler (ay sutunlari) icin: kurus yok, 1000+ -> 253.433
// 999.999'dan buyukse 1,2M gibi kisa gosterim (tasmasin).
const fmtKisa = (n) => {
  const v = Number(n || 0)
  if (Math.abs(v) >= 1000000) return (v / 1000000).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + 'M'
  return Math.round(v).toLocaleString('tr-TR')
}

  // Her musteri icin matris satiri
  const tumSatirlar = clients.map(c => {
    if (kapanisSonrasiAy(c, yil, 1)) return null
    const fee = fees.find(f => f.client_id === c.id) || null
    if (fee && fee.muhasebe_ucreti_var === false) return null
    const clientPayments = payments.filter(p => p.client_id === c.id)
    const ozet = hesaplaBorcOzeti(fee, clientPayments, simdi, c, yil)
    const oncekiDonem = Number(fee?.onceki_donem_borc) || 0
    const pesinTahsilatlar = AYLER.map((_, index) => {
      const ay = index + 1
      if (yil < nowY || (yil === nowY && ay <= nowM) || ucretBaslangicOncesiAy(c, yil, ay) || kapanisSonrasiAy(c, yil, ay)) return 0
      return clientPayments.filter(payment => odemeDonemi(payment) === aylikDonem(yil, ay) && tahsilEdildi(payment))
        .reduce((toplam, payment) => toplam + Math.round(Math.max(0, Number(payment.tutar) || 0) * 100), 0) / 100
    })
    return { ...c, ...ozet, fee, clientPayments, oncekiDonem, pesinTahsilatlar, pesinToplam: pesinTahsilatlar.reduce((toplam, tutar) => toplam + tutar, 0), odenen: ozet.toplamOdeme, kalan: ozet.kalanBorc }
  }).filter(Boolean)
  const oncekiModalRow = tumSatirlar.find(row => row.id === oncekiModalId)
  // Tasdik her zaman yıl bazlı listelenir: satır özetindeki yıl dökümü kullanılır
  // (geçmiş yıllar + güncel yıl + gelecek yıl, ör. 2027 ücreti 2026 listesinde).
  // 2027 ödemesi 'Defter Tasdik 2027' dönem anahtarını kullandığı için hangi yıl
  // görünümünde girilirse girilsin aynı yıldan düşer.
  const tasdikKayitlari = (row) => (row?.tasdikYillari || [])
    .filter(kayit => kayit.borc > 0 || kayit.kalan > 0 || kayit.odenen > 0)
    .map(kayit => ({ ...kayit, guncel: kayit.yil === yil }))
  const tasdikModalRow = tumSatirlar.find(row => row.id === tasdikModalId)
  // Defter Tasdik sütunu: yıl bazlı tasdik kayıtlarının KALANI (ekran + PDF + Excel aynı)
  const tasdikKalan = (row) => tasdikKayitlari(row).reduce((toplam, kayit) => toplam + (Number(kayit.kalan) || 0), 0)

  const rows = tumSatirlar
    .filter(Boolean)
    .filter(c => {
      if (searchTerm) {
        const s = searchTerm.toLowerCase()
        const name = (c.name || c.company || '').toLowerCase()
        if (!name.includes(s)) return false
      }
      // 2.7.574: Borc durumu filtresi KALAN borca gore.
      // - Borçlu: kalan borcu > 0 olanlar.
      // - Borcu Yok: borcu tamamen kapanmis olanlar — kalan <= 0 VE (ödeme
      //   yapmis VEYA borcu olmus). Ücret kaydı hiç girilmemiş (borcu da,
      //   ödemesi de olmayan) müşteriler iki listede de görünmez; yalnız "Tümü"de.
      if (filter === 'borcu_var') return c.kalan > 0
      if (filter === 'borcu_yok') return c.kalan <= 0 && (c.odenen > 0 || c.toplamBorc > 0)
      return true
    })
    .sort((a, b) => (a.name || a.company || '').localeCompare(b.name || b.company || '', 'tr'))

  const donemAnahtari = (kalem) => typeof kalem === 'number' ? aylikDonem(yil, kalem)
    : kalem === 'Defter Tasdik' ? tasdikDonemi(yil) : kalem
  const donemOdemeleri = (liste, donem) => liste.filter(p => odemeDonemi(p) === donem && p.durum !== 'reddedildi')
  const monthStatus = (row, ay) => aylikOdemeDurumu(row, row, row.clientPayments, yil, ay, simdi)

  const yillikTahsilat = tumSatirlar.reduce((s, r) => s + r.toplamBorc, 0)
  const donemBorcToplam = tumSatirlar.reduce((s, r) => s + r.donemBorc, 0)
  const kalanToplam = tumSatirlar.reduce((s, r) => s + r.kalan, 0)
  const odenenToplam = tumSatirlar.reduce((s, r) => s + r.odenen, 0)
  const borcDetay = {
    oncekiDonem: tumSatirlar.reduce((s, r) => s + (Number(r.oncekiKalan) || 0), 0),
    defterTasdik: tumSatirlar.reduce((s, r) => s + (Number(r.defterKalan) || 0), 0),
    buDonem: tumSatirlar.reduce((s, r) => s + (Number(r.aylikKalan) || 0), 0)
  }
  const aylikOzet = hesaplaAylikTahsilatOzeti(clients, fees, payments, nowY, nowM)
  const gecikenToplam = tumSatirlar.reduce((s, r) => s + r.ayKalemleri
    .filter(kalem => yil < nowY || kalem.ay < nowM).reduce((toplam, kalem) => toplam + kalem.kalan, 0), 0)
  const bekleyenToplam = Math.max(0, yillikTahsilat - odenenToplam - gecikenToplam)
  const yuzde = (bolen) => yillikTahsilat > 0 ? `${((bolen / yillikTahsilat) * 100).toFixed(1).replace('.', ',')}` : '0,0'

  // Aylik tahsilat toplamlari (donem bazli, tahsil edilen odemeler)
  const kapananMusteriIds = new Set(clients.filter(client => kapanisSonrasiAy(client, yil, 1)).map(client => client.id))
  const musteriById = new Map(clients.map(client => [String(client.id), client]))
  const aylikTahsilatlar = AYLER.map((_, mi) => {
    const key = `${yil}-${String(mi + 1).padStart(2, '0')}`
    return payments
      .filter(p => !kapananMusteriIds.has(p.client_id) && !ucretBaslangicOncesiAy(musteriById.get(String(p.client_id)), yil, mi + 1) && !kapanisSonrasiAy(musteriById.get(String(p.client_id)), yil, mi + 1) && odemeDonemi(p) === key && tahsilEdildi(p))
      .reduce((s, p) => s + (Number(p.tutar) || 0), 0)
  })
  const aylikTahsilatToplam = aylikTahsilatlar.reduce((s, n) => s + n, 0)

  // ============ ÖDEME TAKİP PENCERESİ ============
  // Tahsil edilen kayıtlar (defter tasdik, aylık muhasebe ücreti ve önceki
  // dönem ödemeleri) TAHSİL TARİHİNE göre filtrelenir. Böylece önceki bir
  // yıla ait borç için yapılan tahsilat, paranın alındığı yıl/ayda görünür.
  // Dönem sütunu ayrıca hangi borca karşılık ödendiğini gösterir.
  const odemeTakipYilNo = Number(odemeTakipYil) || nowY
  const odemeTakipAyNo = odemeTakipAy === '' ? null : Number(odemeTakipAy)
  const tarihParcala = (deger) => {
    const m = String(deger || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})/)
    return m ? { yil: Number(m[1]), ay: Number(m[2]), gun: m[3], etiket: `${m[3]}.${m[2]}.${m[1]}` } : null
  }
  const odemeTakipKayitlari = payments
    .filter(p => tahsilEdildi(p))
    .map(p => {
      const donem = odemeDonemi(p)
      const tur = /^Defter Tasdik/i.test(donem) ? 'Defter Tasdik'
        : /^(Onceki Donem|Önceki Dönem)/i.test(donem) ? 'Önceki Dönem'
          : 'Muhasebe Ücreti'
      const client = musteriById.get(String(p.client_id))
      return {
        id: p.id,
        tarih: tarihParcala(p.odeme_tarihi || p.created_at),
        musteri: client?.name || client?.company || '-',
        adSoyad: [client?.name, client?.company].filter(Boolean).join(' '),
        donem: normalizeDonem(donem).replace(/Onceki Donem/g, 'Önceki Dönem'),
        tur,
        sekil: ODEME_TURLERI.find(t => t.value === p.odeme_tipi)?.label || p.odeme_tipi || '-',
        aciklama: p.aciklama || '',
        tutar: Math.round((Number(p.tutar) || 0) * 100) / 100
      }
    })
    .filter(k => k.tarih && k.tarih.yil === odemeTakipYilNo && (odemeTakipAyNo === null || k.tarih.ay === odemeTakipAyNo))
    .filter(k => odemeTakipTur === 'tumu' || k.tur === odemeTakipTur)
    .filter(k => {
      const q = odemeTakipArama.trim().toLocaleLowerCase('tr')
      return !q || `${k.musteri} ${k.adSoyad}`.toLocaleLowerCase('tr').includes(q)
    })
    .sort((a, b) => {
      const aT = a.tarih ? `${a.tarih.yil}-${String(a.tarih.ay).padStart(2, '0')}-${a.tarih.gun}` : ''
      const bT = b.tarih ? `${b.tarih.yil}-${String(b.tarih.ay).padStart(2, '0')}-${b.tarih.gun}` : ''
      return bT.localeCompare(aT) || (Number(b.id) || 0) - (Number(a.id) || 0)
    })
  const odemeTakipToplam = odemeTakipKayitlari.reduce((s, k) => s + k.tutar, 0)
  const odemeTakipTurEtiketi = odemeTakipTur === 'tumu' ? 'Tümü' : odemeTakipTur
  const odemeTakipDonemEtiketi = `${odemeTakipYilNo} / ${odemeTakipAyNo === null ? 'Tüm Yıl' : AYLER[odemeTakipAyNo - 1]} · ${odemeTakipTurEtiketi}`
  const odemeTakipDosyaAdi = `odeme_takip_${odemeTakipYilNo}_${odemeTakipAyNo === null ? 'tum-yil' : String(odemeTakipAyNo).padStart(2, '0')}${odemeTakipTur === 'tumu' ? '' : '_' + (odemeTakipTur === 'Önceki Dönem' ? 'onceki-donem' : odemeTakipTur === 'Defter Tasdik' ? 'defter-tasdik' : 'muhasebe')}`
  // Yıl seçiminde, eski dönem tahsilatlarının yıllarına da ulaşılabilsin.
  const odemeTakipYillari = Array.from(new Set([
    nowY + 1, odemeTakipYil,
    ...payments.map(p => Number(tarihParcala(p.odeme_tarihi || p.created_at)?.yil)).filter(y => Number.isFinite(y))
  ])).sort((a, b) => b - a)

  // ============ YEDEKLER (silinen/değişen kayıtları geri yükleme) ============
  const yedekleriYukle = async () => {
    setYedeklerYukleniyor(true)
    setYedekHata('')
    try {
      setYedekler(await getVeriYedekleri('odeme-takip', 150))
    } catch (err) {
      const mesaj = String(err?.message || err || '')
      if (/does not exist|schema cache|PGRST205|veri_yedekleri/i.test(mesaj)) {
        setYedekHata("Yedek tablosu henüz kurulmamış. Lütfen supabase/migrations/20261217090000_veri_yedekleri.sql dosyasını Supabase SQL Editor'de çalıştırın.")
      } else {
        setYedekHata('Yedekler yüklenemedi: ' + (mesaj || 'Bilinmeyen hata'))
      }
    } finally {
      setYedeklerYukleniyor(false)
    }
  }
  const yedekleriAc = () => {
    setOncekiModalId(null); setTasdikModalId(null); setFeeModal(null); setOdemeModal(null)
    setMesajListesiAcik(false); setShowLinkModal(false); setOdemeTakipModal(false)
    setYedekModal(true)
    yedekleriYukle()
  }
  const yedegiGeriYukle = async (yedek) => {
    const ozet = yedekOzeti(yedek, musteriById)
    if (!window.confirm(`Bu yedek geri yüklensin mi?\n\n${ozet}\n\nGüncel kayıt varsa yedekteki haliyle değiştirilecek; yoksa yeniden eklenecek.`)) return
    setYedekGeriYukleniyor(yedek.id)
    setYedekHata('')
    try {
      await geriYukleVeriYedegi(yedek.id)
      await loadData()
      await yedekleriYukle()
      alert('Yedek geri yüklendi.')
    } catch (err) {
      setYedekHata('Geri yüklenemedi: ' + (err?.message || 'Bilinmeyen hata'))
    } finally {
      setYedekGeriYukleniyor(null)
    }
  }

  // Alt toplamlar — listelenen (filtre uygulanmis) müşterilerin kalem toplamları
  const altToplamlar = {
    aylikUcret: rows.reduce((s, r) => s + (Number(r.aylikUcret) || 0), 0),
    defterTasdik: rows.reduce((s, r) => s + tasdikKalan(r), 0),
    oncekiDonem: rows.reduce((s, r) => s + (Number(r.oncekiKalan) || 0), 0),
    donemBorc: rows.reduce((s, r) => s + (Number(r.donemBorc) || 0), 0),
    // "Toplam Borç" sutunu yalnizca ODENMEMIS borcu toplar (odenenler dusulur)
    toplamBorc: rows.reduce((s, r) => s + Math.max(0, Number(r.kalan) || 0), 0),
    odenen: rows.reduce((s, r) => s + (Number(r.odenen) || 0), 0),
    kalan: rows.reduce((s, r) => s + (Number(r.kalan) || 0), 0)
  }

  // ============ ODEME KAYDI MODAL ============
  // kalem: 1-12 (ay) veya 'Onceki Donem' / 'Defter Tasdik'
  const openOdemeModal = (row, kalem, secenekler = {}) => {
    setOncekiModalId(null)
    setTasdikModalId(null)
    setBildirimSonuc(null)
    setDuzenlenenOdeme(null)
    const donemKey = donemAnahtari(kalem)
    const mevcut = donemOdemeleri(row.clientPayments, donemKey)
    const oncekiYil = typeof kalem === 'string' ? /^Onceki Donem ([1-9]\d{3})$/.exec(kalem)?.[1] : null
    const yilKaydi = oncekiYil ? row.gecmisYillar.find(kayit => kayit.yil === Number(oncekiYil)) : null
    const tasdikKaydi = typeof kalem === 'string' && /^Defter Tasdik [1-9]\d{3}$/.test(kalem) ? tasdikKayitlari(row).find(kayit => kayit.donem === kalem) : null
    const bedel = yilKaydi ? yilKaydi.borc
      : tasdikKaydi ? tasdikKaydi.borc
      : kalem === 'Onceki Donem' ? row.oncekiDonemToplam
      : kalem === 'Defter Tasdik' ? row.defterTasdik
      : row.aylikTutarlar[kalem] || 0
    const tahsilat = yilKaydi ? Math.round(yilKaydi.odenen * 100)
      : tasdikKaydi ? Math.round(tasdikKaydi.odenen * 100)
      : mevcut.filter(tahsilEdildi).reduce((toplam, p) => toplam + Math.round(Number(p.tutar) * 100), 0)
    const varsayilanTutar = typeof kalem === 'number' && row.ayKalemleri.some(kayit => kayit.ay === kalem)
      ? row.ayKalemleri.find(kayit => kayit.ay === kalem).kalan
      : Math.max(0, Math.round(bedel * 100) - tahsilat) / 100
    setOdemeForm({
      tutar: varsayilanTutar > 0 ? formatTurkishInput(varsayilanTutar.toFixed(2)) : '',
      odeme_tipi: 'nakit',
      odeme_tarihi: new Date().toISOString().split('T')[0],
      aciklama: '',
      // Defter tasdik penceresinden gelindiyse o penceredeki seçim kullanılır.
      mesajGonder: secenekler.defterMesaji ?? true,
      faturaTaslak: true,
      // "Toplu ödeme" kutusu aynı mükellef için hatırlanır (son ödemede işaretliyse sonraki girişte de işaretli gelir).
      topluOdeme: topluTercihOku(row.id)
    })
    setOdemeModal({ clientId: row.id, name: row.name || row.company || 'Musteri', kalem, varsayilanTutar, mevcut, donemKey, musteri: row })
    setTopluBekleyenListe(topluBekleyenOku(row.id))
    setFormError('')
  }

  // GİB'e gönderilmiş e-SMM taslağında yer alan ödeme düzeltilemez/silinemez.
  // Müşteri bilgisi, paylaşılan ödeme penceresi dışından (Defter Tasdik /
  // Önceki Dönem listeleri) da çağrılabildiği için dışarıdan verilebilir.
  const odemeFaturalandiMi = async (mp, musteriArg = null, clientIdArg = null) => {
    const musteri = musteriArg || odemeModal?.musteri
    const clientId = clientIdArg || odemeModal?.clientId
    if (!mp || !musteri) return false
    try {
      const satici = await faturaKesenGetir(musteri.office_id).catch(() => null)
      const idler = await esmmGonderilmisOdemeIdleri({
        clientId,
        tarih: mp.odeme_tarihi,
        satici
      })
      return idler.has(String(mp.id))
    } catch {
      return false
    }
  }

  // GİB'e gönderilmiş taslakta yer alan kayıtlar için düzenlemeyi engeller.
  const odemeDuzenlemeUygun = async (mp, musteriArg = null, clientIdArg = null) => {
    if (!mp) return false
    if (await odemeFaturalandiMi(mp, musteriArg, clientIdArg)) {
      alert('Bu ödeme GİB’e gönderilmiş bir e-SMM taslağında yer alıyor. Kesilmiş fatura geri alınamaz; ödeme kaydı buradan düzeltilemez. Düzeltme için e-SMM/fatura tarafında işlem yapılmalı.')
      return false
    }
    return true
  }

  // Düzenleme formunu kayıtla doldurur.
  const duzenlemeFormuDoldur = (mp, kalemArg = null) => {
    const kalem = kalemArg ?? odemeModal?.kalem
    // 2.8.452: Defter Tasdik güncellemesinde makbuz yenilenirken WhatsApp
    // gönderimi de bekleniyor; bu kalemde varsayılan açık. Diğer kalemlerde
    // (e-SMM taslağı) yanlışlıkla mükerrer mesaj gitmesin diye kapalı kalır.
    const defterKalem = /^Defter Tasdik/.test(String(kalem || ''))
    setDuzenlenenOdeme(mp)
    setOdemeForm({
      tutar: formatTurkishInput(mp.tutar),
      odeme_tipi: mp.odeme_tipi || 'nakit',
      odeme_tarihi: mp.odeme_tarihi || new Date().toISOString().split('T')[0],
      aciklama: mp.aciklama || '',
      mesajGonder: defterKalem,
      faturaTaslak: true,
      topluOdeme: false
    })
    setFormError('')
    // Pencere kısa ekranlarda kaydırılabildiği için tutar alanını görünür alana getir.
    requestAnimationFrame(() => {
      odemeTutarRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      odemeTutarRef.current?.focus({ preventScroll: true })
    })
  }

  // Mevcut ödeme kaydını düzelt: formu kayıtla doldur, Kaydet yerine Güncelle.
  const openOdemeDuzenle = async (mp) => {
    if (!(await odemeDuzenlemeUygun(mp))) return false
    duzenlemeFormuDoldur(mp)
    return true
  }

  // Defter Tasdik / Önceki Dönem penceresindeki kayıt satırından doğrudan düzelt.
  // Önce yetki/fatura kontrolü yapılır; engel yoksa ödeme penceresi düzenleme
  // kipinde açılır (böylece yanlışlıkla yeni ödeme formu görünmez).
  const openKayitDuzenle = async (row, kalem, mp) => {
    if (!(await odemeDuzenlemeUygun(mp, row, row.id))) return false
    openOdemeModal(row, kalem)
    duzenlemeFormuDoldur(mp, kalem)
    return true
  }

  const iptalOdemeDuzenle = () => {
    if (!odemeModal) return
    openOdemeModal(odemeModal.musteri, odemeModal.kalem)
  }

  const kapatOdemeModal = () => {
    setOdemeModal(null)
    setDuzenlenenOdeme(null)
  }

  // ---- TOPLU ÖDEME: bekleyenleri tek WhatsApp mesajıyla gönderme ----
  useEffect(() => { setTopluBekleyenOzet(topluBekleyenTumu()) }, [])

  const topluKutuDegistir = (deger) => {
    const acik = deger === true
    setOdemeForm(f => ({ ...f, topluOdeme: acik }))
    if (odemeModal?.clientId != null) topluTercihYaz(odemeModal.clientId, acik)
  }

  const topluBekleyenleriSimdiGonder = async () => {
    const clientId = odemeModal?.clientId
    const row = odemeModal?.musteri
    if (clientId == null || !row) return
    const liste = topluBekleyenOku(clientId)
    if (!liste.length) { setTopluBekleyenListe([]); return }
    setTopluOdemeGonderiyor(true)
    try {
      // Güncel borç özeti (normal ödeme mesajıyla aynı hesap)
      let ozet = row
      try {
        const [f, p] = await Promise.all([getAllAccountingFees(), getAllPayments()])
        setFees(f)
        setPayments(p)
        const fee = f.find(kayit => kayit.client_id === row.id) || null
        ozet = hesaplaBorcOzeti(fee, p.filter(kayit => kayit.client_id === row.id), new Date(), row, yil)
      } catch (e) { console.warn('Toplu ödeme özeti hesaplanamadı:', e?.message || e) }
      const aylikTutarlar = ozet.aylikTutarlar || row.aylikTutarlar || {}
      const mesaj = topluOdemeBilgiMesaji({ ad: row.name || row.company || 'Değerli Müşterimiz', odemeler: liste, aylikTutarlar, ozet })
      if (!mesaj) throw new Error('Gönderilecek ödeme bulunamadı.')
      await odemeMesajiGonderWhatsApp({
        client: row,
        clientId: row.id,
        message: mesaj,
        yil: liste[0]?.yil || yil,
        ay: null
      })
      topluBekleyenTemizle(clientId)
      setTopluBekleyenListe([])
      setTopluBekleyenOzet(topluBekleyenTumu())
      bildirimSonucuGoster({ baslik: 'Toplu ödeme mesajı gönderildi.', notlar: [`${liste.length} ödeme tek WhatsApp mesajında iletildi.`] })
    } catch (e) {
      bildirimSonucuGoster({ baslik: 'Toplu ödeme mesajı gönderilemedi.', notlar: [String(e?.message || e)] })
    } finally { setTopluOdemeGonderiyor(false) }
  }

  const topluBekleyenleriTemizle = () => {
    const clientId = odemeModal?.clientId
    if (clientId == null) return
    if (!window.confirm(`Bu mükellef için toplu mesajda bekleyen ${topluBekleyenListe.length} ödeme listeden çıkarılacak (ödeme kayıtları silinmez). Emin misiniz?`)) return
    topluBekleyenTemizle(clientId)
    setTopluBekleyenListe([])
    setTopluBekleyenOzet(topluBekleyenTumu())
  }

  // Yanlis isaretlenen odemeyi sil
  const handleSilPayment = async (paymentId) => {
    const silinen = odemeModal?.mevcut?.find(x => x.id === paymentId) || null
    if (silinen && await odemeFaturalandiMi(silinen)) {
      alert('Bu ödeme GİB’e gönderilmiş bir e-SMM taslağında yer alıyor. Kesilmiş fatura geri alınamaz; ödeme kaydı silinemez. Düzeltme için e-SMM/fatura tarafında işlem yapılmalı.')
      return
    }
    if (!confirm('Bu ödeme kaydını silmek istediğinizden emin misiniz?')) return
    try {
      await deletePayment(paymentId)
      const p = await getAllPayments()
      setPayments(p)
      if (duzenlenenOdeme?.id === paymentId) {
        setDuzenlenenOdeme(null)
        setOdemeForm(f => ({ ...f, tutar: '', aciklama: '' }))
      }
      setOdemeModal(m => {
        if (!m) return m
        return { ...m, mevcut: donemOdemeleri(p.filter(x => x.client_id === m.clientId), m.donemKey) }
      })
      // Aynı güne ait diğer ödemeler varsa tek e-SMM taslağını yeniden hesapla.
      if (silinen && odemeModal?.musteri) {
        try {
          const satici = await faturaKesenGetir(odemeModal.musteri.office_id).catch(() => null)
          await esmmTaslakBirlestir({
            client: odemeModal.musteri,
            clientId: odemeModal.clientId,
            tarih: silinen.odeme_tarihi,
            aylikTutarlar: odemeModal.musteri.aylikTutarlar || {},
            satici
          })
        } catch (e) {
          console.warn('e-SMM taslağı güncellenemedi:', e?.message || e)
        }
      }
    } catch (err) {
      alert('Ödeme silinemedi: ' + (err.message || 'Bilinmeyen hata'))
    }
  }

  const kalemBaslik = (kalem) => typeof kalem === 'number' ? `${AYLER[kalem - 1]} ${yil}`
    : kalem === 'Defter Tasdik' ? tasdikDonemi(yil) : normalizeDonem(kalem).replace('Onceki Donem', 'Önceki Dönem')
  const kalemEtiket = (kalem) => /^Onceki Donem(?: [1-9]\d{3})?$/.test(kalem) ? 'Önceki Dönem Borcu'
    : String(kalem).startsWith('Defter Tasdik') ? 'Defter Tasdik' : 'Aylık Ücret'

  // İşlem sonucu bandını göster ve (uzun listede kalınmışsa) görünür alana getir.
  const bildirimSonucuGoster = (sonuc) => {
    setBildirimSonuc(sonuc)
    requestAnimationFrame(() => {
      document.getElementById('odeme-islem-sonuc')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    })
  }

  const saveOdeme = async (event) => {
    event.preventDefault()
    if (!odemeModal) return
    const tutar = parseTurkishNumber(odemeForm.tutar)
    if (!tutar || tutar <= 0) {
      setFormError('Geçerli bir tutar girin. Örn: 8.000,00')
      return
    }
    setSaving(true)
    setFormError('')
    try {
      const kalem = odemeModal.kalem
      const donem = odemeModal.donemKey
      const aciklamaDefault = typeof kalem === 'number' ? `${AYLER[kalem - 1]} ${yil} Muhasebe Ucreti` : `${kalem} Odemesi`
      const oncekiYil = /^Onceki Donem ([1-9]\d{3})$/.exec(donem)?.[1]
      const odeme = {
        tutar,
        odeme_tipi: odemeForm.odeme_tipi,
        odeme_tarihi: odemeForm.odeme_tarihi || new Date().toISOString().split('T')[0],
        aciklama: odemeForm.aciklama || aciklamaDefault
      }
      const duzenleme = duzenlenenOdeme
      const eskiTarih = duzenleme?.odeme_tarihi || null
      const eklenenIdler = []
      if (duzenleme) {
        const guncellenen = await updatePayment(duzenleme.id, {
          tutar,
          odeme_tipi: odeme.odeme_tipi,
          odeme_tarihi: odeme.odeme_tarihi,
          aciklama: odeme.aciklama
        })
        // Tablo, ağ/özet yenilemesini beklemeden hemen güncel değeri göstersin.
        if (guncellenen) {
          setPayments(liste => liste.map(kayit => kayit.id === guncellenen.id ? { ...kayit, ...guncellenen } : kayit))
        }
        if (guncellenen?.id) eklenenIdler.push(guncellenen.id)
      } else if (oncekiYil) {
        const kayit = await addPreviousYearPayment(odemeModal.clientId, Number(oncekiYil), odeme)
        if (kayit?.id) eklenenIdler.push(kayit.id)
        else if (kayit?.payment_id) eklenenIdler.push(kayit.payment_id)
      } else {
        const kayit = await addPayment({
          ...odeme,
          client_id: odemeModal.clientId,
          odeme_kanali: 'manuel',
          durum: 'onaylandi',
          donem
        })
        if (kayit?.id) eklenenIdler.push(kayit.id)
      }
      const mesajGonder = odemeForm.mesajGonder
      const faturaTaslak = odemeForm.faturaTaslak
      // Defter Tasdik ödemeleri e-SMM'ye HİÇ girmez (makbuz düzenlenir);
      // bu yüzden her durumda "hariç" işaretlenir.
      const defterKalem = /^Defter Tasdik/.test(String(kalem))
      if (eklenenIdler.length) {
        await faturaHaricIsaretle({
          clientId: odemeModal.clientId,
          odemeIds: eklenenIdler,
          haric: defterKalem ? true : !faturaTaslak
        }).catch(() => {})
      }
      const musteri = odemeModal.musteri
      const topluClientId = odemeModal.clientId
      // Toplu ödeme: aynı mükellefe girilen ödemeler biriktirilir; "Toplu ödeme"
      // kutusu işaretsiz bırakılan son ödemede birikenler TEK WhatsApp mesajıyla gider.
      const topluDefterYilEs = /^Defter Tasdik(?: ([1-9]\d{3}))?$/.exec(String(kalem))
      const topluItem = topluOdemeKaydi({
        kalem,
        donem,
        tutar,
        yil,
        defterYil: topluDefterYilEs?.[1] ? Number(topluDefterYilEs[1]) : yil,
        odemeTarihi: odeme.odeme_tarihi,
        aciklama: odemeForm.aciklama || ''
      })
      const bekleyenOnce = topluBekleyenOku(topluClientId)
      const topluGonderim = duzenleme ? null : {
        biriktir: odemeForm.topluOdeme === true,
        mesajGonder,
        bekleyen: bekleyenOnce,
        guncelItem: topluItem
      }
      setOdemeModal(null)
      setDuzenlenenOdeme(null)
      const baslik = duzenleme ? `${kalemBaslik(kalem)} ödemesi güncellendi` : `${kalemBaslik(kalem)} ödemesi kaydedildi`
      if (mesajGonder || faturaTaslak || bekleyenOnce.length || topluGonderim?.biriktir) bildirimSonucuGoster({ baslik: `${baslik} — mesaj/makbuz hazırlanıyor…`, notlar: [] })
      try {
        const notlar = await odemeSonrasiBildirimler({
          row: musteri,
          kalem,
          tutar,
          donem,
          mesajGonder,
          faturaTaslak,
          odemeTipi: odeme.odeme_tipi,
          odemeTarihi: odeme.odeme_tarihi,
          eskiOdemeTarihi: eskiTarih,
          topluGonderim
        })
        setTopluBekleyenListe(topluBekleyenOku(topluClientId))
        setTopluBekleyenOzet(topluBekleyenTumu())
        if (duzenleme) notlar.unshift('Mevcut ödeme kaydı güncellendi; yeni ödeme satırı oluşturulmadı.')
        bildirimSonucuGoster({ baslik: `${baslik}.`, notlar })
      } catch (bildirimHatasi) {
        // Ödeme güncellemesi zaten kaydedildi; mesaj/fatura hatası bunu geri almaz.
        bildirimSonucuGoster({
          baslik: `${baslik}.`,
          notlar: ['Ödeme kaydedildi; ancak mesaj/fatura hazırlığı tamamlanamadı: ' + (bildirimHatasi?.message || bildirimHatasi)]
        })
      }
    } catch (err) {
      setFormError(err?.message || 'Ödeme kaydedilemedi.')
    } finally {
      setSaving(false)
    }
  }

  // Ödeme kaydından sonra: güncel borç dökümüyle WhatsApp bilgi mesajı ve
  // e-SMM fatura taslağı (seçilenlere göre).
  // DEFTER TASDİK (Dijital Dönüşüm Katkı Payı) İSTİSNASI: bu ödemeler e-SMM'ye
  // DAHİL EDİLMEZ. Bunun yerine A4 PDF MAKBUZ üretilir; e-posta ile ek olarak
  // gönderilir, WhatsApp'a bilgi metni gider.
  const odemeSonrasiBildirimler = async ({ row, kalem, tutar, donem, mesajGonder, faturaTaslak, odemeTarihi = null, eskiOdemeTarihi = null, odemeTipi = 'nakit', topluGonderim = null }) => {
    const notlar = []
    const tasdikEslesme = /^Defter Tasdik(?: ([1-9]\d{3}))?$/.exec(String(kalem))
    const oncekiEslesme = /^Onceki Donem(?: ([1-9]\d{3}))?$/.exec(String(donem || ''))
    const tur = tasdikEslesme ? 'defter' : typeof kalem === 'number' ? 'aylik' : 'onceki'
    const defterYil = tasdikEslesme?.[1] ? Number(tasdikEslesme[1]) : yil
    const oncekiYil = oncekiEslesme?.[1] ? Number(oncekiEslesme[1]) : null

    // Güncel borç: ödeme sonrası kayıtlardan yeniden hesaplanır.
    let ozet = row
    try {
      const [f, p] = await Promise.all([getAllAccountingFees(), getAllPayments()])
      setFees(f)
      setPayments(p)
      const fee = f.find(kayit => kayit.client_id === row.id) || null
      ozet = hesaplaBorcOzeti(fee, p.filter(kayit => kayit.client_id === row.id), new Date(), row, yil)
    } catch (e) {
      console.warn('Ödeme sonrası borç özeti hesaplanamadı:', e)
    }

    const aylikTutarlar = ozet.aylikTutarlar || row.aylikTutarlar || {}

    // ---- TOPLU ÖDEME ----
    // biriktir: "Toplu ödeme" işaretli -> WhatsApp mesajı şimdi gönderilmez,
    // ödeme bekleyen listeye eklenir. İşaretsiz son ödemede: bekleyenler
    // (+ mesaj gönder seçiliyse bu ödeme) TEK WhatsApp mesajıyla gider.
    const toplu = topluGonderim || null
    let topluBekleyenGonderilecek = null
    if (toplu) {
      if (toplu.biriktir) {
        if (toplu.mesajGonder) {
          const yeniListe = [...toplu.bekleyen, toplu.guncelItem]
          topluBekleyenYaz(row.id, yeniListe)
          notlar.push(`WhatsApp ödeme mesajı şimdi gönderilmedi; toplu ödemeye eklendi (${yeniListe.length} ödeme bekliyor). Aynı mükellefe girilen son ödemede "Toplu ödeme" işareti kaldırılınca tek WhatsApp mesajıyla gönderilecek.`)
        }
      } else if (toplu.bekleyen.length) {
        topluBekleyenGonderilecek = [
          ...toplu.bekleyen,
          ...(toplu.mesajGonder && toplu.guncelItem ? [toplu.guncelItem] : [])
        ]
      }
    }
    const topluMesajGonder = async () => {
      if (!topluBekleyenGonderilecek?.length) return
      const liste = topluBekleyenGonderilecek
      const topluMesaj = topluOdemeBilgiMesaji({
        ad: row.name || row.company || 'Değerli Müşterimiz',
        odemeler: liste,
        aylikTutarlar,
        ozet
      })
      if (!topluMesaj) return
      try {
        const sonuc = await odemeMesajiGonderWhatsApp({
          client: row,
          clientId: row.id,
          message: topluMesaj,
          yil: liste[0]?.yil || defterYil,
          ay: null
        })
        topluBekleyenTemizle(row.id)
        notlar.push(`Toplu ödeme mesajı gönderildi: ${liste.length} ödeme tek WhatsApp mesajında iletildi (${sonuc?.adet || 1} numara).`)
      } catch (e) {
        // Gönderilemedi: kalemler kaybolmasın; birikenler sonraki denemede gitsin.
        topluBekleyenYaz(row.id, liste)
        notlar.push('Toplu ödeme mesajı gönderilemedi: ' + (e?.message || e))
      }
    }
    const topluIleGonderilecek = !!topluBekleyenGonderilecek
    const topluErtelendi = !!(toplu && toplu.biriktir && mesajGonder)

    // ---- DEFTER TASDİK: MAKBUZ AKIŞI (e-SMM yok) ----
    if (tur === 'defter') {
      let makbuz = null
      if (faturaTaslak) {
        try {
          const kesen = await faturaKesenGetir(row.office_id).catch(() => null)
          makbuz = await defterMakbuzuHazirla({
            musteri: row,
            clientId: row.id,
            yil: defterYil,
            tutar,
            odemeSekli: odemeSekliEtiketi(odemeTipi),
            tarih: odemeTarihi ? new Date(`${String(odemeTarihi).slice(0, 10)}T12:00:00`) : new Date(),
            kesen
          })
          notlar.push(`Makbuz hazırlandı: ${makbuz.makbuzNo} (${fmt(makbuz.tutar)} TL)` +
            (makbuz.url ? '' : ' — ancak PDF dosyası yüklenemedi.'))
          // Gönderilen mesajlar listesinde makbuz satırı (PDF bağlantısı message_id'de)
          await odemeGonderimKaydet({
            clientId: row.id,
            channel: 'fatura',
            status: 'hazir',
            documentType: MAKBUZ_LOG_TURU,
            year: defterYil,
            month: null,
            belgeUrl: makbuz.url || ''
          })
        } catch (e) {
          notlar.push('Makbuz hazırlanamadı: ' + (e?.message || e))
        }
      } else {
        notlar.push('Bu ödeme için makbuz hazırlanmadı.')
      }

      // WhatsApp: makbuz PDF'i hazırsa DOSYA olarak gider; değilse bilgi metni.
      if (mesajGonder && !topluIleGonderilecek && !topluErtelendi) {
        const belgeVar = !!makbuz?.url
        const waMesaj = defterMakbuzMesaji({
          ad: row.name || row.company || 'Değerli Müşterimiz',
          yil: defterYil,
          tutar,
          tarih: odemeTarihi ? new Date(`${String(odemeTarihi).slice(0, 10)}T12:00:00`) : new Date(),
          kanal: belgeVar ? 'dosya' : 'whatsapp',
          makbuzNo: makbuz?.makbuzNo || ''
        })
        try {
          const waSonuc = await odemeMesajiGonderWhatsApp({
            client: row,
            clientId: row.id,
            message: waMesaj,
            yil: defterYil,
            ay: null,
            belge: belgeVar ? { url: makbuz.url, ad: makbuz.dosyaAdi } : null
          })
          if (belgeVar && waSonuc?.belge) {
            notlar.push(`WhatsApp makbuz PDF olarak gönderildi (${waSonuc.adet} numara).`)
          } else if (belgeVar && waSonuc?.linkYedek) {
            notlar.push('WhatsApp\'ta belge gönderilemedi; makbuz LİNKİ gönderildi. Yardımcı programı güncelleyin (2.8.440+).')
          } else if (belgeVar) {
            notlar.push('WhatsApp bilgi mesajı gönderildi; belge iletilemedi.')
          } else {
            notlar.push('WhatsApp makbuz bilgi mesajı gönderildi.')
          }
        } catch (e) {
          notlar.push('WhatsApp mesajı gönderilemedi: ' + (e?.message || e))
        }
      }

      // E-posta: PDF ekli
      if (makbuz?.url) {
        const mailMesaj = defterMakbuzMesaji({
          ad: row.name || row.company || 'Değerli Müşterimiz',
          yil: defterYil,
          tutar,
          tarih: odemeTarihi ? new Date(`${String(odemeTarihi).slice(0, 10)}T12:00:00`) : new Date(),
          kanal: 'email',
          makbuzNo: makbuz.makbuzNo
        })
        try {
          await odemeMesajiGonderMail({
            client: row,
            clientId: row.id,
            message: mailMesaj,
            yil: defterYil,
            ay: null,
            konu: defterMakbuzKonusu(defterYil),
            ekler: [{ url: makbuz.url, name: makbuz.dosyaAdi }]
          })
          notlar.push('Makbuz PDF\'i e-posta ile gönderildi (ek: ' + makbuz.dosyaAdi + ').')
        } catch (e) {
          notlar.push('Makbuz e-postası gönderilemedi: ' + (e?.message || e) +
            ' — PDF hazır: ' + makbuz.dosyaAdi)
        }
      } else if (makbuz) {
        notlar.push('PDF dosyası yüklenemediği için e-posta gönderilmedi.')
      }

      // Bu günün e-SMM taslağını yeniden hesapla: defter tasdik kalemi
      // taslakta kalmasın (daha önce eklenmiş olabilir).
      try {
        const satici = await faturaKesenGetir(row.office_id).catch(() => null)
        await esmmTaslakBirlestir({
          client: row,
          clientId: row.id,
          tarih: odemeTarihi || new Date(),
          aylikTutarlar,
          satici,
          eskiTarih: eskiOdemeTarihi
        })
        notlar.push('Defter tasdik ödemesi e-SMM taslağına dahil edilmedi.')
      } catch { /* taslak yoksa sessiz geç */ }
      await topluMesajGonder()
      return notlar
    }

    const aylar = tur === 'aylik'
      ? kapsananAylar({ baslangicAy: kalem, tutar, aylikTutarlar })
      : []
    const mesaj = odemeBilgiMesaji({
      ad: row.name || row.company || 'Değerli Müşterimiz',
      tur,
      yil: defterYil,
      aylar,
      oncekiYil,
      tutar,
      ozet
    })

    if (mesajGonder && !topluIleGonderilecek && !(toplu && toplu.biriktir)) {
      try {
        await odemeMesajiGonderWhatsApp({
          client: row,
          clientId: row.id,
          message: mesaj,
          yil: defterYil,
          ay: typeof kalem === 'number' ? kalem : null
        })
        notlar.push('WhatsApp ödeme bilgi mesajı gönderildi.')
      } catch (e) {
        notlar.push('WhatsApp mesajı gönderilemedi: ' + (e?.message || e))
      }
    }
    // e-SMM taslağı: fatura seçeneği işaretliyse hazırlanır; işaretsiz ödeme
    // (yukarıda kalıcı olarak hariç tutuldu) birleşik faturaya girmez. Yine de
    // günün taslağı yeniden hesaplanır ki işaretsiz ödeme varsa çıkarılsın.
    if (faturaTaslak) {
      try {
        const satici = await faturaKesenGetir(row.office_id).catch(() => null)
        const birlesik = await esmmTaslakBirlestir({
          client: row,
          clientId: row.id,
          tarih: odemeTarihi || new Date(),
          aylikTutarlar,
          satici,
          eskiTarih: eskiOdemeTarihi
        })
        if (birlesik?.atlandi) {
          notlar.push('Bu güne ait ödemeler daha önce e-SMM taslağına işlenmiş; mükerrer fatura olmaması için taslak değiştirilmedi.')
        } else if (birlesik) {
          await odemeGonderimKaydet({
            clientId: row.id,
            channel: 'fatura',
            status: 'hazir',
            documentType: 'esmm_taslak',
            year: defterYil,
            month: typeof kalem === 'number' ? kalem : null
          })
          if (birlesik.adet > 1) {
            notlar.push(`Aynı gün yapılan ${birlesik.adet} ödeme tek e-SMM taslağında birleştirildi (toplam ${fmt(birlesik.tutar)} TL; ${birlesik.aciklama}).`)
          } else {
            notlar.push(satici?.unvan ? `e-SMM taslağı, faturayı kesen ${satici.unvan} adına kayıtlı taslaklara eklendi (alıcı: ${row.name || row.company || '-'}).` : 'e-SMM fatura taslağı hazırlandı.')
          }
        }
      } catch (e) {
        notlar.push('Fatura taslağı hazırlanamadı: ' + (e?.message || e))
      }
    } else {
      // Fatura istenmedi: o günün mevcut taslağı varsa işaretsiz ödeme
      // çıkarılsın diye sessizce yeniden hesapla.
      try {
        const satici = await faturaKesenGetir(row.office_id).catch(() => null)
        await esmmTaslakBirlestir({
          client: row,
          clientId: row.id,
          tarih: odemeTarihi || new Date(),
          aylikTutarlar,
          satici,
          eskiTarih: eskiOdemeTarihi
        })
      } catch { /* taslak yoksa/oluşturamazsa sessiz geç */ }
      notlar.push('Bu ödeme e-SMM fatura taslağına dahil edilmedi.')
    }
    await topluMesajGonder()
    return notlar
  }

  const mesajListesiniAc = async () => {
    setMesajListesiAcik(true)
    setMesajListesiYukleniyor(true)
    try {
      setMesajListesi(await odemeGonderimleriGetir({ limit: 500 }))
    } catch (e) {
      console.error('Gönderilen mesajlar yüklenemedi:', e)
      setMesajListesi([])
    } finally {
      setMesajListesiYukleniyor(false)
    }
  }

  const mesajKaydiSil = async (kayit) => {
    const musteri = musteriById.get(String(kayit.client_id))
    const ad = musteri ? (musteri.company || musteri.name) : `Müşteri ${kayit.client_id}`
    const tarih = kayit.sent_at ? new Date(kayit.sent_at).toLocaleString('tr-TR') : '-'
    if (!window.confirm(`Bu mesaj kaydı silinsin mi?\n\n${tarih} • ${ad}\n\nNot: Kayıt yalnızca bu listeden silinir; WhatsApp/Mail geçmişi ve e-SMM taslağı etkilenmez.`)) return
    try {
      await odemeGonderimSil(kayit.id)
      setMesajListesi((liste) => liste.filter((k) => k.id !== kayit.id))
    } catch (e) {
      alert('Mesaj kaydı silinemedi: ' + (e?.message || e))
    }
  }

  // ============ ONLINE ODEME LINKI ============
  const openLinkForm = async (row) => {
    setSelectedClient(row)
    const ozet = hesaplaBorcOzeti(row.fee, row.clientPayments, new Date(), row)
    const tutar = ozet.kalanBorc > 0 ? Math.round(ozet.kalanBorc) : 0
    setLinkAmount(tutar > 0 ? String(tutar) : '')
    setLinkUrl('')
    setLinkError('')
    let bankInfo = null
    try { bankInfo = await getBankInfo() } catch { /* banka satiri atlanir */ }
    const mesaj = buildBorcMesaji({
      clientName: row?.name || row?.company || '',
      fee: row?.fee,
      ozet,
      bankInfo,
      linkUrl: '',
      imza: false
    })
    setLinkMessage(`${mesaj}\nKredi Kartı ile ödeme yapmak için linke tıklayın:`)
    setShowLinkModal(true)
  }

  const sendLinkViaEmail = async () => {
    if (!linkUrl) return
    if (!selectedClient?.email) {
      alert('Musterinin e-posta adresi kayitli degil. Musteri kartindan e-posta girin.')
      return
    }
    setLinkSending('mail')
    try {
      const fullMessage = `${linkMessage.trim()}\n${linkUrl}\n\nSaygılarımızla,\nSmmm Aziz Koray Çilekci\nMUBİS ERP`
      await sendEmail({
        toEmail: selectedClient.email,
        toName: selectedClient.name || selectedClient.company || '',
        subject: 'Online Odeme Linki - Muhasebe Ucreti',
        message: fullMessage,
        clientId: selectedClient.id,
        tumAdresler: true
      })
      alert('Odeme linki e-posta ile gonderildi.')
    } catch (err) {
      alert('Mail gonderilemedi: ' + (err.message || 'Bilinmeyen hata'))
    } finally {
      setLinkSending('')
    }
  }

  const sendLinkViaWhatsApp = async () => {
    if (!linkUrl) return
    // Elle gönderim: müşterinin otomatik bildirim izni burada engel DEĞİL.
    // WA işaretli tüm numaralara gönderilir.
    const numaralar = musteriWhatsAppNumaralari(selectedClient)
    const phone = numaralar[0]?.phone || selectedClient?.phone || selectedClient?.telefon || ''
    if (!phone) {
      alert('Musterinin telefon numarasi kayitli degil. Musteri kartindan telefon girin.')
      return
    }
    setLinkSending('whatsapp')
    try {
      const fullMessage = `${linkMessage.trim()}\n${linkUrl}\n\nSaygılarımızla,\nSmmm Aziz Koray Çilekci\nMUBİS ERP`
      const settings = await getSettings().catch(() => null)
      const channel = getWhatsAppChannel(settings)
      if (channel === 'web') {
        const waSonuc = await openWhatsAppWeb({
          phone,
          message: fullMessage,
          clientId: selectedClient.id,
          tumNumaralar: true
        })
        if (waSonuc?.ok !== true) {
          await logWhatsAppWebSend({
            clientId: selectedClient.id,
            target: phone,
            status: 'failed',
            errorMessage: waSonuc?.not || waSonuc?.reason || ''
          })
          throw new Error(waSonuc?.not || waSonuc?.reason || 'WhatsApp gonderilemedi')
        }
        await logWhatsAppWebSend({
          clientId: selectedClient.id,
          target: phone,
          status: 'pending'
        })
        alert('WhatsApp işlemi başlatıldı; mesajın gönderildiğini WhatsApp üzerinden kontrol edin.')
      } else {
        await sendShareDocumentsViaWhatsApp({ phone, message: fullMessage, settings })
        alert(channel === 'api' ? 'Mesaj WhatsApp API tarafından kabul edildi. Teslim durumu ayrıca doğrulanmalıdır.' : 'WhatsApp işlemi başlatıldı; mesajın gönderildiğini kontrol edin.')
      }
    } catch (err) {
      alert('WhatsApp gonderilemedi: ' + (err.message || 'Bilinmeyen hata'))
    } finally {
      setLinkSending('')
    }
  }

  const createPaymentLink = async (event) => {
    event.preventDefault()
    if (!selectedClient?.id) return
    setLinkUrl('')
    const tutar = parseTurkishNumber(linkAmount)
    if (!tutar || tutar <= 0) {
      setLinkError('Gecerli bir tutar girin. Orn: 5.000,00')
      return
    }
    if (linkProvider === 'eft') {
      setLinkError('Aktif odeme saglayicisi EFT/Havale olarak secilmis. Ayarlar > Odeme Kurulusu bolumunden PayTR\'i secin.')
      return
    }
    setLinkLoading(true)
    setLinkError('')
    try {
      // Link ile tahsilat PayTR Link API uzerinden yapilir
      const res = await fetch('/api/paytr-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: tutar,
          clientId: selectedClient.id,
          customerName: selectedClient.name || selectedClient.company || '',
          customerEmail: selectedClient.email || '',
          description: 'Muhasebe Ucreti Odemesi'
        })
      })
      const data = await res.json()
      if (data.success && data.paymentUrl) {
        setLinkUrl(data.paymentUrl)
        navigator.clipboard.writeText(data.paymentUrl).catch(() => {})
      } else {
        setLinkError(data.error || 'Link olusturulamadi')
      }
    } catch (err) {
      setLinkError('Hata: ' + (err.message || 'Bilinmeyen hata'))
    } finally {
      setLinkLoading(false)
    }
  }

  // ============ EXCEL AKTAR ============
  // PDF ile BİREBİR aynı düzen: aynı sütunlar, aynı kısaltmalar, aynı renkler.
  // Türkçe karakterler korunur; tutarlar sayı olarak yazılır (toplanabilir).
  const exportExcel = async () => {
    const RENK = {
      baslik: '1E3A8A',
      altlik: '1E3A5F',
      cizgi: 'E1E8F5',
      odendi: '16A34A',
      kismi: 'CA8A04',
      tahsilat: 'CA8A04',
      bekliyor: 'CA8A04',
      geciken: 'DC2626',
      kapali: '787878',
      acilmadi: '969696',
      yeni: '2563EB',
      yok: '787878',
      kalanVar: 'B91C1C',
      kalanYok: '969696',
      gri: '6E6E6E'
    }
    const AY_KOD = { odendi: '✓', kismi: 'K', tahsilat: 'T', bekliyor: 'B', geciken: 'G', kapali: '–', acilmadi: '·', yeni: 'Y', yok: '' }
    const ayKisa = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara']
    const sutunSayisi = 21 // 0..20
    const baslikSatiri = 5 // 0-tabanlı: 6. satır (1. açıklamalar, 2. boşluk)
    const veriBaslangic = baslikSatiri + 1
    const toplam = (alan) => rows.reduce((sum, row) => sum + (Number(row[alan]) || 0), 0)
    const tasdikToplam = rows.reduce((sum, row) => sum + tasdikKalan(row), 0)

    const aoa = [
      [`Muhasebe Hizmet Bedeli Takibi — ${yil}`],
      [`Rapor tarihi: ${new Date().toLocaleDateString('tr-TR')}  ·  ${rows.length} müşteri`],
      ['Kısaltmalar:  ✓ Ödendi    K Kısmi    T Ödeme var    B Bekliyor    G Geciken    – Kapalı    · Açılmadı    Y Yeni müşteri    (tutarlar TL)'],
      ['Sütunlar: Tasdik = yıl bazlı defter tasdik KALANI · Dönem = bu yıl aylık ücret kalanı · Toplam = ödenmemiş borç (ödenen dahil tahakkuk değil) · Kalan = ödenmemiş toplam borç'],
      [],
      ['#', 'Müşteri', 'Aylık', 'Tasdik', 'Önceki', 'Dönem', 'Toplam', ...ayKisa, 'Ödenen', 'Kalan'],
      ...rows.map((row, index) => [
        index + 1,
        row.name || row.company || '-',
        Number(row.aylikUcret) || 0,
        tasdikKalan(row),
        Number(row.oncekiKalan) || 0,
        Number(row.donemBorc) || 0,
        Math.max(0, Number(row.kalan) || 0),
        ...AYLER.map((_, monthIndex) => AY_KOD[monthStatus(row, monthIndex + 1)] || ''),
        Number(row.odenen) || 0,
        Number(row.kalan) || 0
      ]),
      ['', 'Aylık Tahsilat', '', '', '', '', '', ...aylikTahsilatlar, aylikTahsilatToplam, ''],
      ['', 'GENEL TOPLAM', toplam('aylikUcret'), tasdikToplam, toplam('oncekiKalan'), toplam('donemBorc'), rows.reduce((s, row) => s + Math.max(0, Number(row.kalan) || 0), 0),
        ...AYLER.map(() => ''), toplam('odenen'), toplam('kalan')]
    ]

    const ws = XLSX.utils.aoa_to_sheet(aoa, { cellStyles: true })
    const sonSatir = aoa.length
    const sonVeri = veriBaslangic + rows.length - 1
    const setStil = (r, c, stil) => {
      const adres = XLSX.utils.encode_cell({ r, c })
      if (!ws[adres]) ws[adres] = { t: 's', v: '' }
      ws[adres].s = { ...(ws[adres].s || {}), ...stil }
    }
    const kenar = { style: 'thin', color: { rgb: RENK.cizgi } }
    const kutu = { top: kenar, bottom: kenar, left: kenar, right: kenar }

    // Sütun genişlikleri (PDF oranlarıyla aynı sıra)
    ws['!cols'] = [
      { wch: 4 },   // #
      { wch: 34 },  // Müşteri
      { wch: 12 }, { wch: 11 }, { wch: 11 }, { wch: 12 }, { wch: 13 }, // Aylık..Toplam
      ...ayKisa.map(() => ({ wch: 5.5 })),                              // 12 ay
      { wch: 12 }, { wch: 13 }                                          // Ödenen, Kalan
    ]
    ws['!rows'] = [{ hpt: 26 }, { hpt: 15 }, { hpt: 15 }, { hpt: 15 }, { hpt: 6 }, { hpt: 26 }]

    // Başlık / alt başlık / açıklama birleştirme
    ws['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: sutunSayisi - 1 } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: sutunSayisi - 1 } },
      { s: { r: 2, c: 0 }, e: { r: 2, c: sutunSayisi - 1 } },
      { s: { r: 3, c: 0 }, e: { r: 3, c: sutunSayisi - 1 } }
    ]

    // Başlık satırları
    setStil(0, 0, { font: { bold: true, sz: 14, color: { rgb: RENK.baslik } }, alignment: { vertical: 'center' } })
    setStil(1, 0, { font: { sz: 9, color: { rgb: RENK.gri } } })
    setStil(2, 0, { font: { sz: 9, italic: true, color: { rgb: RENK.gri } } })
    setStil(3, 0, { font: { sz: 9, italic: true, color: { rgb: RENK.gri } } })

    // Tablo başlığı
    for (let c = 0; c < sutunSayisi; c++) {
      setStil(baslikSatiri, c, {
        font: { bold: true, sz: 9, color: { rgb: 'FFFFFF' } },
        fill: { fgColor: { rgb: RENK.baslik } },
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
        border: kutu
      })
    }

    const sayiBicimi = '#,##0;[Red]-#,##0;"-"'
    const tutarSutunlari = [2, 3, 4, 5, 6, 19, 20]

    // Veri satırları
    for (let i = 0; i < rows.length; i++) {
      const r = veriBaslangic + i
      const row = rows[i]
      for (let c = 0; c < sutunSayisi; c++) {
        const dikey = { vertical: 'center' }
        const hiza = c === 0 ? 'center' : c === 1 ? 'left' : (c >= 7 && c <= 18 ? 'center' : 'right')
        setStil(r, c, {
          font: { sz: 9 },
          alignment: { horizontal: hiza, ...dikey },
          border: kutu
        })
      }
      // Tutar hücreleri: sayı biçimi
      for (const c of tutarSutunlari) {
        const adres = XLSX.utils.encode_cell({ r, c })
        if (ws[adres]) {
          ws[adres].t = 'n'
          ws[adres].z = sayiBicimi
          ws[adres].s = { ...(ws[adres].s || {}), numFmt: sayiBicimi }
        }
      }
      // Ay durum hücreleri: renk (PDF ile aynı)
      for (let mi = 0; mi < 12; mi++) {
        const durum = monthStatus(row, mi + 1)
        const renk = RENK[durum] || RENK.yok
        setStil(r, 7 + mi, { font: { sz: 10, bold: durum === 'geciken', color: { rgb: renk } } })
      }
      // Kalan sütunu: 0 ise soluk gri, varsa kırmızı (PDF ile aynı)
      setStil(r, 20, {
        font: { sz: 9, bold: Number(row.kalan) !== 0, color: { rgb: Number(row.kalan) === 0 ? RENK.kalanYok : RENK.kalanVar } }
      })
      // Müşteri adı: taşmasın
      setStil(r, 1, { alignment: { horizontal: 'left', vertical: 'center', wrapText: false } })
    }

    // Alt toplamlar (Aylık Tahsilat + GENEL TOPLAM)
    for (let r = sonVeri + 1; r < sonSatir; r++) {
      for (let c = 0; c < sutunSayisi; c++) {
        setStil(r, c, {
          font: { bold: true, sz: 9, color: { rgb: 'FFFFFF' } },
          fill: { fgColor: { rgb: RENK.altlik } },
          alignment: { horizontal: c === 1 ? 'left' : 'right', vertical: 'center' },
          border: kutu
        })
      }
      for (const c of tutarSutunlari) {
        const adres = XLSX.utils.encode_cell({ r, c })
        if (ws[adres]) {
          ws[adres].t = 'n'
          ws[adres].z = sayiBicimi
          ws[adres].s = { ...(ws[adres].s || {}), numFmt: sayiBicimi }
        }
      }
      // Ay sütunlarındaki tahsilat tutarları da sayı kalsın
      for (let mi = 0; mi < 12; mi++) {
        const adres = XLSX.utils.encode_cell({ r, c: 7 + mi })
        if (ws[adres] && ws[adres].t === 'n') {
          ws[adres].z = '#,##0;[Red]-#,##0;"-"'
          ws[adres].s = { ...(ws[adres].s || {}), numFmt: '#,##0;[Red]-#,##0;"-"' }
        }
      }
    }

    ws['!autofilter'] = { ref: `A${baslikSatiri + 1}:U${sonVeri + 1}` }

    const wb = XLSX.utils.book_new()
    wb.Props = { Title: `Muhasebe Hizmet Bedeli Takibi ${yil}`, Subject: 'Müşteri bazlı ödeme özeti', Author: 'MUBİS ERP' }
    XLSX.utils.book_append_sheet(wb, ws, 'Ödeme Özeti')

    // Başlık satırını + ilk iki sütunu sabitle. xlsx-js-style "!freeze"
    // yazmadığı için dosya üretildikten sonra sheetView'a pane eklenir.
    const dosyaAdi = `muhasebe_hizmet_bedeli_${yil}.xlsx`
    const mib = XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
    try {
      const zip = await JSZip.loadAsync(mib)
      const yol = 'xl/worksheets/sheet1.xml'
      const dosya = zip.file(yol)
      if (dosya) {
        let xml = await dosya.async('string')
        const pane = `<pane xSplit="2" ySplit="${veriBaslangic}" topLeftCell="C${veriBaslangic + 1}" activePane="bottomRight" state="frozen"/>`
        const secim = `<selection pane="bottomRight" activeCell="C${veriBaslangic + 1}" sqref="C${veriBaslangic + 1}"/>`
        if (/<sheetView[^>]*\/>/.test(xml)) {
          xml = xml.replace(/<sheetView([^>]*)\/>/, `<sheetView$1>${pane}${secim}</sheetView>`)
        } else {
          xml = xml.replace(/<sheetView([^>]*)>/, `<sheetView$1>${pane}${secim}`)
        }
        zip.file(yol, xml)
      }
      const yeni = await zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const url = URL.createObjectURL(yeni)
      const a = document.createElement('a')
      a.href = url
      a.download = dosyaAdi
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 4000)
    } catch {
      // Sabitleme eklenemezse normal dosya indirilir.
      XLSX.writeFile(wb, dosyaAdi)
    }
  }

  // ============ PDF AKTAR ============
  // A4 YATAY (841.9 x 595.3 pt). Kenar 24 pt -> kullanilabilir ~794 pt.
  // Sutun genislikleri ELLE sabitlenir ve toplam tam sayfaya oturur; boylece
  // uzun tutar/isim/ay metinleri satiri TASIRMAZ (noWrap + ellipsize).
  const exportPDF = async () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' })

    const font = await loadTurkishFont()
    const fontName = font ? 'DejaVuSans' : 'helvetica'
    if (font) {
      doc.addFileToVFS('DejaVuSans.ttf', font.base64)
      // Aynı TTF hem normal hem BOLD olarak kaydedilir. autoTable başlık
      // hücrelerini varsayılan olarak 'bold' çizer; yalnızca 'normal'
      // kaydedildiğinde başlıkta Türkçe karakterler bozuluyordu (M■?teri).
      doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal')
      doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'bold')
    }
    const t = (v) => (font || typeof v !== 'string') ? v : trAscii(v)

    const SAYFA_W = doc.internal.pageSize.getWidth()
    const SAYFA_H = doc.internal.pageSize.getHeight()
    const KENAR = 24

    // --- Kisaltmalar: hucreye sigacak sekilde ---
    // Ay hücresi tek karakter (açıklama alt legend'de)
    const AY_KOD = {
      odendi: { k: '✓', renk: [22, 163, 74] },
      kismi: { k: 'K', renk: [202, 138, 4] },
      tahsilat: { k: 'T', renk: [202, 138, 4] },
      bekliyor: { k: 'B', renk: [202, 138, 4] },
      geciken: { k: 'G', renk: [220, 38, 38] },
      kapali: { k: '–', renk: [120, 120, 120] },
      acilmadi: { k: '·', renk: [150, 150, 150] },
      yeni: { k: 'Y', renk: [37, 99, 235] },
      yok: { k: '', renk: [120, 120, 120] }
    }
    const ayKisa = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara']
    // Tutar: kurus yok, binlik ayrac '; 0 -> '-'
    const para = (n) => {
      const v = Number(n || 0)
      if (!v) return '-'
      return Math.round(v).toLocaleString('tr-TR')
    }
    // Dar hucre (ay sutunu / alt toplam) icin: 1M+ -> 1,2M
    const paraKisa = (n) => {
      const v = Number(n || 0)
      if (!v) return '-'
      if (Math.abs(v) >= 1000000) return (v / 1000000).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + 'M'
      return Math.round(v).toLocaleString('tr-TR')
    }
    // Isim: hücreye sığacak şekilde kısalt (çok uzun unvanlar)
    const isimKisa = (ad, maxKar = 22) => {
      const s = String(ad || '').replace(/\s+/g, ' ').trim()
      return s.length > maxKar ? s.slice(0, maxKar - 1).trimEnd() + '…' : s
    }

    // --- Baslik (her sayfada) ---
    const baslikCiz = () => {
      doc.setFont(fontName, 'normal')
      doc.setFontSize(13)
      doc.setTextColor(30, 58, 138)
      doc.text(t(`Muhasebe Hizmet Bedeli Takibi — ${yil}`), KENAR, 26)
      doc.setFontSize(7.5)
      doc.setTextColor(110)
      doc.text(t(`Rapor: ${new Date().toLocaleDateString('tr-TR')}  ·  ${rows.length} müşteri`), KENAR, 38)
    }

    // --- Sutun tanimlari: hepsi sabit, toplam = kullanilabilir genislik (794pt) ---
    // 14+92+46+40+40+46+48+ (12x30=360) +46+50 = 782pt
    const AY_W = 30
    const kolonlar = [
      { w: 14, halign: 'right' },   // 0 #
      { w: 92, halign: 'left' },    // 1 Müşteri
      { w: 46, halign: 'right' },   // 2 Aylık
      { w: 40, halign: 'right' },   // 3 Tasdik
      { w: 40, halign: 'right' },   // 4 Önceki
      { w: 46, halign: 'right' },   // 5 Dönem
      { w: 48, halign: 'right' },   // 6 Toplam
      ...Array.from({ length: 12 }, () => ({ w: AY_W, halign: 'center' })), // 7-18
      { w: 46, halign: 'right' },   // 19 Ödenen
      { w: 50, halign: 'right' }    // 20 Kalan
    ]
    const toplamW = kolonlar.reduce((s, k) => s + k.w, 0)
    const kullanilabilir = SAYFA_W - KENAR * 2
    // Toplam sayfaya tam oturmuyorsa oransal daralt
    const olcek = toplamW > kullanilabilir ? kullanilabilir / toplamW : 1
    const columnStyles = {}
    kolonlar.forEach((k, i) => {
      columnStyles[i] = {
        cellWidth: Math.floor(k.w * olcek * 100) / 100,
        halign: k.halign,
        overflow: 'ellipsize',
        noWrap: true
      }
    })

    const head = [[
      t('#'), t('Müşteri'), t('Aylık'), t('Tasdik'), t('Önceki'),
      t('Dönem'), t('Toplam'),
      ...ayKisa.map(a => t(a)),
      t('Ödenen'), t('Kalan')
    ]]

    const body = rows.map((r, i) => [
      i + 1,
      isimKisa(r.name || r.company || '-'),
      para(r.aylikUcret),
      para(tasdikKalan(r)),
      para(r.oncekiKalan),
      para(r.donemBorc),
      para(Math.max(0, Number(r.kalan) || 0)),
      ...AYLER.map((_, mi) => {
        const durum = monthStatus(r, mi + 1)
        return (AY_KOD[durum] || AY_KOD.yok).k
      }),
      para(r.odenen),
      para(r.kalan)
    ].map(v => t(v)))

    const foot = [
      [t(''), t('Aylık Tahsilat'), t(''), t(''), t(''), t(''), t(''),
        ...aylikTahsilatlar.map(x => t(x > 0 ? paraKisa(x) : '-')), t(para(aylikTahsilatToplam)), t('')],
      [t(''), t('GENEL TOPLAM'),
        t(para(altToplamlar.aylikUcret)),
        t(para(altToplamlar.defterTasdik)),
        t(para(altToplamlar.oncekiDonem)),
        t(para(altToplamlar.donemBorc)),
        t(para(altToplamlar.toplamBorc)),
        ...AYLER.map(() => t('')),
        t(para(altToplamlar.odenen)),
        t(para(altToplamlar.kalan))]
    ]

    const hucreRengi = (r, ayNo) => (AY_KOD[monthStatus(r, ayNo)] || AY_KOD.yok).renk

    autoTable(doc, {
      head,
      body,
      foot,
      startY: 46,
      margin: { left: KENAR, right: KENAR, top: 46, bottom: 28 },
      tableWidth: kullanilabilir,
      styles: {
        font: fontName,
        fontSize: 6.6,
        cellPadding: { top: 2.2, right: 2, bottom: 2.2, left: 2 },
        overflow: 'ellipsize',
        noWrap: true,
        lineColor: [225, 232, 245],
        lineWidth: 0.4,
        valign: 'middle'
      },
      headStyles: {
        font: fontName,
        fontStyle: 'normal',
        fillColor: [30, 58, 138],
        textColor: 255,
        fontSize: 6.2,
        halign: 'center',
        valign: 'middle',
        cellPadding: { top: 3, right: 1.2, bottom: 3, left: 1.2 },
        overflow: 'ellipsize',
        noWrap: true
      },
      footStyles: {
        font: fontName,
        fontStyle: 'normal',
        fillColor: [30, 58, 95],
        textColor: 255,
        fontSize: 5.8,
        cellPadding: { top: 2.5, right: 1.2, bottom: 2.5, left: 1.2 },
        overflow: 'ellipsize',
        noWrap: true
      },
      columnStyles,
      // Sayfa basina baslik + alt legend
      didDrawPage: () => {
        baslikCiz()
        // Legend (kisaltma aciklamasi)
        doc.setFont(fontName, 'normal')
        doc.setFontSize(6.2)
        doc.setTextColor(110)
        const legend = '✓ Ödendi   K Kısmi   T Ödeme var   B Bekliyor   G Geciken   – Kapalı   · Açılmadı   Y Yeni müşteri   Tasdik = tasdik kalanı   Toplam = ödenmemiş borç (ödenen hariç)   (tutarlar TL)'
        doc.text(t(legend), KENAR, SAYFA_H - 12)
        const sayfa = doc.internal.getNumberOfPages()
        doc.text(t(`Sayfa ${sayfa}`), SAYFA_W - KENAR, SAYFA_H - 12, { align: 'right' })
      },
      didParseCell: (data) => {
        // Geciken/odenen ay hucrelerini renklendir
        if (data.section === 'body' && data.column.index >= 7 && data.column.index <= 18) {
          const r = rows[data.row.index]
          if (r) {
            data.cell.styles.textColor = hucreRengi(r, data.column.index - 6)
            data.cell.styles.fontStyle = 'normal'
          }
        }
        // Musteri adi hucresi: sola yasli, tasma yok
        if (data.section === 'body' && data.column.index === 1) {
          data.cell.styles.halign = 'left'
        }
        // Kalan sutunu: 0 ise soluk
        if (data.section === 'body' && data.column.index === 20) {
          const r = rows[data.row.index]
          if (r && Number(r.kalan) === 0) data.cell.styles.textColor = [150, 150, 150]
          else data.cell.styles.textColor = [185, 28, 28]
        }
      }
    })

    // Tek sayfaysa bile alt legend cizilsin (didDrawPage ilk sayfada da cagrilir)
    doc.save(`muhasebe_hizmet_bedeli_${yil}.pdf`)
  }

  // ============ ÖDEME TAKİP DÖKÜMLERİ ============
  const odemeTakipExcel = () => {
    const basliklar = ['#', 'Tarih', 'Müşteri', 'Dönem', 'Ücret Türü', 'Ödeme Şekli', 'Açıklama', 'Tutar (TL)']
    const aoa = [
      [`Ödeme Takip — ${odemeTakipDonemEtiketi}`],
      [`Rapor tarihi: ${new Date().toLocaleDateString('tr-TR')}  ·  ${odemeTakipKayitlari.length} kayıt  ·  Toplam ₺ ${fmt(odemeTakipToplam)}`],
      ['Tahsil edilen defter tasdik, muhasebe ücreti ve önceki dönem ödemeleri tahsil tarihine göre listelenir.'],
      [],
      basliklar,
      ...odemeTakipKayitlari.map((k, i) => [
        i + 1, k.tarih?.etiket || '-', k.musteri, k.donem, k.tur, k.sekil, k.aciklama, k.tutar
      ]),
      ['', '', '', '', '', '', 'GENEL TOPLAM', odemeTakipToplam]
    ]
    const ws = XLSX.utils.aoa_to_sheet(aoa, { cellStyles: true })
    const veriBaslangic = 5
    const sonVeri = veriBaslangic + odemeTakipKayitlari.length - 1
    const setStil = (r, c, stil) => {
      const adres = XLSX.utils.encode_cell({ r, c })
      if (!ws[adres]) ws[adres] = { t: 's', v: '' }
      ws[adres].s = { ...(ws[adres].s || {}), ...stil }
    }
    ws['!cols'] = [
      { wch: 5 }, { wch: 13 }, { wch: 38 }, { wch: 22 },
      { wch: 18 }, { wch: 15 }, { wch: 30 }, { wch: 16 }
    ]
    ws['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 7 } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: 7 } },
      { s: { r: 2, c: 0 }, e: { r: 2, c: 7 } }
    ]
    setStil(0, 0, { font: { bold: true, sz: 14, color: { rgb: '1E3A8A' } }, alignment: { vertical: 'center' } })
    setStil(1, 0, { font: { sz: 10, color: { rgb: '6E6E6E' } } })
    setStil(2, 0, { font: { sz: 9, color: { rgb: '6E6E6E' } } })
    for (let c = 0; c < basliklar.length; c++) {
      setStil(4, c, {
        font: { bold: true, color: { rgb: 'FFFFFF' } },
        fill: { fgColor: { rgb: '1E3A8A' } },
        alignment: { horizontal: c === 7 ? 'right' : 'left', vertical: 'center' }
      })
    }
    const paraFormati = '#,##0.00;[Red]-#,##0.00;"-"'
    for (let r = veriBaslangic; r <= sonVeri + 1; r++) {
      const adres = XLSX.utils.encode_cell({ r, c: 7 })
      if (!ws[adres]) ws[adres] = { t: 'n', v: 0 }
      ws[adres].z = paraFormati
      if (r === sonVeri + 1) {
        for (let c = 0; c < basliklar.length; c++) {
          setStil(r, c, { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '1E3A5F' } } })
        }
      }
    }
    ws['!autofilter'] = { ref: `A5:H${Math.max(sonVeri + 1, 5)}` }
    const wb = XLSX.utils.book_new()
    wb.Props = { Title: `Ödeme Takip ${odemeTakipDonemEtiketi}`, Subject: 'Tahsil edilen defter tasdik ve muhasebe ücretleri', Author: 'MUBİS ERP' }
    XLSX.utils.book_append_sheet(wb, ws, 'Ödeme Takip')
    XLSX.writeFile(wb, `${odemeTakipDosyaAdi}.xlsx`)
  }

  const odemeTakipPDF = async () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' })
    const font = await loadTurkishFont()
    const fontName = font ? 'DejaVuSans' : 'helvetica'
    if (font) {
      doc.addFileToVFS('DejaVuSans.ttf', font.base64)
      doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal')
      doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'bold')
    }
    const t = (v) => (font || typeof v !== 'string') ? v : trAscii(v)
    const KENAR = 28
    const baslikCiz = () => {
      doc.setFont(fontName, 'normal')
      doc.setFontSize(13)
      doc.setTextColor(30, 58, 138)
      doc.text(t(`Ödeme Takip — ${odemeTakipDonemEtiketi}`), KENAR, 26)
      doc.setFontSize(8)
      doc.setTextColor(110)
      doc.text(t(`Rapor: ${new Date().toLocaleDateString('tr-TR')}  ·  ${odemeTakipKayitlari.length} kayıt  ·  Toplam ₺ ${fmt(odemeTakipToplam)}`), KENAR, 39)
      doc.text(t('Tahsil edilen defter tasdik, muhasebe ücreti ve önceki dönem ödemeleri tahsil tarihine göredir.'), KENAR, 51)
    }
    autoTable(doc, {
      startY: 62,
      head: [[t('#'), t('Tarih'), t('Müşteri'), t('Dönem'), t('Ücret Türü'), t('Ödeme Şekli'), t('Açıklama'), t('Tutar (TL)')]],
      body: odemeTakipKayitlari.map((k, i) => [
        String(i + 1), t(k.tarih?.etiket || '-'), t(k.musteri), t(k.donem),
        t(k.tur), t(k.sekil), t(k.aciklama), fmt(k.tutar)
      ]),
      foot: [['', '', '', '', '', '', t('GENEL TOPLAM'), fmt(odemeTakipToplam)]],
      theme: 'grid',
      styles: { font: fontName, fontSize: 8, cellPadding: 4, overflow: 'line' },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
      footStyles: { fillColor: [30, 58, 95], textColor: 255, fontStyle: 'bold' },
      columnStyles: {
        0: { cellWidth: 26, halign: 'right' },
        1: { cellWidth: 60 },
        2: { cellWidth: 175 },
        3: { cellWidth: 110 },
        4: { cellWidth: 95 },
        5: { cellWidth: 80 },
        6: { cellWidth: 130 },
        7: { cellWidth: 90, halign: 'right' }
      },
      margin: { left: KENAR, right: KENAR, top: 62, bottom: 30 },
      didDrawPage: baslikCiz
    })
    const sayfaSayisi = doc.internal.getNumberOfPages()
    for (let i = 1; i <= sayfaSayisi; i++) {
      doc.setPage(i)
      doc.setFont(fontName, 'normal')
      doc.setFontSize(7.5)
      doc.setTextColor(120)
      doc.text(t(`Sayfa ${i}/${sayfaSayisi}`), doc.internal.pageSize.getWidth() - KENAR, doc.internal.pageSize.getHeight() - 12, { align: 'right' })
    }
    doc.save(`${odemeTakipDosyaAdi}.pdf`)
  }

  const hucreStil = (durum) => {
    switch (durum) {
      case 'odendi': return 'text-green-400'
      case 'bekliyor': return 'text-yellow-400'
      case 'kismi': return 'text-orange-400'
      case 'tahsilat': return 'text-blue-300'
      case 'geciken': return 'text-red-400'
      default: return 'text-gray-600'
    }
  }

  // ============ TOPLU BORC BILDIRIMI ============
  const toggleSecim = (id) => setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])

  const tumunuSec = () => setSelectedIds(selectedIds.length === rows.length ? [] : rows.map(r => r.id))

  const kuyruguAyarla = (kuyruk) => {
    kuyrukRef.current = kuyruk
    if (ekranAcikRef.current) setGonderimKuyrugu(kuyruk)
  }

  const handleTopluGonder = (channel) => {
    if (!selectedIds.length || calisiyorRef.current) return
    const liste = selectedIds.map(id => {
      const client = clients.find(item => String(item.id) === String(id))
      return { clientId: id, clientName: client?.company || client?.name || 'Müşteri', durum: 'bekliyor', aciklama: '' }
    })
    durdurRef.current = false
    setOtomatikGonder(false)
    kuyruguAyarla({ channel, liste, mod: '', durduruldu: false })
  }

  const kuyrukDurumunuGuncelle = (index, durum) => {
    const kuyruk = kuyrukRef.current
    if (!kuyruk) return
    const liste = [...kuyruk.liste]
    liste[index] = { ...liste[index], ...durum }
    kuyruguAyarla({ ...kuyruk, liste })
  }

  const kuyrukMesajiGonder = async (item, durduruldu, mod, channel) => {
    const client = await getClient(item.clientId)
    if (durduruldu()) return { durum: 'bekliyor', aciklama: 'Gönderim durduruldu' }
    // Elle/kuyrukla yapılan ödeme gönderimidir; otomatik bildirim izni engel değil.
    const adresler = odemeGonderimAdresleri(client, channel)
    // 2.8.485: WhatsApp'ta müşteri kartındaki grup ayarı ("Sadece gruba gönder" /
    // "Müşteri + grup") borç hatırlatma mesajında da geçerlidir.
    const waHedef = channel === 'whatsapp' ? whatsappBorcHedefleri(client) : null
    if (channel === 'whatsapp') {
      if (!waHedef.hedefler.length) {
        return { durum: 'atlandi', aciklama: waHedef.hata || 'WhatsApp numarası yok' }
      }
    } else if (!adresler.length) {
      return { durum: 'atlandi', aciklama: 'E-posta adresi yok' }
    }
    const payload = mod === 'test' ? null : await buildDebtPayload(item.clientId)
    if (durduruldu()) return { durum: 'bekliyor', aciklama: 'Gönderim durduruldu' }
    if (mod !== 'test' && !payload) return { durum: 'atlandi', aciklama: 'Borç yok veya borç bilgisi alınamadı' }
    const mesaj = mod === 'test' ? ODEME_TEST_MESAJI : payload.message
    if (channel === 'whatsapp') {
      const settings = await getSettings()
      if (durduruldu()) return { durum: 'bekliyor', aciklama: 'Gönderim durduruldu' }
      // 2.8.434: Müşterinin TÜM WhatsApp numaralarına gönderilir (ana numara +
      // iletişim kartındaki ek numaralar). Önceden yalnızca ilk numaraya
      // gidiyordu; ek numaralar sessizce atlanıyordu.
      const webKanal = getWhatsAppChannel(settings) === 'web'
      const hedefler = waHedef.hedefler
      let basariliTel = 0
      let otomatikTel = 0
      const telHatalar = []
      let sonTeslim = 'gonderildi'
      for (const hedef of hedefler) {
        if (durduruldu()) break
        const hedefAdi = hedef.grup ? `grup:${hedef.grup}` : hedef.phone
        try {
          let sonuc
          if (hedef.grup) {
            if (!webKanal) {
              throw new Error('Grup gönderimi yalnız WhatsApp Web kanalında desteklenir')
            }
            sonuc = await openWhatsAppWeb({
              grup: hedef.grup,
              message: mesaj,
              fallbackOnHelperFailure: false
            })
          } else {
            sonuc = await sendShareDocumentsViaWhatsApp({ phone: hedef.phone, message: mesaj, settings, fallbackOnHelperFailure: false })
          }
          if (sonuc?.ok === false) {
            if (webKanal) {
              await logWhatsAppWebSend({
                clientId: item.clientId, beyanType: 'muhasebe_borc',
                documentType: mod === 'test' ? 'test' : 'borc_bildirimi',
                target: hedefAdi, status: 'failed',
                errorMessage: sonuc.not || sonuc.reason || 'Gonderim dogrulanamadi'
              }).catch(() => {})
            }
            telHatalar.push(`${hedef.etiket}: ${sonuc.not || sonuc.reason || 'doğrulanamadı'}`)
            continue
          }
          basariliTel++
          if (sonuc?.otomatik !== false) otomatikTel++
          if (sonuc?.teslimDurumu && sonuc.teslimDurumu !== 'bekliyor') sonTeslim = sonuc.teslimDurumu
          if (webKanal) {
            await logWhatsAppWebSend({
              clientId: item.clientId, beyanType: 'muhasebe_borc',
              documentType: mod === 'test' ? 'test' : 'borc_bildirimi',
              target: hedefAdi, status: sonuc?.otomatik ? 'sent' : 'pending'
            })
          }
        } catch (e) {
          telHatalar.push(`${hedef.etiket}: ${e?.message || 'gönderilemedi'}`)
        }
      }
      if (!basariliTel) {
        throw new Error(telHatalar[0] || 'WhatsApp gönderimi doğrulanamadı')
      }
      if (webKanal && !otomatikTel) {
        return { durum: 'bekliyor_onay', aciklama: 'WhatsApp açıldı; gönderim doğrulanmadı' }
      }
      // 2.8.394: teslim durumu (gonderildi / iletildi / okundu) kuyruk satirina
      // tasinir; arayuz WhatsApp'taki gibi tik gosterir.
      return {
        durum: telHatalar.length ? 'kismi' : 'gonderildi',
        teslim: sonTeslim,
        aciklama: telHatalar.length
          ? `${basariliTel}/${hedefler.length} hedefe gönderildi. ${telHatalar[0]}`
          : (hedefler.length > 1 ? `${hedefler.length} hedefe gönderildi` : ''),
      }
    }
    let basarili = 0
    const hatalar = []
    for (const adres of adresler) {
      if (durduruldu()) break
      try {
        await sendEmail({ toEmail: adres, toName: item.clientName, subject: mod === 'test' ? 'MUBİS test mesajı' : 'Muhasebe Borç Hatırlatması - MUBİS ERP', message: mesaj, clientId: item.clientId, beyanType: 'muhasebe_borc', documentType: mod === 'test' ? 'test' : 'borc_bildirimi', fallbackOnHelperFailure: false })
        basarili++
      } catch (error) {
        hatalar.push(error?.message || 'Gönderim doğrulanamadı')
      }
    }
    if (!basarili && !hatalar.length) return { durum: 'bekliyor', aciklama: 'Gönderim durduruldu' }
    if (hatalar.length || basarili < adresler.length) return { durum: 'kismi', aciklama: `${basarili}/${adresler.length} adres kabul edildi. ${hatalar[0] || 'Kalan adresler durduruldu.'}` }
    return { durum: 'gonderildi', aciklama: `${basarili} adres için gönderim kabul edildi; teslim ayrıca doğrulanmalı` }
  }

  const kuyruguBaslat = async (mod) => {
    const kuyruk = kuyrukRef.current
    if (!kuyruk || calisiyorRef.current || (kuyruk.mod && kuyruk.mod !== mod)) return
    if (!kuyruk.mod && !confirm(mod === 'test'
      ? `Seçili ${kuyruk.liste.length} müşteriye gerçek test mesajı gönderilecek. Devam edilsin mi?`
      : `Seçili ${kuyruk.liste.length} müşteri için borç bildirimi gönderilecek. Devam edilsin mi?`)) return
    calisiyorRef.current = true
    durdurRef.current = false
    kuyruguAyarla({ ...kuyruk, mod, durduruldu: false })
    setTopluGonderiyor(true)
    try {
      await odemeGonderimKuyrugunuCalistir({
        liste: kuyrukRef.current.liste,
        otomatik: otomatikGonder,
        durduruldu: () => durdurRef.current,
        durumGuncelle: kuyrukDurumunuGuncelle,
        gonder: (item, durduruldu) => kuyrukMesajiGonder(item, durduruldu, mod, kuyruk.channel)
      })
    } finally {
      calisiyorRef.current = false
      if (ekranAcikRef.current) setTopluGonderiyor(false)
    }
  }

  const kuyruguDurdur = () => {
    durdurRef.current = true
    if (kuyrukRef.current) kuyruguAyarla({ ...kuyrukRef.current, durduruldu: true })
  }

  const HucreIkon = ({ durum }) => {
    switch (durum) {
      case 'odendi': return <CheckCircle className="w-4 h-4" />
      case 'bekliyor': return <Clock className="w-4 h-4" />
      case 'kismi': return <Clock className="w-4 h-4" />
      case 'tahsilat': return <DollarSign className="w-4 h-4" />
      case 'geciken': return <AlertTriangle className="w-4 h-4" />
      default: return <Minus className="w-4 h-4" />
    }
  }

  const onizlemeMusterisi = gonderimKuyrugu?.liste.find(item => item.durum === 'bekliyor')
  useEffect(() => {
    let aktif = true
    if (!onizlemeMusterisi || topluGonderiyor || gonderimKuyrugu?.mod === 'test') {
      setMesajOnizleme('')
      return () => { aktif = false }
    }
    setMesajOnizleme('Mesaj hazırlanıyor...')
    buildDebtPayload(onizlemeMusterisi.clientId, { paymentLink: false }).then(payload => {
      if (aktif) setMesajOnizleme(payload?.message || 'Borç yok veya borç bilgisi alınamadı.')
    }).catch(() => { if (aktif) setMesajOnizleme('Mesaj önizlemesi hazırlanamadı.') })
    return () => { aktif = false }
  }, [onizlemeMusterisi?.clientId, topluGonderiyor, gonderimKuyrugu?.mod])

  const kuyruktaBekleyen = gonderimKuyrugu?.liste.filter(item => item.durum === 'bekliyor').length || 0
  // 2.8.394: kuyruk tamamlandi mi? (bekleyen yok ve en az bir islem yapildi)
  const kuyrukTamamlandi = !!gonderimKuyrugu && kuyruktaBekleyen === 0 &&
    gonderimKuyrugu.liste.some(item => ['gonderildi', 'hata', 'atlandi', 'kismi', 'bekliyor_onay'].includes(item.durum))
  const kuyrukOzet = (() => {
    if (!gonderimKuyrugu) return null
    const say = (...d) => gonderimKuyrugu.liste.filter(i => d.includes(i.durum)).length
    return {
      gonderildi: say('gonderildi'),
      hata: say('hata'),
      atlandi: say('atlandi'),
      kismi: say('kismi'),
      toplam: gonderimKuyrugu.liste.length,
    }
  })()
  const kuyrukDurumEtiketleri = { bekliyor: 'Bekliyor', gonderiliyor: 'Gönderiliyor', gonderildi: 'Gönderildi', bekliyor_onay: 'Gönderim doğrulanmadı', atlandi: 'Atlandı', kismi: 'Kısmen tamamlandı', hata: 'Hata' }
  // 2.8.394: WhatsApp'taki gibi teslim tiki — tek tik: gönderildi,
  // çift tik: iletildi, mavi çift tik: okundu.
  const kuyrukTiki = (teslim) => {
    const d = String(teslim || 'gonderildi')
    if (d === 'okundu') return <CheckCheck className="w-4 h-4 text-sky-400" title="Okundu" aria-label="Okundu" />
    if (d === 'iletildi') return <CheckCheck className="w-4 h-4 text-gray-400" title="İletildi" aria-label="İletildi" />
    if (d === 'bekliyor') return <Clock className="w-4 h-4 text-gray-500" title="Bekliyor" aria-label="Bekliyor" />
    return <Check className="w-4 h-4 text-gray-400" title="Gönderildi" aria-label="Gönderildi" />
  }

  return (
    <div className="max-w-[1800px] mx-auto px-3 sm:px-4 lg:px-6 py-8">
      {/* Baslik ve kontroller */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <div className="shrink-0">
          <h1 className="text-2xl xl:text-3xl font-bold text-white flex items-center gap-2.5">
            <DollarSign className="w-7 h-7 text-yellow-400 shrink-0" />
            <span>Muhasebe Hizmet Bedeli Takibi</span>
          </h1>
          <p className="text-gray-400 mt-1 text-sm">Müşterilerinizin aylık muhasebe ödemelerini kolayca takip edin.</p>
        </div>
        <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-1 min-w-0">
          <select value={yil} onChange={(e) => { setYil(Number(e.target.value)); setSelectedIds([]) }}
            className="bg-blue-900/30 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-yellow-400 shrink-0 whitespace-nowrap">
            {Array.from({ length: 4 }, (_, i) => nowY - 2 + i).map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <button onClick={() => setBuAyVurgu(!buAyVurgu)}
            className={`px-3 py-2 rounded-lg text-sm font-medium border transition-colors shrink-0 whitespace-nowrap ${buAyVurgu ? 'bg-yellow-500/20 border-yellow-500/50 text-yellow-400' : 'bg-blue-900/30 border-blue-700/50 text-gray-300 hover:text-white'}`}>
            Bu Ay
          </button>
          <select value={filter} onChange={(e) => setFilter(e.target.value)}
            className="bg-blue-900/30 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-yellow-400 shrink-0 whitespace-nowrap">
            <option value="all">Tümü</option>
            <option value="borcu_var">Borçlu</option>
            <option value="borcu_yok">Borcu Yok</option>
          </select>
          <button onClick={mesajListesiniAc} className="bg-blue-800/60 text-white px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-1.5 hover:bg-blue-700 border border-blue-600/50 transition-colors shrink-0 whitespace-nowrap"
            title="Ödeme mesajlarının kime, hangi tarih/saatte ve hangi kanaldan gönderildiğini gösterir">
            <MessageCircle className="w-4 h-4 shrink-0" /> Gönd.Mesaj
          </button>
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                setUstDokumKonum({ top: r.bottom + 8, right: Math.max(8, window.innerWidth - r.right) })
                setUstDokumAcik(v => !v)
              }}
              aria-expanded={ustDokumAcik}
              className="bg-indigo-600 text-white px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-1.5 hover:bg-indigo-500 transition-colors shrink-0 whitespace-nowrap">
              <Download className="w-4 h-4 shrink-0" /> Döküm
              <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${ustDokumAcik ? 'rotate-180' : ''}`} />
            </button>
            {ustDokumAcik && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setUstDokumAcik(false)} />
                <div
                  className="fixed w-44 rounded-lg border border-blue-600/50 bg-blue-950 shadow-2xl overflow-hidden z-50"
                  style={{ top: `${ustDokumKonum.top}px`, right: `${ustDokumKonum.right}px` }}
                >
                  <button type="button" onClick={() => { setUstDokumAcik(false); exportExcel() }}
                    className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-white hover:bg-green-600/40 transition-colors text-left">
                    <FileSpreadsheet className="w-4 h-4 text-green-400" /> Excel Döküm
                  </button>
                  <button type="button" onClick={() => { setUstDokumAcik(false); exportPDF() }}
                    className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-white hover:bg-red-600/40 transition-colors text-left border-t border-blue-700/40">
                    <FileText className="w-4 h-4 text-red-400" /> PDF Döküm
                  </button>
                </div>
              </>
            )}
          </div>
          <button
            onClick={() => {
              setOdemeTakipYil(nowY)
              setOdemeTakipAy(String(nowM))
              setOdemeTakipTur('tumu')
              setOdemeTakipArama('')
              setOdemeTakipDokumAcik(false)
              setOncekiModalId(null)
              setTasdikModalId(null)
              setFeeModal(null)
              setOdemeModal(null)
              setMesajListesiAcik(false)
              setShowLinkModal(false)
              setOdemeTakipModal(true)
            }}
            className="bg-yellow-500 text-blue-950 px-3 py-2 rounded-lg text-sm font-semibold flex items-center gap-1.5 hover:bg-yellow-400 transition-colors shrink-0 whitespace-nowrap"
            title="Seçilen yıl ve ayda alınan defter tasdik, muhasebe ve önceki dönem ödemelerini listeler"
          >
            <CreditCard className="w-4 h-4 shrink-0" /> Ödeme Takip
          </button>
          <button
            onClick={yedekleriAc}
            className="bg-blue-800/60 text-white px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-1.5 hover:bg-blue-700 border border-blue-600/50 transition-colors shrink-0 whitespace-nowrap"
            title="Silinen veya değişen ödeme ve ücret kayıtlarını yedekten geri yükleyin"
          >
            <Clock className="w-4 h-4 shrink-0" /> Yedekler
          </button>
          {selectedIds.length > 0 && (
            <>
              <button onClick={() => handleTopluGonder('whatsapp')} disabled={topluGonderiyor}
                className="bg-green-600 text-white px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-1.5 hover:bg-green-500 disabled:opacity-50 transition-colors shrink-0 whitespace-nowrap">
                <MessageCircle className="w-4 h-4 shrink-0" /> {topluGonderiyor ? 'Gönderiliyor...' : `WhatsApp (${selectedIds.length})`}
              </button>
              <button onClick={() => handleTopluGonder('email')} disabled={topluGonderiyor}
                className="bg-blue-500 text-white px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-1.5 hover:bg-blue-400 disabled:opacity-50 transition-colors shrink-0 whitespace-nowrap">
                <Mail className="w-4 h-4 shrink-0" /> {topluGonderiyor ? 'Gönderiliyor...' : `Mail (${selectedIds.length})`}
              </button>
            </>
          )}
        </div>
      </div>

      {bildirimSonuc && (
        <div id="odeme-islem-sonuc" className="mb-4 rounded-xl border border-green-500/30 bg-green-500/10 px-4 py-3 text-sm text-green-200">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-semibold text-green-100">{bildirimSonuc.baslik}</p>
              {bildirimSonuc.notlar?.length ? (
                <ul className="mt-1 space-y-0.5 text-xs text-green-200/90">
                  {bildirimSonuc.notlar.map((not, i) => <li key={i}>• {not}</li>)}
                </ul>
              ) : (
                <p className="mt-1 text-xs text-green-200/80">Mesaj ve fatura taslağı seçilmedi.</p>
              )}
            </div>
            <button type="button" onClick={() => setBildirimSonuc(null)} className="text-green-300/70 hover:text-white" aria-label="Kapat">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Ozet kartlari */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4 my-6">
        <div className="bg-blue-800/20 rounded-xl p-4 border border-blue-700/30 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-blue-500/20 flex items-center justify-center shrink-0"><Users className="w-5 h-5 text-blue-400" /></div>
          <div>
            <p className="text-gray-400 text-xs">Toplam Müşteri</p>
            <p className="text-xl font-bold text-white">{tumSatirlar.length}</p>
          </div>
        </div>
        <div className="relative group bg-blue-800/20 rounded-xl p-4 border border-blue-700/30 flex items-center gap-3"
          title={`Önceki Dönem: ₺ ${fmt(borcDetay.oncekiDonem)}\nDefter Tasdik: ₺ ${fmt(borcDetay.defterTasdik)}\nBu Dönem (Aylık): ₺ ${fmt(borcDetay.buDonem)}`}>
          <div className="w-11 h-11 rounded-xl bg-green-500/20 flex items-center justify-center shrink-0"><DollarSign className="w-5 h-5 text-green-400" /></div>
          <div>
            <p className="text-gray-400 text-xs">Toplam Borç (Güncel Kalan)</p>
            <p className="text-xl font-bold text-white">₺ {fmt(kalanToplam)}</p>
          </div>
          <div className="pointer-events-none absolute left-0 top-full z-30 mt-2 hidden w-64 rounded-xl border border-blue-600/50 bg-blue-950/95 p-3 text-xs shadow-2xl group-hover:block">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Borç Detayı</p>
            <div className="flex items-center justify-between border-b border-blue-800/40 py-1.5">
              <span className="text-gray-400">Önceki Dönem</span>
              <span className="font-medium text-orange-300">₺ {fmt(borcDetay.oncekiDonem)}</span>
            </div>
            <div className="flex items-center justify-between border-b border-blue-800/40 py-1.5">
              <span className="text-gray-400">Defter Tasdik</span>
              <span className="font-medium text-blue-300">₺ {fmt(borcDetay.defterTasdik)}</span>
            </div>
            <div className="flex items-center justify-between border-b border-blue-800/40 py-1.5">
              <span className="text-gray-400">Bu Dönem (Aylık)</span>
              <span className="font-medium text-yellow-300">₺ {fmt(borcDetay.buDonem)}</span>
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-blue-700/50 pt-2">
              <span className="font-semibold text-white">Toplam</span>
              <span className="font-bold text-white">₺ {fmt(kalanToplam)}</span>
            </div>
          </div>
        </div>
        <div className="bg-blue-800/20 rounded-xl p-4 border border-blue-700/30 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-green-500/20 flex items-center justify-center shrink-0"><CheckCircle className="w-5 h-5 text-green-400" /></div>
          <div>
            <p className="text-gray-400 text-xs">Ödenen</p>
            <p className="text-xl font-bold text-green-400">₺ {fmt(odenenToplam)} <span className="text-xs font-normal text-gray-400">%{yuzde(odenenToplam)}</span></p>
          </div>
        </div>
        <div className="bg-blue-800/20 rounded-xl p-4 border border-blue-700/30 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-yellow-500/20 flex items-center justify-center shrink-0"><Clock className="w-5 h-5 text-yellow-400" /></div>
          <div>
            <p className="text-gray-400 text-xs">Bekleyen</p>
            <p className="text-xl font-bold text-yellow-400">₺ {fmt(bekleyenToplam)} <span className="text-xs font-normal text-gray-400">%{yuzde(bekleyenToplam)}</span></p>
          </div>
        </div>
        <div className="bg-blue-800/20 rounded-xl p-4 border border-blue-700/30 flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-red-500/20 flex items-center justify-center shrink-0"><AlertTriangle className="w-5 h-5 text-red-400" /></div>
          <div>
            <p className="text-gray-400 text-xs">Geciken</p>
            <p className="text-xl font-bold text-red-400">₺ {fmt(gecikenToplam)} <span className="text-xs font-normal text-gray-400">%{yuzde(gecikenToplam)}</span></p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-4 -mt-2 mb-6">
        <div className="bg-blue-800/20 rounded-xl p-4 border border-blue-700/30">
          <p className="text-gray-400 text-xs">{AYLER[nowM - 1]} {nowY} Müşteri</p>
          <p className="text-xl font-bold text-white">{aylikOzet.musteriSayisi}</p>
        </div>
        <div className="bg-blue-800/20 rounded-xl p-4 border border-blue-700/30">
          <p className="text-gray-400 text-xs">{AYLER[nowM - 1]} {nowY} Toplam</p>
          <p className="text-xl font-bold text-white">₺ {fmt(aylikOzet.toplam)}</p>
        </div>
        <div className="bg-blue-800/20 rounded-xl p-4 border border-blue-700/30">
          <p className="text-gray-400 text-xs">{AYLER[nowM - 1]} {nowY} Ödenen</p>
          <p className="text-xl font-bold text-green-400">₺ {fmt(aylikOzet.odenen)}</p>
        </div>
        <div className="bg-blue-800/20 rounded-xl p-4 border border-blue-700/30">
          <p className="text-gray-400 text-xs">{AYLER[nowM - 1]} {nowY} Bekleyen Onay</p>
          <p className="text-xl font-bold text-yellow-400">₺ {fmt(aylikOzet.bekleyen)}</p>
        </div>
        <div className="bg-blue-800/20 rounded-xl p-4 border border-blue-700/30">
          <p className="text-gray-400 text-xs">{AYLER[nowM - 1]} {nowY} Kalan</p>
          <p className="text-xl font-bold text-red-400">₺ {fmt(aylikOzet.kalan)}</p>
        </div>
      </div>

      {/* Arama */}
      <div className="relative max-w-md mb-4">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
        <input type="text" placeholder="Müşteri ara (ad, unvan)..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full bg-blue-900/30 border border-blue-700/50 rounded-lg py-2 pl-9 pr-3 text-white text-sm focus:outline-none focus:border-yellow-400" />
      </div>

      {/* Telefonda isim sütunu sabitlenmez; aylar yatay kaydırmayla görünür */}
      <p className="lg:hidden text-[11px] text-gray-400 mb-2">
        Ayları ve borç sütunlarını görmek için tabloyu sağa/sola kaydırın.
      </p>

      {/* Matris tablo — fareyle tutup sürükleyerek kaydırılabilir */}
      <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 overflow-hidden">
        <div ref={tabloRef} className="overflow-x-auto cursor-grab active:cursor-grabbing select-none"
          onMouseDown={tabloMouseDown} onMouseMove={tabloMouseMove} onMouseUp={tabloMouseUp} onMouseLeave={tabloMouseUp}
          onClickCapture={tabloClickKontrol}>
          <table className="w-full text-sm">
            <thead className="bg-blue-900/30">
              <tr className="text-gray-400 text-xs whitespace-nowrap">
                <th className="lg:sticky left-0 z-20 bg-[#274a8f] px-3 py-3 text-left w-12">#</th>
                <th className="lg:sticky z-20 bg-[#274a8f] px-3 py-3 text-left min-w-[180px]" style={{ left: 48 }}>
                  <span className="flex items-center gap-2">
                    <input type="checkbox" checked={rows.length > 0 && selectedIds.length === rows.length} onChange={tumunuSec}
                      className="accent-yellow-400 w-3.5 h-3.5 cursor-pointer" title="Tümünü seç / kaldır" />
                    Adı Soyadı
                  </span>
                </th>
                <th className="lg:sticky z-10 bg-[#274a8f] px-3 py-3 text-right min-w-[110px]" style={{ left: 228 }}>Aylık Ücret</th>
                <th className="lg:sticky z-10 bg-[#274a8f] px-3 py-3 text-right min-w-[110px]" style={{ left: 338 }}>Defter Tasdik</th>
                <th className="lg:sticky z-10 bg-[#274a8f] px-3 py-3 text-right min-w-[110px]" style={{ left: 448 }}>Önceki Dönem</th>
                <th className="lg:sticky z-10 bg-[#274a8f] px-3 py-3 text-right min-w-[110px]" style={{ left: 558 }}>Dönem Borcu</th>
                <th className="lg:sticky z-10 bg-[#274a8f] px-3 py-3 text-right min-w-[110px] shadow-[6px_0_10px_-4px_rgba(0,0,0,0.45)]" style={{ left: 668 }}>Toplam Borç</th>
                {AYLER.map((ay, i) => (
                  <th key={ay} className={`px-2 py-3 text-center min-w-[56px] ${buAyVurgu && yil === nowY && i + 1 === nowM ? 'bg-yellow-500/10 text-yellow-400 ring-1 ring-inset ring-yellow-500/30' : ''}`}>{ay}</th>
                ))}
                <th className="px-3 py-3 text-right">Ödenen</th>
                <th className="px-3 py-3 text-right">Kalan</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="20" className="text-center py-8 text-gray-400">Yükleniyor...</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan="20" className="text-center py-8 text-gray-500">Kayıt bulunamadı</td></tr>
              ) : (
                rows.map((r, i) => (
                  <tr key={r.id} className="border-t border-blue-700/20 hover:bg-blue-800/10 transition-colors">
                    <td className="lg:sticky left-0 z-10 bg-[#1f3d78] px-3 py-2 text-gray-500 w-12">{i + 1}</td>
                    <td className="lg:sticky z-10 bg-[#1f3d78] px-3 py-2 whitespace-nowrap min-w-[180px]" style={{ left: 48 }}>
                      <div className="flex items-center gap-2">
                        <input type="checkbox" checked={selectedIds.includes(r.id)} onChange={() => toggleSecim(r.id)}
                          className="accent-yellow-400 w-3.5 h-3.5 cursor-pointer shrink-0" />
                        <span className="text-white font-medium" title={r.name || r.company || ''}>{kisaAd(r.name || r.company || '-')}</span>
                        <button onClick={() => openLinkForm(r)} title="Online Ödeme Linki Gönder"
                          className="p-1 rounded text-purple-400 hover:bg-purple-500/20 transition-colors">
                          <CreditCard className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                    <td className="lg:sticky z-10 bg-[#1f3d78] px-3 py-2 text-right text-gray-300 whitespace-nowrap min-w-[110px]" style={{ left: 228 }}>
                      <button type="button" onClick={() => openFeeModal(r, 'aylik_ucret')} title="Aylık ücret tarifesini düzenle (ödeme kaydı için ay hücresine tıklayın)"
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-blue-700/40 hover:text-white transition-colors">
                        {r.aylikUcret > 0 ? `₺ ${fmt(r.aylikUcret)}` : <span className="text-gray-600">-</span>}
                        <Pencil className="w-3 h-3 text-blue-300/70" />
                      </button>
                    </td>
                    <td className="lg:sticky z-10 bg-[#1f3d78] px-3 py-2 text-right whitespace-nowrap min-w-[110px]" style={{ left: 338 }}>
                      {(() => {
                        const kayitlar = tasdikKayitlari(r)
                        const kalanToplam = kayitlar.reduce((toplam, kayit) => toplam + kayit.kalan, 0)
                        if (kayitlar.length) {
                          return (
                            <button onClick={() => setTasdikModalId(r.id)}
                              title={`Defter Tasdik borçları (yıl bazlı) — kalan ₺ ${fmt(kalanToplam)}`}
                              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-blue-700/40 transition-colors ${kalanToplam > 0 ? 'text-gray-300 hover:text-green-400' : 'text-green-400'}`}>
                              ₺ {fmt(kalanToplam)} <Plus className="w-3 h-3 text-green-400" />
                            </button>
                          )
                        }
                        return <span className="text-gray-600">-</span>
                      })()}
                      <button type="button" onClick={() => openFeeModal(r, 'defter_tasdik_ucreti')} title="Defter tasdik tutarını düzenle (yıl bazlı borç ve ödeme için tutara tıklayın)"
                        className="inline-flex items-center p-1 rounded text-blue-300/70 hover:text-blue-300 hover:bg-blue-700/40 transition-colors">
                        <Pencil className="w-3 h-3" />
                      </button>
                    </td>
                    <td className="lg:sticky z-10 bg-[#1f3d78] px-3 py-2 text-right whitespace-nowrap min-w-[110px]" style={{ left: 448 }}>
                      <button type="button" onClick={() => setOncekiModalId(r.id)} title="Önceki dönem borçlarını yıllara göre görüntüle"
                        className="inline-flex items-center gap-1 text-red-400 hover:text-red-300 hover:bg-blue-700/40 rounded px-1.5 py-0.5 transition-colors">
                        ₺ {fmt(r.oncekiKalan)} <Plus className="w-3 h-3 text-green-400" />
                      </button>
                      <button type="button" onClick={() => openFeeModal(r, 'onceki_donem_borc')} title="Önceki dönem borcu tutarını düzenle (yıl bazlı borç ve ödeme için tutara tıklayın)"
                        className="inline-flex items-center p-1 rounded text-blue-300/70 hover:text-blue-300 hover:bg-blue-700/40 transition-colors">
                        <Pencil className="w-3 h-3" />
                      </button>
                      {r.oncekiDonem > 0 && (
                        <button type="button" onClick={() => handleOncekiBorcSil(r)} disabled={borcSilinenId !== null}
                          title="Elle girilen önceki dönem borcunu sil" aria-label={`${r.name || r.company || 'Müşteri'}: elle girilen önceki dönem borcunu sil`}
                          className="inline-flex items-center p-1 rounded text-red-400 hover:text-red-300 hover:bg-red-500/20 transition-colors disabled:opacity-50 disabled:cursor-wait">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </td>
                    <td className="lg:sticky z-10 bg-[#1f3d78] px-3 py-2 text-right text-yellow-400 font-medium whitespace-nowrap min-w-[110px]" style={{ left: 558 }}>₺ {fmt(r.donemBorc)}</td>
                    <td className={`lg:sticky z-10 bg-[#1f3d78] px-3 py-2 text-right font-bold whitespace-nowrap min-w-[110px] shadow-[6px_0_10px_-4px_rgba(0,0,0,0.45)] ${r.kalan > 0 ? 'text-red-400' : 'text-gray-500'}`} style={{ left: 668 }} title={r.kalan > 0 ? 'Önceki dönem + defter tasdik + bu dönem ÖDENMEMİŞ toplam borç.' : `Borç yok — ödemeler düşüldü. Tahakkuk eden (ödenen dahil): ₺ ${fmt(r.toplamBorc)}`}>
                      {r.kalan > 0 ? `₺ ${fmt(r.kalan)}` : '-'}
                    </td>
                    {AYLER.map((_, mi) => {
                      const m = mi + 1
                      const durum = monthStatus(r, m)
                      return (
                        <td key={m} className={`px-1 py-2 text-center ${buAyVurgu && yil === nowY && m === nowM ? 'bg-yellow-500/5' : ''}`}>
                          {durum === 'acilmadi' ? <span className="text-xs font-semibold text-gray-400" title="Şirket bu ayda açılmamış / açılış ayı — ücret tahakkuku yok">AÇILMADI</span> : durum === 'kapali' ? <span className="text-xs font-semibold text-gray-400" title="İşyeri kapanışından sonraki ay">KAPALI</span> : durum === 'yeni' ? <span className="text-[10px] font-semibold text-blue-300" title="Ücret başlangıcından önceki ay; başka muhasebeciden devralınmış">YENİ MÜŞTERİ</span> : <button
                            onClick={() => openOdemeModal(r, m)}
                            title={`${AYLER[m - 1]} ${yil} - ${durum === 'odendi' ? 'Ödendi - tıklayıp kayıtlı ödemeyi düzeltebilirsiniz' : durum === 'kismi' ? 'Kısmi ödeme yapıldı - tıklayıp kayıtlı ödemeleri düzeltebilirsiniz' : durum === 'tahsilat' ? 'Ödeme kaydı var - tıklayıp kayıtlı ödemeyi düzeltebilirsiniz' : durum === 'bekliyor' ? 'Bekliyor - tıklayıp ödeme kaydı girin' : durum === 'geciken' ? 'Geciken - tıklayıp ödeme kaydı girin' : 'Ödeme kaydı ekle'}`}
                            className={`w-7 h-7 mx-auto rounded-full flex items-center justify-center transition-all ${hucreStil(durum)} hover:bg-blue-700/40 hover:scale-110 cursor-pointer`}
                          >
                            <HucreIkon durum={durum} />
                          </button>}
                          {r.aylikTutarlar[m] > 0 && <div className="mt-0.5 whitespace-nowrap text-[10px] text-gray-400">{fmt(r.aylikTutarlar[m])}</div>}
                          {r.pesinTahsilatlar[mi] > 0 && <div className="mt-0.5 whitespace-nowrap text-[10px] text-green-300" title="Gelecek dönem için alınan ödeme">Peşin {fmt(r.pesinTahsilatlar[mi])}</div>}
                        </td>
                      )
                    })}
                    <td className="px-3 py-2 text-right text-green-400 whitespace-nowrap">
                      {r.odenen > 0 ? `₺ ${fmt(r.odenen)}` : '-'}
                      {r.pesinToplam > 0 && <div className="text-[10px] text-green-300" title="Gelecek ayların tahsilatı; henüz tahakkuk eden borç toplamına dahil değildir">Peşin ₺ {fmt(r.pesinToplam)}</div>}
                    </td>
                    <td className={`px-3 py-2 text-right font-bold whitespace-nowrap ${r.kalan > 0 ? 'text-red-400' : r.kalan < 0 ? 'text-blue-400' : 'text-green-400'}`}>
                      {r.kalan !== 0 ? `₺ ${fmt(r.kalan)}` : '-'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot>
              {/* Alt toplamlar: Aylık Ücret · Defter Tasdik · Önceki Dönem · Toplam Borç · Ödenen · Kalan */}
              <tr className="bg-blue-900/70 border-t-2 border-blue-600/50 text-xs font-semibold">
                <td colSpan="2" className="lg:sticky left-0 z-20 bg-[#274a8f] px-3 py-2 text-right text-yellow-300 whitespace-nowrap">
                  ALT TOPLAM ({rows.length} müşteri)
                </td>
                <td className="lg:sticky z-10 bg-[#274a8f] px-3 py-2 text-right text-white whitespace-nowrap" style={{ left: 228 }}>
                  {altToplamlar.aylikUcret > 0 ? `₺ ${fmt(altToplamlar.aylikUcret)}` : '-'}
                </td>
                <td className="lg:sticky z-10 bg-[#274a8f] px-3 py-2 text-right text-white whitespace-nowrap" style={{ left: 338 }}>
                  {altToplamlar.defterTasdik > 0 ? `₺ ${fmt(altToplamlar.defterTasdik)}` : '-'}
                </td>
                <td className="lg:sticky z-10 bg-[#274a8f] px-3 py-2 text-right text-red-300 whitespace-nowrap" style={{ left: 448 }}>
                  {altToplamlar.oncekiDonem > 0 ? `₺ ${fmt(altToplamlar.oncekiDonem)}` : '-'}
                </td>
                <td className="lg:sticky z-10 bg-[#274a8f] px-3 py-2 text-right text-yellow-400 whitespace-nowrap" style={{ left: 558 }}>
                  ₺ {fmt(altToplamlar.donemBorc)}
                </td>
                <td className="lg:sticky z-10 bg-[#274a8f] px-3 py-2 text-right text-red-400 whitespace-nowrap shadow-[6px_0_10px_-4px_rgba(0,0,0,0.45)]" style={{ left: 668 }}>
                  {altToplamlar.toplamBorc !== 0 ? `₺ ${fmt(altToplamlar.toplamBorc)}` : '-'}
                </td>
                {AYLER.map((_, mi) => <td key={`alt-${mi}`} className="px-1 py-2" />)}
                <td className="px-3 py-2 text-right text-green-400 whitespace-nowrap">{altToplamlar.odenen > 0 ? `₺ ${fmt(altToplamlar.odenen)}` : '-'}</td>
                <td className={`px-3 py-2 text-right whitespace-nowrap font-bold ${altToplamlar.kalan > 0 ? 'text-red-400' : altToplamlar.kalan < 0 ? 'text-blue-400' : 'text-green-400'}`}>
                  {altToplamlar.kalan !== 0 ? `₺ ${fmt(altToplamlar.kalan)}` : '-'}
                </td>              </tr>
              <tr className="bg-blue-900/50 border-t-2 border-blue-700/40 text-[10px] sm:text-xs">
                <td colSpan="7" className="px-3 py-2 text-right text-gray-400 whitespace-nowrap">Aylık Tahsilat →</td>
                {aylikTahsilatlar.map((toplam, mi) => (
                  <td key={mi} className={`px-0.5 py-2 text-center whitespace-nowrap tabular-nums leading-tight ${toplam > 0 ? 'text-green-400 font-semibold' : 'text-gray-600'} ${buAyVurgu && yil === nowY && mi + 1 === nowM ? 'bg-yellow-500/5' : ''}`}>
                    {toplam > 0 ? fmtKisa(toplam) : '-'}
                  </td>
                ))}
                <td className="px-2 py-2 text-right text-green-400 font-bold whitespace-nowrap tabular-nums">{fmtKisa(aylikTahsilatToplam)}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Alt bilgi: renkler + genel toplamlar */}
        <div className="bg-blue-900/40 border-t border-blue-700/30 px-4 py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-xs text-gray-400">
            <span className="font-medium text-white">Durum Renkleri:</span>
            <span className="flex items-center gap-1"><CheckCircle className="w-3.5 h-3.5 text-green-400" /> Ödendi</span>
            <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5 text-yellow-400" /> Bekliyor</span>
            <span className="flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5 text-red-400" /> Geciken</span>
            <span className="flex items-center gap-1"><Minus className="w-3.5 h-3.5 text-gray-500" /> Ödeme Yok</span>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-sm">
            <div>
              <p className="text-xs text-gray-400">Aylık Ücret Toplamı</p>
              <p className="font-bold text-white">₺ {fmt(altToplamlar.aylikUcret)}</p>
            </div>
            <div>
              <p className="text-xs text-gray-400">Defter Tasdik Toplamı</p>
              <p className="font-bold text-white">₺ {fmt(altToplamlar.defterTasdik)}</p>
            </div>
            <div>
              <p className="text-xs text-gray-400">Önceki Dönem Toplamı</p>
              <p className="font-bold text-red-300">₺ {fmt(altToplamlar.oncekiDonem)}</p>
            </div>
            <div>
              <p className="text-xs text-gray-400">Genel Toplam</p>
              <p className="font-bold text-white">₺ {fmt(yillikTahsilat)}</p>
            </div>
            <div>
              <p className="text-xs text-gray-400">Toplam Ödenen</p>
              <p className="font-bold text-green-400">₺ {fmt(odenenToplam)}</p>
            </div>
            <div>
              <p className="text-xs text-gray-400">Toplam Kalan</p>
              <p className="font-bold text-red-400">₺ {fmt(yillikTahsilat - odenenToplam)}</p>
            </div>
          </div>
        </div>
      </div>
      <p className="text-gray-500 text-xs mt-2">Ay hücresine tıklayarak o ay için ödeme kaydı girebilirsiniz. Açılan penceredeki <span className="text-blue-300">Bu dönem için kayıtlı ödemeler</span> listesinde satıra veya <span className="text-blue-300">Düzelt</span> düğmesine dokunarak mevcut ödemeyi düzeltebilirsiniz. Defter Tasdik ve Önceki Dönem pencerelerinde de her yılın altında kayıtlı ödemeler ve Düzelt düğmesi görünür. Müşteri adının yanındaki kart simgesi online ödeme linki gönderir.</p>

      {oncekiModalRow && !feeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setOncekiModalId(null)}>
          <div className="bg-blue-900 rounded-2xl border border-blue-700/50 shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5 border-b border-blue-700/30 shrink-0">
              <div><h3 className="text-lg font-bold text-white">Önceki Dönem Borçları</h3><p className="text-sm text-gray-400">{oncekiModalRow.name || oncekiModalRow.company}</p></div>
              <button type="button" onClick={() => setOncekiModalId(null)} className="text-gray-400 hover:text-white p-1" aria-label="Kapat"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-5 space-y-3 overflow-y-auto">
              <div className="flex justify-between text-sm text-gray-300"><span>Yıl</span><span>Kalan borç</span></div>
              {oncekiModalRow.gecmisYillar.length === 0 && <p className="text-sm text-gray-400">Yıl bazında borç bulunmuyor.</p>}
              {oncekiModalRow.gecmisYillar.map(kayit => (
                <div key={kayit.yil} className="flex items-center justify-between gap-3 rounded-lg bg-blue-950/30 border border-blue-700/40 px-3 py-2 text-sm">
                  <div>
                    <span className="text-white">{kayit.yil} {kayit.manuel && <span className="text-xs text-gray-400">(elle girildi)</span>}</span>
                    <p className="text-xs text-gray-400">Borç ₺ {fmt(kayit.borc)} • Ödenen ₺ {fmt(kayit.odenen)}</p>
                    {kayit.manuel && <p className="text-xs text-gray-400">Elle girilen toplam borç; tasdik ayrıntısı belirtilmemiş.</p>}
                    {kayit.tasdikKalemleri?.map(tasdik => (
                      <p key={tasdik.donem} className="text-xs text-yellow-300">{tasdik.donem}: kalan ₺ {fmt(tasdik.kalan)}</p>
                    ))}
                    {(() => {
                      const odemeler = donemOdemeleri(oncekiModalRow.clientPayments, `Onceki Donem ${kayit.yil}`)
                      if (!odemeler.length) return null
                      return (
                        <div className="mt-1.5 space-y-1 border-t border-blue-700/30 pt-1.5">
                          {odemeler.map(mp => (
                            <div key={mp.id} className="flex items-center gap-2 text-[11px] text-gray-400">
                              <span className="truncate">{mp.odeme_tarihi || '-'} • ₺ {fmt(mp.tutar)}</span>
                              <button type="button" onClick={() => openKayitDuzenle(oncekiModalRow, `Onceki Donem ${kayit.yil}`, mp)}
                                className="inline-flex shrink-0 items-center gap-1 rounded bg-blue-500/10 px-1.5 py-0.5 font-medium text-blue-200 hover:bg-blue-500/20">
                                <Pencil className="w-3 h-3" /> Düzelt
                              </button>
                            </div>
                          ))}
                        </div>
                      )
                    })()}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {kayit.manuel && (
                      <button type="button" onClick={() => openFeeModal(oncekiModalRow, 'onceki_borc_yillari', { yil: kayit.yil })}
                        title={`${kayit.yil} elle girilen borcu düzenle`} aria-label={`${kayit.yil} elle girilen borcu düzenle`}
                        className="inline-flex items-center justify-center rounded-lg border border-blue-500/40 bg-blue-500/10 p-1.5 text-blue-200 hover:bg-blue-500/20">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <span className="text-red-300">₺ {fmt(kayit.kalan)}</span>
                    <button type="button" onClick={() => openOdemeModal(oncekiModalRow, `Onceki Donem ${kayit.yil}`)}
                      className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500">
                      {kayit.kalan > 0 ? 'Ödeme gir' : 'Ödemeler'}
                    </button>
                    {kayit.manuel && (
                      <button type="button" onClick={() => handleOncekiYilBorcSil(oncekiModalRow, kayit)}
                        disabled={borcSilinenId !== null} title={`${kayit.yil} borcunu sil`}
                        className="rounded-lg p-1.5 text-red-400 hover:bg-red-500/10 hover:text-red-300 disabled:opacity-50">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {oncekiModalRow.oncekiDonem > 0 && <p className="text-xs text-amber-300">Yılı belirtilmemiş eski borç: ₺ {fmt(oncekiModalRow.oncekiDonem)}. Bu kayıt korunmaktadır.</p>}
              {oncekiModalRow.clientPayments.some(payment => odemeDonemi(payment) === 'Onceki Donem' && tahsilEdildi(payment)) && <p className="text-xs text-amber-300">Yılı belirtilmemiş eski ödeme var; yıllık bakiyeler bu ödemeye otomatik bağlanmadı.</p>}
              <div className="flex items-center justify-between border-t border-blue-700/40 pt-3 text-sm"><span className="text-white">Toplam kalan</span><span className="font-semibold text-red-300">₺ {fmt(oncekiModalRow.oncekiKalan)}</span></div>
              <div className="flex flex-wrap gap-2 pt-2">
                <button type="button" onClick={() => openFeeModal(oncekiModalRow, 'onceki_borc_yillari')} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500">2025 ve öncesi borç gir</button>
                {oncekiModalRow.oncekiDonem > 0 && <button type="button" onClick={() => { setOncekiModalId(null); openOdemeModal(oncekiModalRow, 'Onceki Donem') }} className="rounded-lg bg-blue-800 px-4 py-2 text-sm text-white">Yılı belirtilmemiş ödemeler</button>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Defter Tasdik borçları: yıl yıl listelenir, seçilen yıla ödeme girilir */}
      {tasdikModalRow && !feeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setTasdikModalId(null)}>
          <div className="bg-blue-900 rounded-2xl border border-blue-700/50 shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5 border-b border-blue-700/30 shrink-0">
              <div><h3 className="text-lg font-bold text-white">Defter Tasdik Borçları</h3><p className="text-sm text-gray-400">{tasdikModalRow.name || tasdikModalRow.company}</p></div>
              <button type="button" onClick={() => setTasdikModalId(null)} className="text-gray-400 hover:text-white p-1" aria-label="Kapat"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-5 space-y-3 overflow-y-auto">
              <div className="flex justify-between text-sm text-gray-300"><span>Yıl</span><span>Kalan borç</span></div>
              {tasdikKayitlari(tasdikModalRow).length === 0 && <p className="text-sm text-gray-400">Defter tasdik kaydı bulunmuyor.</p>}
              {tasdikKayitlari(tasdikModalRow).map(kayit => (
                <div key={kayit.donem} className="flex items-center justify-between gap-3 rounded-lg bg-blue-950/30 border border-blue-700/40 px-3 py-2 text-sm">
                  <div>
                    <span className="text-white">{kayit.yil}</span>
                    <p className="text-xs text-gray-400">Borç ₺ {fmt(kayit.borc)} • Ödenen ₺ {fmt(kayit.odenen)}</p>
                    {(() => {
                      const odemeler = donemOdemeleri(tasdikModalRow.clientPayments, kayit.donem)
                      if (!odemeler.length) return null
                      return (
                        <div className="mt-1.5 space-y-1 border-t border-blue-700/30 pt-1.5">
                          {odemeler.map(mp => (
                            <div key={mp.id} className="flex items-center gap-2 text-[11px] text-gray-400">
                              <span className="truncate">{mp.odeme_tarihi || '-'} • ₺ {fmt(mp.tutar)}</span>
                              <button type="button" onClick={() => openKayitDuzenle(tasdikModalRow, kayit.donem, mp)}
                                className="inline-flex shrink-0 items-center gap-1 rounded bg-blue-500/10 px-1.5 py-0.5 font-medium text-blue-200 hover:bg-blue-500/20">
                                <Pencil className="w-3 h-3" /> Düzelt
                              </button>
                            </div>
                          ))}
                        </div>
                      )
                    })()}
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button type="button" onClick={() => openFeeModal(tasdikModalRow, 'defter_tasdik_ucreti', { yil: kayit.yil })}
                      title={`${kayit.yil} defter tasdik ücretini düzenle`} aria-label={`${kayit.yil} defter tasdik ücretini düzenle`}
                      className="inline-flex items-center justify-center rounded-lg border border-blue-500/40 bg-blue-500/10 p-1.5 text-blue-200 hover:bg-blue-500/20">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <span className="text-red-300">₺ {fmt(kayit.kalan)}</span>
                    <button type="button" onClick={() => { setTasdikModalId(null); openOdemeModal(tasdikModalRow, kayit.donem, { defterMesaji: tasdikMesaj }) }}
                      className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500">
                      {kayit.kalan > 0 ? 'Ödeme gir' : 'Ödemeler'}
                    </button>
                    <button type="button" onClick={() => handleTasdikYilSil(tasdikModalRow, kayit)} disabled={tasdikSilinenId !== null}
                      title={`${kayit.yil} defter tasdik ücretini sil (bu yıla ödeme varsa silinemez)`}
                      className="rounded-lg border border-red-500/30 bg-red-500/10 p-1.5 text-red-300 hover:bg-red-500/20 disabled:opacity-50">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              <div className="flex items-center justify-between border-t border-blue-700/40 pt-3 text-sm">
                <span className="text-white">Toplam kalan</span>
                <span className="font-semibold text-red-300">₺ {fmt(tasdikKayitlari(tasdikModalRow).reduce((toplam, kayit) => toplam + kayit.kalan, 0))}</span>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <button type="button" onClick={() => openFeeModal(tasdikModalRow, 'defter_tasdik_ucreti')} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500">Tasdik ücreti gir / düzenle</button>
              </div>
              <label className="flex items-start gap-2 rounded-lg border border-blue-700/40 bg-blue-950/30 p-3 cursor-pointer">
                <input type="checkbox" checked={tasdikMesaj} onChange={(e) => setTasdikMesaj(e.target.checked)} className="mt-0.5 w-4 h-4 accent-green-500" />
                <span className="text-xs text-gray-300">
                  <span className="text-white font-medium">Ödeme girildiğinde dijital dönüşüm katkı payı mesajı gönder</span>
                  <span className="block text-[11px] text-gray-400">"Sayın …, 2027 yılı dijital dönüşüm katkı payı olarak … TL kayıtlara işlenmiştir" biçiminde WhatsApp mesajı gönderilir. Fatura taslağı seçimi ödeme penceresindedir.</span>
                </span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* 2.8.320: Aylık Ücret / Defter Tasdik / Önceki Dönem tutarı düzenleme */}
      {feeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setFeeModal(null)}>
          <div className="bg-blue-900 rounded-2xl border border-blue-700/50 shadow-2xl w-full max-w-sm" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5 border-b border-blue-700/30">
              <h3 className="text-lg font-bold text-white">{feeModal.etiket} Düzenle</h3>
              <button onClick={() => setFeeModal(null)} className="text-gray-400 hover:text-white p-1"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={saveFee} className="p-5 space-y-4">
              <div>
                <p className="text-xs text-gray-400">Müşteri</p>
                <p className="text-white font-medium">{kisaAd(feeModal.name)}</p>
              </div>
              {feeModal.alan !== 'onceki_donem_borc' && (
                <div className="grid grid-cols-2 gap-2">
                  {feeModal.alan === 'aylik_ucret' && <label className="block space-y-1">
                    <span className="text-xs text-gray-400">Başlangıç Ayı</span>
                    <select
                      value={feeAy}
                      onChange={(e) => feeDonemiSec(feeModal.fee, feeModal.alan, feeYil, Number(e.target.value))}
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-yellow-400"
                    >
                      {['Ocak','Şubat','Mart','Nisan','Mayıs','Haziran','Temmuz','Ağustos','Eylül','Ekim','Kasım','Aralık'].map((ad, i) => (
                        <option key={i + 1} value={i + 1}>{i + 1} - {ad}</option>
                      ))}
                    </select>
                  </label>}
                  <label className="block space-y-1">
                    <span className="text-xs text-gray-400">{feeModal.alan === 'aylik_ucret' ? 'Başlangıç Yılı' : feeModal.alan === 'onceki_borc_yillari' ? 'Borç Yılı' : 'Tasdik Yılı'}</span>
                    <input
                      type="number"
                      min={feeModal.alan === 'onceki_borc_yillari' ? 1900 : 2020}
                      max={feeModal.alan === 'onceki_borc_yillari' ? Math.min(2025, yil - 1) : 2035}
                      required
                      value={feeYil}
                      onChange={(e) => feeDonemiSec(feeModal.fee, feeModal.alan, e.target.value ? Number(e.target.value) : '', feeAy)}
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-yellow-400"
                    />
                  </label>
                </div>
              )}
              <label className="block space-y-1">
                <span className="text-xs text-gray-400">{feeModal.etiket} (TL)</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={feeTutar}
                  onChange={(e) => setFeeTutar(hamTutarGirdisi(e.target.value))}
                  onBlur={(e) => { const h = hamTutarGirdisi(e.target.value); const sayi = parseMoneyInput(h); if (sayi !== null) setFeeTutar(formatTurkishInput(sayi)) }}
                  placeholder="0,00"
                  required
                  className="w-full bg-blue-900/30 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-yellow-400"
                />
              </label>
              <p className="text-[11px] text-gray-500">
                {feeModal.alan === 'aylik_ucret'
                  ? 'Aynı yıl için birden fazla değişiklik kaydedebilirsiniz. Ücret seçilen aydan bir sonraki değişikliğe kadar geçerlidir; aynı başlangıç ayı yeniden kaydedilirse güncellenir.'
                  : feeModal.alan === 'defter_tasdik_ucreti' ? 'Bu ücret yalnızca seçilen yıla bir kez eklenir.' : feeModal.alan === 'onceki_borc_yillari' ? '2025 ve önceki yıllar elle girilir. 2026 ve sonrası kayıtlardan hesaplanır.' : 'Tutar kaydedilir; ödeme takibi güncellenir.'}
              </p>
              {feeModal.alan === 'aylik_ucret' && <AylikUcretTarifeleri fee={feeModal.fee} onDelete={handleAylikTarifeSil} onSelect={({ donem }) => {
                const [yil, ay] = donem.split('-').map(Number)
                feeDonemiSec(feeModal.fee, feeModal.alan, yil, ay)
              }} />}
              {feeModal.alan === 'defter_tasdik_ucreti' && defterTasdikUcretiGetir(feeModal.fee, feeYil) > 0 && (
                <button type="button" onClick={handleDefterTasdikSil} disabled={feeSaving}
                  className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-300 hover:bg-red-500/20 disabled:opacity-50">
                  <Trash2 className="w-3.5 h-3.5" /> {feeYil} defter tasdik ücretini sil
                </button>
              )}
              {feeError && <p className="text-red-400 text-xs">{feeError}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setFeeModal(null)} className="px-4 py-2 rounded-lg bg-blue-800/40 text-gray-300 text-sm hover:bg-blue-800/60">Vazgeç</button>
                <button type="submit" disabled={feeSaving} className="px-5 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-500 disabled:opacity-50">
                  {feeSaving ? 'Kaydediliyor...' : 'Kaydet'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Odeme Kaydi Modal */}
      {odemeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={kapatOdemeModal}>
          <div className="bg-blue-900 rounded-2xl border border-blue-700/50 shadow-2xl w-full max-w-md max-h-[92vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5 border-b border-blue-700/30 shrink-0">
              <h3 className="text-lg font-bold text-white">{duzenlenenOdeme ? 'Ödeme Düzelt' : 'Ödeme Kaydı'} - {kalemBaslik(odemeModal.kalem)}</h3>
              <button onClick={kapatOdemeModal} className="text-gray-400 hover:text-white p-1"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={saveOdeme} className="flex min-h-0 flex-1 flex-col">
              <div ref={odemeFormRef} className="p-5 space-y-4 overflow-y-auto">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-gray-400">Müşteri</p>
                  <p className="text-white font-medium" title={odemeModal.name}>{kisaAd(odemeModal.name)}</p>
                </div>
                {odemeModal.varsayilanTutar > 0 && (
                  <div className="text-right">
                    <p className="text-xs text-gray-400">{kalemEtiket(odemeModal.kalem)}</p>
                    <p className="text-blue-400 font-bold">₺ {fmt(odemeModal.varsayilanTutar)}</p>
                  </div>
                )}
              </div>
              {duzenlenenOdeme && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
                  <span className="font-semibold">Mevcut ödeme düzeltiliyor.</span> Güncelle'ye basınca yeni kayıt oluşmaz; bu ödeme güncellenir. Mesaj gönderimi varsayılan olarak kapalıdır.
                  <button type="button" onClick={iptalOdemeDuzenle} className="ml-2 underline hover:text-amber-100">düzenlemeyi bırak</button>
                </div>
              )}
              {odemeModal.mevcut?.length > 0 && (
                <div className="rounded-lg border border-blue-700/40 bg-blue-950/30 p-3">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-gray-300">Bu dönem için kayıtlı ödemeler</p>
                    <span className="rounded-full bg-blue-700/40 px-2 py-0.5 text-[10px] font-semibold text-blue-200">{odemeModal.mevcut.length}</span>
                  </div>
                  <p className="mb-2 text-[11px] text-gray-500">Düzeltmek için satıra veya kalem simgesine dokunun.</p>
                  <div className="space-y-1">
                    {odemeModal.mevcut.map(mp => (
                      <div key={mp.id} role="button" tabIndex={0}
                        onClick={() => openOdemeDuzenle(mp)}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openOdemeDuzenle(mp) } }}
                        className={`flex items-center justify-between gap-2 text-sm rounded px-2 py-1 cursor-pointer hover:bg-blue-500/10 ${duzenlenenOdeme?.id === mp.id ? 'bg-amber-500/10 ring-1 ring-amber-500/30' : ''}`}>
                        <span className="text-gray-300 truncate">
                          {mp.odeme_tarihi || '-'} • {mp.odeme_tipi === 'eft' ? 'EFT/Havale' : mp.odeme_tipi === 'kredi_karti' ? 'Kredi Kartı' : 'Nakit'}
                          {mp.aciklama ? <span className="text-gray-500"> • {mp.aciklama}</span> : null}
                        </span>
                        <span className="flex items-center gap-2 shrink-0">
                          <span className="text-green-400 font-medium">{fmt(mp.tutar)} TL</span>
                          <span className="inline-flex items-center gap-1 rounded bg-blue-500/10 px-1.5 py-1 text-[11px] font-medium text-blue-200">
                            <Pencil className="w-3 h-3" /> Düzelt
                          </span>
                          <button type="button" onClick={(e) => { e.stopPropagation(); handleSilPayment(mp.id) }} title="Ödemeyi Sil"
                            className="text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded p-1 transition-colors">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <label className="text-xs text-gray-400 block mb-2">Ödeme Türü</label>
                <div className="grid grid-cols-3 gap-2">
                  {ODEME_TURLERI.map(t => (
                    <button type="button" key={t.value} onClick={() => setOdemeForm(f => ({ ...f, odeme_tipi: t.value }))}
                      className={`px-2 py-2 rounded-lg text-xs font-medium border transition-all ${odemeForm.odeme_tipi === t.value ? t.renk : 'bg-blue-900/30 border-blue-700/40 text-gray-400 hover:text-white'}`}>
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="block space-y-1">
                <span className="text-xs text-gray-400">Ödeme Tarihi</span>
                <input type="date" value={odemeForm.odeme_tarihi}
                  onChange={(e) => setOdemeForm(f => ({ ...f, odeme_tarihi: e.target.value }))}
                  className="w-full bg-blue-900/30 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-yellow-400" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-gray-400">Tutar (TL)</span>
                <input ref={odemeTutarRef} type="text" inputMode="decimal" value={odemeForm.tutar} required
                  onChange={(e) => setOdemeForm(f => ({ ...f, tutar: hamTutarGirdisi(e.target.value) }))}
                  onBlur={(e) => { const h = hamTutarGirdisi(e.target.value); if (h && h !== ',') setOdemeForm(f => ({ ...f, tutar: formatTurkishInput(h) })) }}
                  placeholder="8.000,00"
                  className="w-full bg-blue-900/30 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-yellow-400" />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-gray-400">Açıklama (opsiyonel)</span>
                <input type="text" value={odemeForm.aciklama}
                  onChange={(e) => setOdemeForm(f => ({ ...f, aciklama: e.target.value }))}
                  placeholder="Açıklama"
                  className="w-full bg-blue-900/30 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-yellow-400" />
              </label>
              <div className="rounded-lg border border-blue-700/40 bg-blue-950/30 p-3 space-y-2">
                <p className="text-xs text-gray-300">{duzenlenenOdeme ? 'Ödeme güncellenince otomatik yapılacaklar' : 'Ödeme kaydedilince otomatik yapılacaklar'}</p>
                {!duzenlenenOdeme && (
                  <div className="rounded-lg border border-cyan-500/30 bg-cyan-500/5 p-2.5 space-y-2">
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input type="checkbox" checked={!!odemeForm.topluOdeme}
                        onChange={(e) => topluKutuDegistir(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-cyan-500" />
                      <span className="text-xs text-gray-300">
                        <span className="text-white font-medium flex items-center gap-1"><Layers className="w-3.5 h-3.5 text-cyan-400" /> Toplu ödeme (WhatsApp mesajını sonra tek seferde gönder)</span>
                        İşaretliyken bu ödeme için WhatsApp mesajı hemen gönderilmez; aynı mükellefe girilen ödemeler biriktirilir ve kutu sonraki girişlerde işaretli gelir. Aynı mükellefe girilen son ödemede bu kutu işaretsiz bırakılınca biriken tüm ödemeler <b>tek WhatsApp mesajıyla</b> gönderilir (örn. “2026 Ekim, Kasım muhasebe ücreti … TL”, “2027 dijital katılım ücreti … TL”).
                      </span>
                    </label>
                    {topluBekleyenListe.length > 0 && (
                      <div className="rounded-md border border-cyan-500/30 bg-blue-950/40 p-2 space-y-1.5">
                        <p className="text-[11px] text-cyan-200 font-medium">Bu mükellef için toplu mesajda bekleyen {topluBekleyenListe.length} ödeme:</p>
                        <div className="flex flex-wrap gap-1.5">
                          {topluBekleyenListe.map((k) => (
                            <span key={k.id || `${k.donem}-${k.tutar}`} className="inline-flex items-center gap-1 rounded bg-blue-900/50 border border-blue-700/40 px-1.5 py-0.5 text-[10px] text-gray-200">
                              {topluOdemeEtiketi(topluOdemeKalemi(k))} — {fmt(k.tutar)} TL
                            </span>
                          ))}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          <button type="button" onClick={topluBekleyenleriSimdiGonder} disabled={topluOdemeGonderiyor}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium disabled:opacity-50">
                            <MessageCircle className="w-3 h-3" /> {topluOdemeGonderiyor ? 'Gönderiliyor…' : 'Şimdi Tek Mesajla Gönder'}
                          </button>
                          <button type="button" onClick={topluBekleyenleriTemizle} disabled={topluOdemeGonderiyor}
                            className="px-2.5 py-1 rounded-lg bg-blue-900/60 border border-blue-700/50 text-gray-300 hover:text-white text-[11px] disabled:opacity-50">
                            Listeden Çıkar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" checked={odemeForm.mesajGonder}
                    onChange={(e) => setOdemeForm(f => ({ ...f, mesajGonder: e.target.checked }))}
                    className="mt-0.5 w-4 h-4 accent-green-500" />
                  <span className="text-xs text-gray-300">
                    <span className="text-white font-medium flex items-center gap-1"><MessageCircle className="w-3.5 h-3.5 text-green-400" /> {/^Defter Tasdik/.test(String(odemeModal.kalem)) ? 'WhatsApp makbuz mesajını gönder' : 'WhatsApp ödeme bilgi mesajı gönder'}</span>
                    {/^Defter Tasdik/.test(String(odemeModal.kalem))
                      ? 'Makbuz PDF\'i WhatsApp\'tan belge olarak gönderilir (PDF hazırlanamazsa bilgi mesajı).'
                      : 'Güncel borç dökümü (dönem / defter / önceki dönem) ile birlikte gönderilir.'}
                  </span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" checked={odemeForm.faturaTaslak}
                    onChange={(e) => setOdemeForm(f => ({ ...f, faturaTaslak: e.target.checked }))}
                    className="mt-0.5 w-4 h-4 accent-yellow-500" />
                  {/^Defter Tasdik/.test(String(odemeModal.kalem)) ? (
                    <span className="text-xs text-gray-300">
                      <span className="text-white font-medium flex items-center gap-1"><FileText className="w-3.5 h-3.5 text-yellow-400" /> {duzenlenenOdeme ? 'PDF makbuzu yenile' : 'PDF makbuz hazırla'}</span>
                      Dijital Dönüşüm Katkı Payı tahsilatı için A4 makbuz düzenlenir (SMMM künyesi + İSMMMO logosu). Makbuz e-posta ile ek olarak gönderilir; WhatsApp'a bilgi mesajı gider. Bu ödeme e-SMM faturasına <b>dahil edilmez</b>.
                    </span>
                  ) : (
                    <span className="text-xs text-gray-300">
                      <span className="text-white font-medium flex items-center gap-1"><FileText className="w-3.5 h-3.5 text-yellow-400" /> {duzenlenenOdeme ? 'e-SMM taslağını güncelle' : 'e-SMM fatura taslağı hazırla'}</span>
                      Mal/hizmet: Muhasebe Hizmet Bedeli · G.V. stopajı %20 · KDV %20. Taslak, faturayı kesen SMM'nin (Aziz Koray Çilekci) e-Fatura İşlemleri → e-SMM → Taslaklar listesine eklenir; alıcı ödeme yapan müşteridir. Aynı gün aynı müşteriye ait ödemeler tek taslakta birleştirilir; aylar tek tek yazılır.
                    </span>
                  )}
                </label>
                {/^Defter Tasdik/.test(String(odemeModal.kalem)) && (
                  <p className="text-[11px] text-blue-300">Defter tasdik ödemesi: e-SMM yerine <b>makbuz</b> düzenlenir; mesaj "dijital dönüşüm katkı payı tahsil edilmiştir" olarak gider.</p>
                )}
              </div>
              {formError && <p className="text-red-400 text-xs">{formError}</p>}
              </div>
              <div className="flex justify-end gap-2 px-5 py-4 border-t border-blue-700/30 shrink-0">
                <button type="button" onClick={() => duzenlenenOdeme ? iptalOdemeDuzenle() : kapatOdemeModal()} className="px-4 py-2 rounded-lg bg-blue-800/40 text-gray-300 text-sm hover:bg-blue-800/60">
                  {duzenlenenOdeme ? 'Düzenlemeyi İptal Et' : 'Vazgeç'}
                </button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-500 disabled:opacity-50">
                  {saving ? 'Kaydediliyor...' : duzenlenenOdeme ? 'Güncelle' : 'Kaydet'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Online Odeme Linki Modal */}
      {showLinkModal && selectedClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => { setShowLinkModal(false); setShowLinkModal(false) }}>
          <div className="bg-blue-900 rounded-2xl border border-purple-700/50 shadow-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5 border-b border-blue-700/30">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center gap-2"><CreditCard className="w-5 h-5 text-purple-400" /> Online Ödeme Linki</h3>
                <p className="text-gray-400 text-sm">{selectedClient.name || selectedClient.company}</p>
              </div>
              <button onClick={() => setShowLinkModal(false)} className="text-gray-400 hover:text-white p-1"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={createPaymentLink} className="p-5 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-xs text-gray-400">Ödeme Tutarı (TL)</span>
                  <input type="text" inputMode="decimal" value={linkAmount} required
                    onChange={(e) => setLinkAmount(hamTutarGirdisi(e.target.value))}
                    onBlur={(e) => { const h = hamTutarGirdisi(e.target.value); if (h && h !== ',') setLinkAmount(formatTurkishInput(h)) }}
                    placeholder="5.000,00"
                    className="w-full bg-blue-900/30 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-sm" />
                </label>
                <div className="flex items-end">
                  <button type="submit" disabled={linkLoading} className="bg-purple-600 text-white px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50 w-full">
                    {linkLoading ? 'Link Oluşturuluyor...' : 'Link Oluştur'}
                  </button>
                </div>
              </div>
              <div className="rounded-lg bg-blue-900/40 border border-blue-700/50 p-3">
                <p className="text-gray-300 text-xs">Ödeme linki <strong className="text-white">PayTR</strong> üzerinden oluşturulur: müşteri kredi kartı ile (taksit imkânıyla) öder, tahsilat tamamlandığında PayTR bildirimi ile ödeme kaydı otomatik oluşturulur ve size WhatsApp/panel bildirimi gider. Linke tıklamadan önce tutarı kontrol edin.</p>
              </div>
              {linkError && <p className="text-red-400 text-xs">{linkError}</p>}
              {linkUrl && (
                <div className="rounded-lg bg-blue-900/40 border border-purple-500/30 p-3 space-y-3">
                  <p className="text-green-400 text-xs font-medium">PayTR ödeme linki oluşturuldu:</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input type="text" readOnly value={linkUrl} className="flex-1 min-w-[180px] bg-blue-950/50 border border-purple-500/30 rounded-lg px-3 py-2 text-white text-xs" />
                    <button type="button" onClick={() => { navigator.clipboard.writeText(linkUrl); alert('Link panoya kopyalandi.') }} className="px-3 py-2 bg-purple-500 text-white rounded-lg text-xs font-medium hover:bg-purple-400 flex items-center gap-1">
                      <Copy className="w-3.5 h-3.5" /> Kopyala
                    </button>
                    <button type="button" onClick={sendLinkViaEmail} disabled={linkSending === 'mail'} className="px-3 py-2 bg-blue-500 text-white rounded-lg text-xs font-medium hover:bg-blue-400 flex items-center gap-1 disabled:opacity-50">
                      <Mail className="w-3.5 h-3.5" /> {linkSending === 'mail' ? 'Gönderiliyor...' : 'Mail'}
                    </button>
                    <button type="button" onClick={sendLinkViaWhatsApp} disabled={linkSending === 'whatsapp'} className="px-3 py-2 bg-green-600 text-white rounded-lg text-xs font-medium hover:bg-green-500 flex items-center gap-1 disabled:opacity-50">
                      <MessageCircle className="w-3.5 h-3.5" /> {linkSending === 'whatsapp' ? 'Gönderiliyor...' : 'WhatsApp'}
                    </button>
                  </div>
                  <div>
                    <label className="text-gray-400 text-xs block mb-1">Açıklama (mesajın metni, link otomatik eklenir)</label>
                    <textarea value={linkMessage} onChange={(e) => setLinkMessage(e.target.value)} rows={5}
                      className="w-full bg-blue-950/50 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-purple-500" />
                    <p className="text-gray-500 text-[11px] mt-1">Mail veya WhatsApp butonuna bastığınızda bu açıklama + ödeme linki birlikte gönderilir.</p>
                  </div>
                </div>
              )}
              <div className="flex justify-end">
                <button type="button" onClick={() => setShowLinkModal(false)} className="bg-yellow-500 text-blue-950 px-4 py-2 rounded-lg text-sm font-semibold">Kapat</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {gonderimKuyrugu && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-labelledby="gonderim-baslik" className="bg-blue-900 rounded-2xl border border-blue-700/50 shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-5 border-b border-blue-700/30">
              <div>
                <h3 id="gonderim-baslik" className="text-lg font-bold text-white flex items-center gap-2">{gonderimKuyrugu.channel === 'whatsapp' ? <MessageCircle className="w-5 h-5 text-green-400" /> : <Mail className="w-5 h-5 text-blue-300" />} Sıralı {gonderimKuyrugu.channel === 'whatsapp' ? 'WhatsApp' : 'E-posta'} Gönderimi</h3>
                <p className="text-gray-300 text-sm">{gonderimKuyrugu.liste.length} müşteri • {kuyruktaBekleyen} bekliyor{gonderimKuyrugu.mod === 'test' ? ' • Test mesajı' : ''}</p>
              </div>
              <button type="button" aria-label="Gönderim penceresini kapat" disabled={topluGonderiyor && !kuyrukTamamlandi} onClick={() => kuyruguAyarla(null)} className="text-gray-400 hover:text-white p-1 disabled:opacity-40"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-gray-300 text-sm">{gonderimKuyrugu.mod === 'test' ? ODEME_TEST_MESAJI : 'Her müşterinin güncel borç mesajı gönderim sırasında hazırlanır. Borcu olmayanlar atlanır.'}</p>
              {gonderimKuyrugu.mod !== 'test' && onizlemeMusterisi && !topluGonderiyor && <div><p className="text-gray-300 text-xs mb-1">{onizlemeMusterisi.clientName} — mesaj önizlemesi</p><textarea readOnly value={mesajOnizleme} rows={6} className="w-full bg-blue-950/50 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-sm" /><p className="text-gray-400 text-xs">Gönderimde ödeme bağlantısı eklenebilir ve güncel borç yeniden hesaplanır.</p></div>}
              <label className="flex items-center gap-2 text-white text-sm">
                <input type="checkbox" checked={otomatikGonder} disabled={topluGonderiyor} onChange={event => setOtomatikGonder(event.target.checked)} /> Otomatik gönder
              </label>
              <p className="text-gray-300 text-xs">{otomatikGonder ? 'Bekleyen müşterilere sırayla gönderilir.' : 'Her müşteri için MUBİS’te gönder düğmesine tekrar basmanız gerekir.'} WhatsApp yardımcı/API üzerinden gönderilir; kabul edilmesi teslim edildiği anlamına gelmez.</p>
              <div className="max-h-64 overflow-y-auto border border-blue-700/50 rounded-lg" aria-live="polite">
                {gonderimKuyrugu.liste.map(item => (
                  <div key={item.clientId} className="px-3 py-2 border-b border-blue-700/30 last:border-0 flex flex-wrap justify-between gap-2 text-sm">
                    <span className="text-white break-words">{item.clientName}</span>
                    <span className="flex items-center gap-1.5">
                      {item.durum === 'gonderildi' && kuyrukTiki(item.teslim)}
                      <span className={item.durum === 'hata' || item.durum === 'kismi' ? 'text-orange-300' : item.durum === 'gonderildi' ? 'text-green-300' : 'text-gray-300'}>{kuyrukDurumEtiketleri[item.durum]}{item.aciklama ? ` — ${item.aciklama}` : ''}</span>
                    </span>
                  </div>
                ))}
              </div>
              {gonderimKuyrugu.durduruldu && !kuyrukTamamlandi && <p className="text-yellow-300 text-xs">Durdurma istendi. Başlamış bir gönderim geri alınamaz; sonucu bekleyin. Bekleyenler siz yeniden başlatmadıkça gönderilmez.</p>}
              {/* 2.8.394: gonderim bitti — ozet + cikis */}
              {kuyrukTamamlandi && kuyrukOzet && (
                <div role="status" className="rounded-lg border border-green-600/40 bg-green-500/10 p-3 text-sm text-green-200">
                  <p className="font-semibold">Gönderim bitti.</p>
                  <p className="mt-1 text-xs text-green-100/80">
                    {kuyrukOzet.gonderildi} gönderildi
                    {kuyrukOzet.hata ? ` · ${kuyrukOzet.hata} hata` : ''}
                    {kuyrukOzet.atlandi ? ` · ${kuyrukOzet.atlandi} atlandı` : ''}
                    {kuyrukOzet.kismi ? ` · ${kuyrukOzet.kismi} kısmi` : ''}
                    {' '}(toplam {kuyrukOzet.toplam})
                  </p>
                </div>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                {!kuyrukTamamlandi && <button type="button" onClick={kuyruguDurdur} disabled={!topluGonderiyor || gonderimKuyrugu.durduruldu} className="px-4 py-2 rounded-lg bg-red-700 text-white text-sm hover:bg-red-600 disabled:opacity-40">Durdur</button>}
                {!gonderimKuyrugu.mod && <button type="button" onClick={() => kuyruguBaslat('test')} disabled={topluGonderiyor} className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm hover:bg-blue-500 disabled:opacity-40">TEST</button>}
                {!kuyrukTamamlandi && (!gonderimKuyrugu.mod || gonderimKuyrugu.mod === 'borc') && <button type="button" onClick={() => kuyruguBaslat('borc')} disabled={topluGonderiyor || !kuyruktaBekleyen} className="px-5 py-2 rounded-lg bg-green-600 text-white text-sm font-semibold hover:bg-green-500 disabled:opacity-40">{gonderimKuyrugu.mod ? 'Sıradakini Gönder' : 'Gönder'}</button>}
                {!kuyrukTamamlandi && gonderimKuyrugu.mod === 'test' && <button type="button" onClick={() => kuyruguBaslat('test')} disabled={topluGonderiyor || !kuyruktaBekleyen} className="px-5 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-500 disabled:opacity-40">Sıradaki Testi Gönder</button>}
                {/* Bitti: cikis dugmesi */}
                {kuyrukTamamlandi && <button type="button" onClick={() => kuyruguAyarla(null)} className="px-5 py-2 rounded-lg bg-green-600 text-white text-sm font-semibold hover:bg-green-500 inline-flex items-center gap-2"><LogOut className="w-4 h-4" /> Çıkış</button>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Gönderilen ödeme mesajları: kime, ne zaman, hangi kanaldan */}
      {mesajListesiAcik && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setMesajListesiAcik(false)}>
          <div className="bg-blue-900 rounded-2xl border border-blue-700/50 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between p-5 border-b border-blue-700/30">
              <div>
                <h3 className="text-lg font-bold text-white flex items-center gap-2"><MessageCircle className="w-5 h-5 text-green-400" /> Gönderilen Mesajlar</h3>
                <p className="text-sm text-gray-400">Ödeme bildirimleri, borç bildirimleri ve e-SMM taslakları — tarih/saat ve alıcı bilgisiyle.</p>
              </div>
              <button type="button" onClick={() => setMesajListesiAcik(false)} className="text-gray-400 hover:text-white p-1" aria-label="Kapat"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-5 overflow-y-auto">
              {mesajListesiYukleniyor ? (
                <p className="text-sm text-gray-400">Yükleniyor…</p>
              ) : mesajListesi.length === 0 ? (
                <p className="text-sm text-gray-400">Henüz gönderilmiş ödeme mesajı yok.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs uppercase tracking-wide text-gray-400 border-b border-blue-700/40">
                        <th className="py-2 pr-3 whitespace-nowrap">Tarih / Saat</th>
                        <th className="py-2 pr-3">Müşteri</th>
                        <th className="py-2 pr-3 whitespace-nowrap">Kanal</th>
                        <th className="py-2 pr-3">Kime</th>
                        <th className="py-2 pr-3 whitespace-nowrap">Durum</th>
                        <th className="py-2 pl-3 text-right whitespace-nowrap">İşlem</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mesajListesi.map((kayit) => {
                        const musteri = musteriById.get(String(kayit.client_id))
                        const makbuzMu = kayit.document_type === 'makbuz'
                        const kanal = kayit.channel === 'email' ? 'Mail'
                          : makbuzMu ? 'Makbuz (PDF)'
                            : kayit.channel === 'fatura' ? 'Fatura taslağı'
                              : 'WhatsApp'
                        const durum = kayit.status === 'sent' ? 'Gönderildi'
                          : kayit.status === 'pending' ? 'Onay bekliyor'
                            : kayit.status === 'failed' ? 'Hata'
                              : kayit.status === 'hazir' ? 'Taslak hazır' : kayit.status
                        const hedef = kayit.channel === 'email' ? kayit.email
                          : kayit.channel === 'fatura' ? (makbuzMu ? 'Makbuz düzenlendi' : 'Taslaklar listesinde')
                            : kayit.phone
                        const tarih = kayit.sent_at ? new Date(kayit.sent_at).toLocaleString('tr-TR') : '-'
                        return (
                          <tr key={kayit.id} className="border-b border-blue-800/30 last:border-0 text-gray-300">
                            <td className="py-2 pr-3 whitespace-nowrap">{tarih}</td>
                            <td className="py-2 pr-3 text-white">{musteri ? (musteri.company || musteri.name) : `Müşteri ${kayit.client_id}`}</td>
                            <td className={`py-2 pr-3 whitespace-nowrap ${kayit.channel === 'email' ? 'text-blue-300' : makbuzMu ? 'text-purple-300' : kanal === 'Fatura taslağı' ? 'text-yellow-300' : 'text-green-300'}`}>{kanal}</td>
                            <td className="py-2 pr-3">{hedef || '-'}</td>
                            <td className={`py-2 pr-3 whitespace-nowrap ${kayit.status === 'failed' ? 'text-red-300' : kayit.status === 'pending' ? 'text-yellow-300' : 'text-green-300'}`} title={kayit.error_message || ''}>
                              {durum}{kayit.error_message ? ' — ' + kayit.error_message : ''}
                            </td>
                            <td className="py-2 pl-3 text-right whitespace-nowrap">
                              {/* Makbuz kaydında message_id alanı PDF bağlantısını taşır. */}
                              {makbuzMu && /^https?:\/\//.test(String(kayit.message_id || '')) && (
                                <a
                                  href={kayit.message_id}
                                  target="_blank"
                                  rel="noreferrer"
                                  title="Makbuz PDF'ini aç"
                                  className="mr-2 inline-flex items-center gap-1 px-2 py-1 rounded-md border border-purple-500/40 text-purple-200 text-xs hover:bg-purple-600/60 hover:text-white transition-colors"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" /> PDF
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => mesajKaydiSil(kayit)}
                                title="Bu mesaj kaydını sil"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-red-500/40 text-red-300 text-xs hover:bg-red-600/70 hover:text-white transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" /> Sil
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="mt-4 flex justify-end">
                <button type="button" onClick={mesajListesiniAc} disabled={mesajListesiYukleniyor} className="px-4 py-2 rounded-lg bg-blue-700 text-white text-sm hover:bg-blue-600 disabled:opacity-40">Yenile</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {yedekModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setYedekModal(false)}>
          <div className="bg-blue-900 rounded-2xl border border-blue-700/50 shadow-2xl w-[96vw] max-w-[1100px] max-h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="yedek-baslik">
            <div className="flex items-center justify-between p-5 border-b border-blue-700/30 shrink-0">
              <div>
                <h3 id="yedek-baslik" className="text-lg font-bold text-white">Yedekler — Ödeme Takip</h3>
                <p className="text-sm text-gray-400">Silinen veya değişen ödeme ve ücret kayıtları otomatik yedeklenir; buradan geri yükleyebilirsiniz.</p>
              </div>
              <button type="button" onClick={() => setYedekModal(false)} className="text-gray-400 hover:text-white p-1" aria-label="Kapat"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-5 space-y-3 overflow-y-auto">
              {yedekHata && <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-200">{yedekHata}</div>}
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-gray-400">Son {yedekler.length} yedek kaydı gösteriliyor.</span>
                <button type="button" onClick={yedekleriYukle} disabled={yedeklerYukleniyor}
                  className="px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs hover:bg-blue-600 disabled:opacity-40">Yenile</button>
              </div>
              {yedeklerYukleniyor ? (
                <p className="text-sm text-gray-400">Yükleniyor…</p>
              ) : yedekler.length === 0 ? (
                <p className="text-sm text-gray-400">Henüz yedek kaydı yok. Bir ödeme veya ücret kaydı silindiğinde/değiştiğinde burada görünür.</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-blue-700/40">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-blue-950/50 text-gray-300 text-xs uppercase">
                      <tr>
                        <th className="px-3 py-2 whitespace-nowrap">Tarih</th>
                        <th className="px-3 py-2 whitespace-nowrap">İşlem</th>
                        <th className="px-3 py-2">Kayıt</th>
                        <th className="px-3 py-2 text-right whitespace-nowrap">Geri Yükle</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-blue-700/30">
                      {yedekler.map(y => (
                        <tr key={y.id} className="hover:bg-blue-800/20">
                          <td className="px-3 py-2 whitespace-nowrap text-gray-300">{yedekTarihi(y.olusturma)}</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className={`rounded px-2 py-0.5 text-xs border ${y.islem === 'silme' ? 'bg-red-500/15 border-red-500/40 text-red-300' : 'bg-yellow-500/15 border-yellow-500/40 text-yellow-300'}`}>
                              {y.islem === 'silme' ? 'Silme' : 'Değişiklik'}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-gray-200">
                            <span className="text-xs text-gray-500 mr-2">
                              {y.tablo === 'payments' ? 'Ödeme' : y.tablo === 'accounting_fees' ? 'Ücret' : y.tablo}
                            </span>
                            {yedekOzeti(y, musteriById)}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap">
                            <button type="button" onClick={() => yedegiGeriYukle(y)} disabled={yedekGeriYukleniyor !== null}
                              className="px-3 py-1.5 rounded-lg bg-green-600 text-white text-xs font-medium hover:bg-green-500 disabled:opacity-40">
                              {yedekGeriYukleniyor === y.id ? 'Yükleniyor…' : 'Geri Yükle'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className="p-5 border-t border-blue-700/30 flex justify-end shrink-0">
              <button type="button" onClick={() => setYedekModal(false)} className="bg-blue-800/60 text-white px-4 py-2 rounded-lg text-sm font-medium border border-blue-600/50 hover:bg-blue-700 transition-colors">Kapat</button>
            </div>
          </div>
        </div>
      )}

      {odemeTakipModal && !feeModal && !odemeModal && !mesajListesiAcik && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setOdemeTakipModal(false)}>
          <div className="bg-blue-900 rounded-2xl border border-blue-700/50 shadow-2xl w-[96vw] max-w-[1500px] max-h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="odeme-takip-baslik">
            <div className="flex items-center justify-between p-5 border-b border-blue-700/30 shrink-0">
              <div>
                <h3 id="odeme-takip-baslik" className="text-lg font-bold text-white">Ödeme Takip</h3>
                <p className="text-sm text-gray-400">Alınan defter tasdik, muhasebe ve önceki dönem ücretleri</p>
              </div>
              <button type="button" onClick={() => setOdemeTakipModal(false)} className="text-gray-400 hover:text-white p-1" aria-label="Kapat"><X className="w-5 h-5" /></button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-xs text-gray-400 flex-1 min-w-[220px]">
                  Müşteri Ara (ad soyadı / ünvan)
                  <span className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                    <input type="text" value={odemeTakipArama} onChange={(e) => setOdemeTakipArama(e.target.value)}
                      placeholder="Örn: Ahmet Yılmaz veya Ltd. Şti…"
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-lg pl-9 pr-8 py-2 text-white text-sm focus:outline-none focus:border-yellow-400" />
                    {odemeTakipArama && (
                      <button type="button" onClick={() => setOdemeTakipArama('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white" aria-label="Aramayı temizle">
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </span>
                </label>
                <label className="flex flex-col gap-1 text-xs text-gray-400">
                  Yıl
                  <select value={odemeTakipYil} onChange={(e) => setOdemeTakipYil(Number(e.target.value))}
                    className="bg-blue-900/30 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-yellow-400">
                    {odemeTakipYillari.map(y => <option key={y} value={y}>{y}</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-gray-400">
                  Ay
                  <select value={odemeTakipAy} onChange={(e) => setOdemeTakipAy(e.target.value)}
                    className="bg-blue-900/30 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-yellow-400 min-w-[140px]">
                    <option value="">Tüm Yıl</option>
                    {AYLER.map((ad, index) => <option key={ad} value={String(index + 1)}>{ad}</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-gray-400">
                  Ücret Türü
                  <select value={odemeTakipTur} onChange={(e) => setOdemeTakipTur(e.target.value)}
                    className="bg-blue-900/30 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-yellow-400 min-w-[170px]">
                    <option value="tumu">Tümü</option>
                    <option value="Önceki Dönem">Önceki Dönem</option>
                    <option value="Defter Tasdik">Defter Tasdik</option>
                    <option value="Muhasebe Ücreti">Muhasebe Ücreti</option>
                  </select>
                </label>
                <div className="flex flex-wrap items-center gap-2 text-sm pb-2">
                  <span className="rounded-lg bg-blue-800/50 border border-blue-700/50 px-3 py-1.5 text-gray-300">{odemeTakipDonemEtiketi}</span>
                  <span className="rounded-lg bg-blue-800/50 border border-blue-700/50 px-3 py-1.5 text-gray-300">{odemeTakipKayitlari.length} kayıt</span>
                  <span className="rounded-lg bg-green-500/15 border border-green-500/40 px-3 py-1.5 font-semibold text-green-300">Toplam ₺ {fmt(odemeTakipToplam)}</span>
                </div>
              </div>

              <p className="text-xs text-gray-500">
                Önceki dönemlere ait ödemeler de dahildir; listeleme ödemenin <span className="text-gray-400">tahsil edildiği tarihe</span> göre yapılır. Dönem sütunu ödemenin hangi borca karşılık alındığını gösterir.
              </p>

              <div className="overflow-x-auto rounded-lg border border-blue-700/40">
                <table className="w-full min-w-[1180px] text-sm text-left table-fixed">
                  <colgroup>
                    <col className="w-12" />
                    <col className="w-[105px]" />
                    <col className="w-[300px]" />
                    <col className="w-[190px]" />
                    <col className="w-[150px]" />
                    <col className="w-[130px]" />
                    <col />
                    <col className="w-[140px]" />
                  </colgroup>
                  <thead className="bg-blue-950/50 text-gray-300 text-xs uppercase">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2 whitespace-nowrap">Tarih</th>
                      <th className="px-3 py-2">Müşteri</th>
                      <th className="px-3 py-2 whitespace-nowrap">Dönem</th>
                      <th className="px-3 py-2 whitespace-nowrap">Ücret Türü</th>
                      <th className="px-3 py-2 whitespace-nowrap">Ödeme Şekli</th>
                      <th className="px-3 py-2">Açıklama</th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">Tutar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-blue-700/30">
                    {odemeTakipKayitlari.length === 0 ? (
                      <tr><td colSpan={8} className="px-3 py-10 text-center text-gray-400">{odemeTakipArama.trim() ? `"${odemeTakipArama.trim()}" ile eşleşen ödeme bulunamadı.` : 'Seçilen dönemde tahsil edilmiş ödeme bulunmuyor.'}</td></tr>
                    ) : odemeTakipKayitlari.map((k, index) => (
                      <tr key={k.id ?? `${k.tarih?.etiket || '-'}-${index}`} className="hover:bg-blue-800/20">
                        <td className="px-3 py-2 text-gray-500">{index + 1}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-gray-300">{k.tarih?.etiket || '-'}</td>
                        <td className="px-3 py-2 font-medium text-white break-words">{k.musteri}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-gray-300">{k.donem || '-'}</td>
                        <td className="px-3 py-2">
                          <span className={`rounded px-2 py-0.5 text-xs border ${k.tur === 'Defter Tasdik' ? 'bg-yellow-500/15 border-yellow-500/40 text-yellow-300'
                            : k.tur === 'Önceki Dönem' ? 'bg-purple-500/15 border-purple-500/40 text-purple-300'
                              : 'bg-blue-500/15 border-blue-500/40 text-blue-300'}`}>{k.tur}</span>
                        </td>
                        <td className="px-3 py-2 text-gray-400 whitespace-nowrap">{k.sekil}</td>
                        <td className="px-3 py-2 text-gray-400 break-words">{k.aciklama || '-'}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap font-semibold text-green-300">₺ {fmt(k.tutar)}</td>
                      </tr>
                    ))}
                  </tbody>
                  {odemeTakipKayitlari.length > 0 && (
                    <tfoot className="bg-blue-950/40 font-semibold text-white">
                      <tr>
                        <td colSpan={7} className="px-3 py-2 text-right">GENEL TOPLAM</td>
                        <td className="px-3 py-2 text-right text-yellow-300">₺ {fmt(odemeTakipToplam)}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 p-5 border-t border-blue-700/30 shrink-0">
              <p className="text-xs text-gray-500">Döküm, ekranda görünen yıl/ay seçimini ve listeyi içerir.</p>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <button type="button" onClick={() => setOdemeTakipDokumAcik(v => !v)}
                    aria-expanded={odemeTakipDokumAcik}
                    className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 hover:bg-indigo-500 transition-colors">
                    <Download className="w-4 h-4" /> Döküm
                    <ChevronDown className={`w-4 h-4 transition-transform ${odemeTakipDokumAcik ? 'rotate-180' : ''}`} />
                  </button>
                  {odemeTakipDokumAcik && (
                    <div className="absolute right-0 bottom-full mb-2 w-44 rounded-lg border border-blue-600/50 bg-blue-950 shadow-2xl overflow-hidden z-10">
                      <button type="button" onClick={() => { setOdemeTakipDokumAcik(false); odemeTakipExcel() }}
                        className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-white hover:bg-green-600/40 transition-colors text-left">
                        <FileSpreadsheet className="w-4 h-4 text-green-400" /> Excel Döküm
                      </button>
                      <button type="button" onClick={() => { setOdemeTakipDokumAcik(false); odemeTakipPDF() }}
                        className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-white hover:bg-red-600/40 transition-colors text-left border-t border-blue-700/40">
                        <FileText className="w-4 h-4 text-red-400" /> PDF Döküm
                      </button>
                    </div>
                  )}
                </div>
                <button type="button" onClick={() => setOdemeTakipModal(false)} className="bg-blue-800/60 text-white px-4 py-2 rounded-lg text-sm font-medium border border-blue-600/50 hover:bg-blue-700 transition-colors">Kapat</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
