import { useState, useEffect, useRef, useCallback } from 'react'
import { useClients } from '../hooks/useClients'
import { getAllAccountingFees, getAllPayments, addPayment, addPreviousYearPayment, deletePayment, saveAccountingFee, savePreviousYearDebt, deletePreviousYearDebt, deleteDefterTasdikFee, deleteAylikUcretTarifesi, clearPreviousPeriodDebt, hesaplaBorcOzeti, getActivePaymentProvider, getBankInfo, buildBorcMesaji } from '../services/paymentService'
import {
  DollarSign, Users, Search, FileSpreadsheet, FileText,
  CheckCircle, AlertTriangle, Clock, X, CreditCard, Copy, Mail, MessageCircle, Minus, Plus, Trash2, Pencil,
  Check, CheckCheck, LogOut
} from 'lucide-react'
import * as XLSX from 'xlsx'
import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { parseTurkishNumber, parseMoneyInput, formatTurkishInput, hamTutarGirdisi } from '../utils/numberFormat'
import { sendEmail, sendShareDocumentsViaWhatsApp, logWhatsAppWebSend, getWhatsAppChannel, openWhatsAppWeb } from '../services/whatsappService'
import { getSettings } from '../services/settingsService'
import { buildDebtPayload } from '../services/debtNotificationService'
import { getClient } from '../services/clientService'
import { ODEME_TEST_MESAJI, odemeGonderimAdresleri, odemeGonderimKuyrugunuCalistir } from '../utils/odemeGonderimKuyrugu'
import { aylikDonem, aylikOdemeDurumu, aylikUcretGetir, defterTasdikUcretiGetir, hesaplaAylikTahsilatOzeti, normalizeDonem, odemeDonemi, tahsilEdildi, tasdikDonemi, ucretBaslangicOncesiAy, ucretTarifeleri } from '../utils/muhasebeUcretleri'
import { kapanisSonrasiAy } from '../utils/beyanKapanis'
import AylikUcretTarifeleri from '../components/AylikUcretTarifeleri'
import { validateTamiPaymentLink } from '../utils/tamiPaymentLink'
import {
  esmmTaslakOlustur,
  faturaAciklamasi,
  faturaKesenGetir,
  kapsananAylar,
  odemeBilgiMesaji,
  odemeGonderimKaydet,
  odemeGonderimleriGetir,
  odemeMesajiGonderWhatsApp,
} from '../services/odemeBildirimService'

const AYLER = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']

// Uzun isim/unvanlari 15 karakterde kisalt
const kisaAd = (ad) => {
  const s = (ad || '').trim()
  return s.length > 15 ? s.slice(0, 14).trimEnd() + '…' : s
}

// PDF icin Turkce karakter destekli DejaVuSans fontu (bir kez yuklenir, cache'lenir)
let _trFont // undefined: denenmedi, null: basarisiz, { base64 }: hazir
async function loadTurkishFont() {
  if (_trFont !== undefined) return _trFont
  try {
    const res = await fetch('https://unpkg.com/dejavu-fonts-ttf@2.37.3/ttf/DejaVuSans.ttf')
    if (!res.ok) throw new Error('font indirilemedi')
    const bytes = new Uint8Array(await res.arrayBuffer())
    let binary = ''
    const chunk = 0x8000
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
    }
    _trFont = { base64: btoa(binary) }
  } catch (err) {
    console.warn('PDF font yuklenemedi, ASCII yedegi kullanilacak:', err.message)
    _trFont = null
  }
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
  const [odemeForm, setOdemeForm] = useState({ tutar: '', odeme_tipi: 'nakit', odeme_tarihi: new Date().toISOString().split('T')[0], aciklama: '', mesajGonder: true, faturaTaslak: true })
  // Ödeme sonrası gönderim/taslak sonucu (modal kapanınca üstte gösterilir)
  const [bildirimSonuc, setBildirimSonuc] = useState(null)
  // Gönderilen ödeme mesajları listesi
  const [mesajListesiAcik, setMesajListesiAcik] = useState(false)
  const [mesajListesi, setMesajListesi] = useState([])
  const [mesajListesiYukleniyor, setMesajListesiYukleniyor] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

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

  const openFeeModal = (row, alan) => {
    feeDonemiSec(row.fee, alan, alan === 'onceki_borc_yillari' ? Math.min(yil - 1, 2025) : yil, yil === nowY ? nowM : 1)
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
  const [manualTamiLink, setManualTamiLink] = useState('')
  const [manualTamiSelected, setManualTamiSelected] = useState(false)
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

  // Alt toplamlar — listelenen (filtre uygulanmis) müşterilerin kalem toplamları
  const altToplamlar = {
    aylikUcret: rows.reduce((s, r) => s + (Number(r.aylikUcret) || 0), 0),
    defterTasdik: rows.reduce((s, r) => s + tasdikKayitlari(r).reduce((toplam, kayit) => toplam + kayit.kalan, 0), 0),
    oncekiDonem: rows.reduce((s, r) => s + (Number(r.oncekiKalan) || 0), 0),
    donemBorc: rows.reduce((s, r) => s + (Number(r.donemBorc) || 0), 0),
    toplamBorc: rows.reduce((s, r) => s + (Number(r.kalan) || 0), 0),
    odenen: rows.reduce((s, r) => s + (Number(r.odenen) || 0), 0),
    kalan: rows.reduce((s, r) => s + (Number(r.donemBorc) || 0), 0)
  }

  // ============ ODEME KAYDI MODAL ============
  // kalem: 1-12 (ay) veya 'Onceki Donem' / 'Defter Tasdik'
  const openOdemeModal = (row, kalem, secenekler = {}) => {
    setOncekiModalId(null)
    setTasdikModalId(null)
    setBildirimSonuc(null)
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
      faturaTaslak: true
    })
    setOdemeModal({ clientId: row.id, name: row.name || row.company || 'Musteri', kalem, varsayilanTutar, mevcut, donemKey, musteri: row })
    setFormError('')
  }

  // Yanlis isaretlenen odemeyi sil
  const handleSilPayment = async (paymentId) => {
    if (!confirm('Bu ödeme kaydını silmek istediğinizden emin misiniz?')) return
    try {
      await deletePayment(paymentId)
      const p = await getAllPayments()
      setPayments(p)
      setOdemeModal(m => {
        if (!m) return m
        return { ...m, mevcut: donemOdemeleri(p.filter(x => x.client_id === m.clientId), m.donemKey) }
      })
    } catch (err) {
      alert('Ödeme silinemedi: ' + (err.message || 'Bilinmeyen hata'))
    }
  }

  const kalemBaslik = (kalem) => typeof kalem === 'number' ? `${AYLER[kalem - 1]} ${yil}`
    : kalem === 'Defter Tasdik' ? tasdikDonemi(yil) : normalizeDonem(kalem).replace('Onceki Donem', 'Önceki Dönem')
  const kalemEtiket = (kalem) => /^Onceki Donem(?: [1-9]\d{3})?$/.test(kalem) ? 'Önceki Dönem Borcu'
    : String(kalem).startsWith('Defter Tasdik') ? 'Defter Tasdik' : 'Aylık Ücret'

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
      if (oncekiYil) {
        await addPreviousYearPayment(odemeModal.clientId, Number(oncekiYil), odeme)
      } else {
        await addPayment({
          ...odeme,
          client_id: odemeModal.clientId,
          odeme_kanali: 'manuel',
          durum: 'onaylandi',
          donem
        })
      }
      const mesajGonder = odemeForm.mesajGonder
      const faturaTaslak = odemeForm.faturaTaslak
      const musteri = odemeModal.musteri
      setOdemeModal(null)
      if (mesajGonder || faturaTaslak) setBildirimSonuc({ baslik: `${kalemBaslik(kalem)} ödemesi kaydedildi — mesaj/fatura hazırlanıyor…`, notlar: [] })
      const notlar = await odemeSonrasiBildirimler({ row: musteri, kalem, tutar, donem, mesajGonder, faturaTaslak })
      setBildirimSonuc({ baslik: `${kalemBaslik(kalem)} ödemesi kaydedildi.`, notlar })
    } catch (err) {
      setFormError(err?.message || 'Ödeme kaydedilemedi.')
    } finally {
      setSaving(false)
    }
  }

  // Ödeme kaydından sonra: güncel borç dökümüyle WhatsApp bilgi mesajı ve
  // e-SMM fatura taslağı (seçilenlere göre).
  const odemeSonrasiBildirimler = async ({ row, kalem, tutar, donem, mesajGonder, faturaTaslak }) => {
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

    const aylar = tur === 'aylik'
      ? kapsananAylar({ baslangicAy: kalem, tutar, aylikTutarlar: ozet.aylikTutarlar || row.aylikTutarlar })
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
    const aciklama = faturaAciklamasi({ tur, yil: defterYil, aylar, oncekiYil })

    if (mesajGonder) {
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
    if (faturaTaslak) {
      try {
        const satici = await faturaKesenGetir().catch(() => null)
        await esmmTaslakOlustur({ client: row, clientId: row.id, tutar, aciklama, satici })
        await odemeGonderimKaydet({
          clientId: row.id,
          channel: 'fatura',
          status: 'hazir',
          documentType: 'esmm_taslak',
          year: defterYil,
          month: typeof kalem === 'number' ? kalem : null
        })
        notlar.push(satici?.unvan ? `e-SMM fatura taslağı hazırlandı (faturayı kesen: ${satici.unvan}).` : 'e-SMM fatura taslağı hazırlandı.')
      } catch (e) {
        notlar.push('Fatura taslağı hazırlanamadı: ' + (e?.message || e))
      }
    }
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

  // ============ ONLINE ODEME LINKI ============
  const openLinkForm = async (row) => {
    setSelectedClient(row)
    const ozet = hesaplaBorcOzeti(row.fee, row.clientPayments, new Date(), row)
    const tutar = ozet.kalanBorc > 0 ? Math.round(ozet.kalanBorc) : 0
    setLinkAmount(tutar > 0 ? String(tutar) : '')
    setLinkUrl('')
    setManualTamiLink('')
    setManualTamiSelected(false)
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
        clientId: selectedClient.id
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
    const phone = selectedClient?.phone || selectedClient?.telefon || ''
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
        const waSonuc = await openWhatsAppWeb({ phone, message: fullMessage })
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

  const useManualTamiLink = () => {
    try {
      const url = validateTamiPaymentLink(manualTamiLink)
      setLinkUrl(url)
      setManualTamiSelected(true)
      setLinkError('')
    } catch (err) {
      setLinkUrl('')
      setManualTamiSelected(false)
      setLinkError(err.message)
    }
  }

  const createPaymentLink = async (event) => {
    event.preventDefault()
    if (!selectedClient?.id) return
    setLinkUrl('')
    setManualTamiSelected(false)
    const tutar = parseTurkishNumber(linkAmount)
    if (!tutar || tutar <= 0) {
      setLinkError('Gecerli bir tutar girin. Orn: 5.000,00')
      return
    }
    if (linkProvider === 'eft') {
      setLinkError('Aktif odeme saglayicisi EFT/Havale olarak secilmis. Ayarlar > Odeme Ayarlari bolumunden PayTR veya Odeal secin.')
      return
    }
    setLinkLoading(true)
    setLinkError('')
    try {
      const endpoint = linkProvider === 'odeal' ? '/api/odeal-payment' : '/api/paytr-payment'
      const res = await fetch(endpoint, {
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
  const exportExcel = () => {
    const durumText = { odendi: 'Ödendi', kismi: 'Kısmi ödeme', tahsilat: 'Ödeme var', bekliyor: 'Bekliyor', geciken: 'Geciken', kapali: 'KAPALI', acilmadi: 'AÇILMADI', yeni: 'YENİ MÜŞTERİ', yok: '-' }
    const aoa = [['#', 'Adı Soyadı', 'Aylık Ücret', 'Defter Tasdik', 'Önceki Dönem', 'Dönem Borcu', 'Toplam Borç', ...AYLER, 'Ödenen', 'Kalan']]
    rows.forEach((r, i) => {
      aoa.push([
        i + 1,
        r.name || r.company || '-',
        r.aylikUcret,
        r.defterTasdik,
        r.oncekiKalan,
        r.donemBorc,
        r.kalan,
        ...AYLER.map((_, m) => durumText[monthStatus(r, m + 1)] || '-'),
        r.odenen,
        r.donemBorc
      ])
    })
    aoa.push(['', 'Aylık Tahsilat', '', '', '', '', '', ...aylikTahsilatlar, aylikTahsilatToplam, ''])
    aoa.push([])
    aoa.push(['', 'GENEL TOPLAM', tumSatirlar.reduce((s, r) => s + r.aylikUcret, 0), tumSatirlar.reduce((s, r) => s + r.defterTasdik, 0), tumSatirlar.reduce((s, r) => s + r.oncekiKalan, 0), donemBorcToplam, kalanToplam, ...AYLER.map(() => ''), odenenToplam, donemBorcToplam])
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Odeme Takip')
    XLSX.writeFile(wb, `muhasebe_hizmet_bedeli_${yil}.xlsx`)
  }

  // ============ PDF AKTAR ============
  const exportPDF = async () => {
    const durumText = { odendi: 'Ödendi', kismi: 'Kısmi ödeme', tahsilat: 'Ödeme var', bekliyor: 'Bekliyor', geciken: 'Geciken', kapali: 'KAPALI', acilmadi: 'AÇILMADI', yeni: 'YENİ MÜŞTERİ', yok: '-' }
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' })

    // Turkce karakter destekli font (yuklenemezse helvetica + ASCII yedegi)
    const font = await loadTurkishFont()
    const fontName = font ? 'DejaVuSans' : 'helvetica'
    if (font) {
      doc.addFileToVFS('DejaVuSans.ttf', font.base64)
      doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal')
    }
    const t = (v) => (font || typeof v !== 'string') ? v : trAscii(v)

    doc.setFont(fontName)
    doc.setFontSize(14)
    doc.setTextColor(30, 58, 138)
    doc.text(t(`Muhasebe Hizmet Bedeli Takibi - ${yil}`), 40, 32)
    doc.setFontSize(8)
    doc.setTextColor(100)
    doc.text(t(`Rapor Tarihi: ${new Date().toLocaleDateString('tr-TR')}`), 40, 46)

    const head = [t(['#', 'Adı Soyadı', 'Aylık Ücret', 'Defter Tasdik', 'Önceki Dönem', 'Dönem Borcu', 'Toplam Borç', ...AYLER, 'Ödenen', 'Kalan'])]
    const body = rows.map((r, i) => [
      i + 1,
      kisaAd(r.name || r.company || '-'),
      r.aylikUcret > 0 ? fmt(r.aylikUcret) : '-',
      r.defterTasdik > 0 ? fmt(r.defterTasdik) : '-',
      r.oncekiKalan > 0 ? fmt(r.oncekiKalan) : '-',
      fmt(r.donemBorc),
      r.kalan !== 0 ? fmt(r.kalan) : '-',
      ...AYLER.map((_, mi) => durumText[monthStatus(r, mi + 1)] || '-'),
      r.odenen > 0 ? fmt(r.odenen) : '-',
      r.donemBorc !== 0 ? fmt(r.donemBorc) : '-'
    ]).map(row => row.map(t))

    const foot = [
      ['', 'Aylık Tahsilat', '', '', '', '', '', ...aylikTahsilatlar.map(x => x > 0 ? fmt(x) : '-'), fmt(aylikTahsilatToplam), ''].map(t),
      ['', 'GENEL TOPLAM',
        fmt(tumSatirlar.reduce((s, r) => s + r.aylikUcret, 0)),
        fmt(tumSatirlar.reduce((s, r) => s + r.defterTasdik, 0)),
        fmt(tumSatirlar.reduce((s, r) => s + r.oncekiKalan, 0)),
        fmt(donemBorcToplam),
        fmt(kalanToplam),
        ...AYLER.map(() => ''),
        fmt(odenenToplam),
        fmt(donemBorcToplam)
      ].map(t)
    ]

    autoTable(doc, {
      head,
      body,
      foot,
      startY: 58,
      styles: { font: fontName, fontSize: 6.5, cellPadding: 2 },
      headStyles: { font: fontName, fillColor: [30, 58, 138], textColor: 255, fontSize: 6.5 },
      footStyles: { font: fontName, fillColor: [30, 58, 95], textColor: 255, fontStyle: 'normal', fontSize: 6.5 },
      columnStyles: {
        0: { cellWidth: 18, halign: 'right' },
        1: { cellWidth: 120 },
        ...Array.from({ length: 12 }, (_, i) => ({ [i + 7]: { cellWidth: 30, halign: 'center' } })).reduce((a, b) => ({ ...a, ...b }), {}),
        19: { halign: 'right' },
        20: { halign: 'right', fontStyle: 'normal' }
      },
      didParseCell: (data) => {
        // Geciken ay hucrelerini kirmizi vurgula
        if (data.section === 'body' && data.column.index >= 7 && data.column.index <= 18) {
          const r = rows[data.row.index]
          if (r) {
            const durum = monthStatus(r, data.column.index - 6)
            if (durum === 'geciken') data.cell.styles.textColor = [220, 38, 38]
            else if (durum === 'odendi') data.cell.styles.textColor = [22, 163, 74]
            else if (durum === 'bekliyor' || durum === 'kismi' || durum === 'tahsilat') data.cell.styles.textColor = [202, 138, 4]
          }
        }
      }
    })

    doc.save(`muhasebe_hizmet_bedeli_${yil}.pdf`)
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
    if (!adresler.length) return { durum: 'atlandi', aciklama: channel === 'whatsapp' ? 'WhatsApp numarası yok' : 'E-posta adresi yok' }
    const payload = mod === 'test' ? null : await buildDebtPayload(item.clientId)
    if (durduruldu()) return { durum: 'bekliyor', aciklama: 'Gönderim durduruldu' }
    if (mod !== 'test' && !payload) return { durum: 'atlandi', aciklama: 'Borç yok veya borç bilgisi alınamadı' }
    const mesaj = mod === 'test' ? ODEME_TEST_MESAJI : payload.message
    if (channel === 'whatsapp') {
      const settings = await getSettings()
      if (durduruldu()) return { durum: 'bekliyor', aciklama: 'Gönderim durduruldu' }
      const sonuc = await sendShareDocumentsViaWhatsApp({ phone: adresler[0], message: mesaj, settings, fallbackOnHelperFailure: false })
      if (sonuc?.ok === false) throw new Error(sonuc.not || sonuc.reason || 'WhatsApp gönderimi doğrulanamadı')
      if (getWhatsAppChannel(settings) === 'web') {
        await logWhatsAppWebSend({ clientId: item.clientId, beyanType: 'muhasebe_borc', documentType: mod === 'test' ? 'test' : 'borc_bildirimi', target: adresler[0], status: sonuc?.otomatik ? 'sent' : 'pending' })
        if (!sonuc?.otomatik) return { durum: 'bekliyor_onay', aciklama: 'WhatsApp açıldı; gönderim doğrulanmadı' }
      }
      // 2.8.394: teslim durumu (gonderildi / iletildi / okundu) kuyruk satirina
      // tasinir; arayuz WhatsApp'taki gibi tik gosterir.
      return {
        durum: 'gonderildi',
        teslim: sonuc?.teslimDurumu || 'gonderildi',
        aciklama: '',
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
    <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Baslik ve kontroller */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 mb-2">
        <div>
          <h1 className="text-3xl font-bold text-white flex items-center gap-3">
            <DollarSign className="w-8 h-8 text-yellow-400" />
            <span>Muhasebe Hizmet Bedeli Takibi</span>
          </h1>
          <p className="text-gray-400 mt-1">Müşterilerinizin aylık muhasebe ödemelerini kolayca takip edin.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={yil} onChange={(e) => { setYil(Number(e.target.value)); setSelectedIds([]) }}
            className="bg-blue-900/30 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-yellow-400">
            {Array.from({ length: 4 }, (_, i) => nowY - 2 + i).map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <button onClick={() => setBuAyVurgu(!buAyVurgu)}
            className={`px-3 py-2 rounded-lg text-sm font-medium border transition-colors ${buAyVurgu ? 'bg-yellow-500/20 border-yellow-500/50 text-yellow-400' : 'bg-blue-900/30 border-blue-700/50 text-gray-300 hover:text-white'}`}>
            Bu Ay
          </button>
          <select value={filter} onChange={(e) => setFilter(e.target.value)}
            className="bg-blue-900/30 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-yellow-400">
            <option value="all">Tümü</option>
            <option value="borcu_var">Borçlu</option>
            <option value="borcu_yok">Borcu Yok</option>
          </select>
          {selectedIds.length > 0 && (
            <>
              <button onClick={() => handleTopluGonder('whatsapp')} disabled={topluGonderiyor}
                className="bg-green-600 text-white px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-1.5 hover:bg-green-500 disabled:opacity-50 transition-colors">
                <MessageCircle className="w-4 h-4" /> {topluGonderiyor ? 'Gönderiliyor...' : `WhatsApp (${selectedIds.length})`}
              </button>
              <button onClick={() => handleTopluGonder('email')} disabled={topluGonderiyor}
                className="bg-blue-500 text-white px-3 py-2 rounded-lg text-sm font-medium flex items-center gap-1.5 hover:bg-blue-400 disabled:opacity-50 transition-colors">
                <Mail className="w-4 h-4" /> {topluGonderiyor ? 'Gönderiliyor...' : `Mail (${selectedIds.length})`}
              </button>
            </>
          )}
          <button onClick={mesajListesiniAc} className="bg-blue-800/60 text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 hover:bg-blue-700 border border-blue-600/50 transition-colors"
            title="Ödeme mesajlarının kime, hangi tarih/saatte ve hangi kanaldan gönderildiğini gösterir">
            <MessageCircle className="w-4 h-4" /> Gönderilen Mesajlar
          </button>
          <button onClick={exportExcel} className="bg-green-600 text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 hover:bg-green-500 transition-colors">
            <FileSpreadsheet className="w-4 h-4" /> Excel
          </button>
          <button onClick={exportPDF} className="bg-red-500 text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 hover:bg-red-400 transition-colors">
            <FileText className="w-4 h-4" /> PDF
          </button>
        </div>
      </div>

      {bildirimSonuc && (
        <div className="mb-4 rounded-xl border border-green-500/30 bg-green-500/10 px-4 py-3 text-sm text-green-200">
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
                  <th key={ay} className={`px-2 py-3 text-center ${buAyVurgu && yil === nowY && i + 1 === nowM ? 'bg-yellow-500/10 text-yellow-400 ring-1 ring-inset ring-yellow-500/30' : ''}`}>{ay}</th>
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
                      <button type="button" onClick={() => openFeeModal(r, 'aylik_ucret')} title="Aylık ücreti düzenle"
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
                      <button type="button" onClick={() => openFeeModal(r, 'defter_tasdik_ucreti')} title="Defter tasdik tutarını düzenle"
                        className="inline-flex items-center p-1 rounded text-blue-300/70 hover:text-blue-300 hover:bg-blue-700/40 transition-colors">
                        <Pencil className="w-3 h-3" />
                      </button>
                    </td>
                    <td className="lg:sticky z-10 bg-[#1f3d78] px-3 py-2 text-right whitespace-nowrap min-w-[110px]" style={{ left: 448 }}>
                      <button type="button" onClick={() => setOncekiModalId(r.id)} title="Önceki dönem borçlarını yıllara göre görüntüle"
                        className="inline-flex items-center gap-1 text-red-400 hover:text-red-300 hover:bg-blue-700/40 rounded px-1.5 py-0.5 transition-colors">
                        ₺ {fmt(r.oncekiKalan)} <Plus className="w-3 h-3 text-green-400" />
                      </button>
                      <button type="button" onClick={() => openFeeModal(r, 'onceki_donem_borc')} title="Önceki dönem borcu tutarını düzenle"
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
                    <td className={`lg:sticky z-10 bg-[#1f3d78] px-3 py-2 text-right font-bold whitespace-nowrap min-w-[110px] shadow-[6px_0_10px_-4px_rgba(0,0,0,0.45)] ${r.kalan > 0 ? 'text-red-400' : r.kalan < 0 ? 'text-blue-400' : 'text-green-400'}`} style={{ left: 668 }}>
                      {r.kalan !== 0 ? `₺ ${fmt(r.kalan)}` : '-'}
                    </td>
                    {AYLER.map((_, mi) => {
                      const m = mi + 1
                      const durum = monthStatus(r, m)
                      return (
                        <td key={m} className={`px-1 py-2 text-center ${buAyVurgu && yil === nowY && m === nowM ? 'bg-yellow-500/5' : ''}`}>
                          {durum === 'acilmadi' ? <span className="text-xs font-semibold text-gray-400" title="Şirket bu ayda açılmamış / açılış ayı — ücret tahakkuku yok">AÇILMADI</span> : durum === 'kapali' ? <span className="text-xs font-semibold text-gray-400" title="İşyeri kapanışından sonraki ay">KAPALI</span> : durum === 'yeni' ? <span className="text-[10px] font-semibold text-blue-300" title="Ücret başlangıcından önceki ay; başka muhasebeciden devralınmış">YENİ MÜŞTERİ</span> : <button
                            onClick={() => openOdemeModal(r, m)}
                            title={`${AYLER[m - 1]} ${yil} - ${durum === 'odendi' ? 'Ödendi - tıklayıp kayıtlı ödemeyi görebilirsiniz' : durum === 'kismi' ? 'Kısmi ödeme yapıldı - ayrıntıları göster' : durum === 'tahsilat' ? 'Ödeme kaydı var; dönem ücreti belirlenmemiş' : durum === 'bekliyor' ? 'Bekliyor - tıklayıp ödeme kaydı girin' : durum === 'geciken' ? 'Geciken - tıklayıp ödeme kaydı girin' : 'Ödeme kaydı ekle'}`}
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
                    <td className={`px-3 py-2 text-right font-bold whitespace-nowrap ${r.donemBorc > 0 ? 'text-red-400' : r.donemBorc < 0 ? 'text-blue-400' : 'text-green-400'}`}>
                      {r.donemBorc !== 0 ? `₺ ${fmt(r.donemBorc)}` : '-'}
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
              <tr className="bg-blue-900/50 border-t-2 border-blue-700/40 text-xs">
                <td colSpan="7" className="px-3 py-2 text-right text-gray-400 whitespace-nowrap">Aylık Tahsilat →</td>
                {aylikTahsilatlar.map((toplam, mi) => (
                  <td key={mi} className={`px-1 py-2 text-center whitespace-nowrap ${toplam > 0 ? 'text-green-400 font-semibold' : 'text-gray-600'} ${buAyVurgu && yil === nowY && mi + 1 === nowM ? 'bg-yellow-500/5' : ''}`}>
                    {toplam > 0 ? fmt(toplam) : '-'}
                  </td>
                ))}
                <td className="px-3 py-2 text-right text-green-400 font-bold whitespace-nowrap">{fmt(aylikTahsilatToplam)}</td>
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
      <p className="text-gray-500 text-xs mt-2">Ay hücresine tıklayarak o ay için ödeme kaydı girebilirsiniz. Müşteri adının yanındaki kart simgesi online ödeme linki gönderir.</p>

      {oncekiModalRow && !feeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setOncekiModalId(null)}>
          <div className="bg-blue-900 rounded-2xl border border-blue-700/50 shadow-2xl w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5 border-b border-blue-700/30">
              <div><h3 className="text-lg font-bold text-white">Önceki Dönem Borçları</h3><p className="text-sm text-gray-400">{oncekiModalRow.name || oncekiModalRow.company}</p></div>
              <button type="button" onClick={() => setOncekiModalId(null)} className="text-gray-400 hover:text-white p-1" aria-label="Kapat"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-5 space-y-3">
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
                  </div>
                  <div className="flex items-center gap-3">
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
          <div className="bg-blue-900 rounded-2xl border border-blue-700/50 shadow-2xl w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5 border-b border-blue-700/30">
              <div><h3 className="text-lg font-bold text-white">Defter Tasdik Borçları</h3><p className="text-sm text-gray-400">{tasdikModalRow.name || tasdikModalRow.company}</p></div>
              <button type="button" onClick={() => setTasdikModalId(null)} className="text-gray-400 hover:text-white p-1" aria-label="Kapat"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-5 space-y-3">
              <div className="flex justify-between text-sm text-gray-300"><span>Yıl</span><span>Kalan borç</span></div>
              {tasdikKayitlari(tasdikModalRow).length === 0 && <p className="text-sm text-gray-400">Defter tasdik kaydı bulunmuyor.</p>}
              {tasdikKayitlari(tasdikModalRow).map(kayit => (
                <div key={kayit.donem} className="flex items-center justify-between gap-3 rounded-lg bg-blue-950/30 border border-blue-700/40 px-3 py-2 text-sm">
                  <div>
                    <span className="text-white">{kayit.yil}</span>
                    <p className="text-xs text-gray-400">Borç ₺ {fmt(kayit.borc)} • Ödenen ₺ {fmt(kayit.odenen)}</p>
                  </div>
                  <div className="flex items-center gap-3">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setOdemeModal(null)}>
          <div className="bg-blue-900 rounded-2xl border border-blue-700/50 shadow-2xl w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5 border-b border-blue-700/30">
              <h3 className="text-lg font-bold text-white">Ödeme Kaydı - {kalemBaslik(odemeModal.kalem)}</h3>
              <button onClick={() => setOdemeModal(null)} className="text-gray-400 hover:text-white p-1"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={saveOdeme} className="p-5 space-y-4">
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
                <input type="text" inputMode="decimal" value={odemeForm.tutar} required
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
                <p className="text-xs text-gray-300">Ödeme kaydedilince otomatik yapılacaklar</p>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" checked={odemeForm.mesajGonder}
                    onChange={(e) => setOdemeForm(f => ({ ...f, mesajGonder: e.target.checked }))}
                    className="mt-0.5 w-4 h-4 accent-green-500" />
                  <span className="text-xs text-gray-300">
                    <span className="text-white font-medium flex items-center gap-1"><MessageCircle className="w-3.5 h-3.5 text-green-400" /> WhatsApp ödeme bilgi mesajı gönder</span>
                    Güncel borç dökümü (dönem / defter / önceki dönem) ile birlikte gönderilir.
                  </span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input type="checkbox" checked={odemeForm.faturaTaslak}
                    onChange={(e) => setOdemeForm(f => ({ ...f, faturaTaslak: e.target.checked }))}
                    className="mt-0.5 w-4 h-4 accent-yellow-500" />
                  <span className="text-xs text-gray-300">
                    <span className="text-white font-medium flex items-center gap-1"><FileText className="w-3.5 h-3.5 text-yellow-400" /> e-SMM fatura taslağı hazırla</span>
                    Mal/hizmet: Muhasebe Hizmet Bedeli · G.V. stopajı %20 · KDV %20. e-SMM düzenleme ekranındaki Taslaklar listesine eklenir.
                  </span>
                </label>
                {/^Defter Tasdik/.test(String(odemeModal.kalem)) && (
                  <p className="text-[11px] text-blue-300">Defter tasdik ödemesi: mesaj "2026 yılı dijital dönüşüm katkı payı" olarak gönderilir.</p>
                )}
              </div>
              {odemeModal.mevcut?.length > 0 && (
                <div className="rounded-lg border border-blue-700/40 bg-blue-950/30 p-3">
                  <p className="text-xs text-gray-400 mb-2">Bu dönem için kayıtlı ödemeler (yanlış işaretlemeyi silebilirsiniz):</p>
                  <div className="space-y-1">
                    {odemeModal.mevcut.map(mp => (
                      <div key={mp.id} className="flex items-center justify-between gap-2 text-sm">
                        <span className="text-gray-300 truncate">
                          {mp.odeme_tarihi || '-'} • {mp.odeme_tipi === 'eft' ? 'EFT/Havale' : mp.odeme_tipi === 'kredi_karti' ? 'Kredi Kartı' : 'Nakit'}
                          {mp.aciklama ? <span className="text-gray-500"> • {mp.aciklama}</span> : null}
                        </span>
                        <span className="flex items-center gap-2 shrink-0">
                          <span className="text-green-400 font-medium">{fmt(mp.tutar)} TL</span>
                          <button type="button" onClick={() => handleSilPayment(mp.id)} title="Ödemeyi Sil"
                            className="text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded p-1 transition-colors">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {formError && <p className="text-red-400 text-xs">{formError}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setOdemeModal(null)} className="px-4 py-2 rounded-lg bg-blue-800/40 text-gray-300 text-sm hover:bg-blue-800/60">Vazgeç</button>
                <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-500 disabled:opacity-50">
                  {saving ? 'Kaydediliyor...' : 'Kaydet'}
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
              <div className="rounded-lg bg-blue-900/40 border border-blue-700/50 p-3 space-y-2">
                <label className="text-gray-300 text-xs block" htmlFor="tami-manual-link">Tami portalında oluşturulan Linkli Ödeme bağlantısı</label>
                <div className="flex gap-2">
                  <input id="tami-manual-link" type="url" value={manualTamiLink}
                    onChange={(event) => { setManualTamiLink(event.target.value); if (manualTamiSelected) { setLinkUrl(''); setManualTamiSelected(false) } }}
                    placeholder="https://...tami.com.tr/..."
                    className="flex-1 min-w-0 bg-blue-950/50 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-xs" />
                  <button type="button" onClick={useManualTamiLink} className="px-3 py-2 bg-blue-600 text-white rounded-lg text-xs font-medium">Bağlantıyı kullan</button>
                </div>
                <p className="text-yellow-300 text-xs">Göndermeden önce bağlantının kendi Tami hesabınıza ve bu müşteriye ait doğru tutara yönlendiğini kontrol edin. Bağlantıyı kullanmak ödeme kaydı oluşturmaz; tahsilatı Tami portalından kontrol edin. Bağlantı bu ekranda kalıcı olarak saklanmaz.</p>
                <p className="text-gray-400 text-xs">Tami Linkli Ödeme için otomatik bağlantı oluşturma desteği doğrulanmadığından bu bağlantıyı Tami portalında oluşturun.</p>
              </div>
              {linkError && <p className="text-red-400 text-xs">{linkError}</p>}
              {linkUrl && (
                <div className="rounded-lg bg-blue-900/40 border border-purple-500/30 p-3 space-y-3">
                  <p className="text-green-400 text-xs font-medium">{manualTamiSelected ? 'Tami bağlantısı paylaşım için hazır:' : 'Link oluşturuldu:'}</p>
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
                      </tr>
                    </thead>
                    <tbody>
                      {mesajListesi.map((kayit) => {
                        const musteri = musteriById.get(String(kayit.client_id))
                        const kanal = kayit.channel === 'email' ? 'Mail'
                          : kayit.channel === 'fatura' ? 'Fatura taslağı'
                            : 'WhatsApp'
                        const durum = kayit.status === 'sent' ? 'Gönderildi'
                          : kayit.status === 'pending' ? 'Onay bekliyor'
                            : kayit.status === 'failed' ? 'Hata'
                              : kayit.status === 'hazir' ? 'Taslak hazır' : kayit.status
                        const hedef = kayit.channel === 'email' ? kayit.email
                          : kayit.channel === 'fatura' ? (musteri ? 'Taslaklar listesinde' : '')
                            : kayit.phone
                        const tarih = kayit.sent_at ? new Date(kayit.sent_at).toLocaleString('tr-TR') : '-'
                        return (
                          <tr key={kayit.id} className="border-b border-blue-800/30 last:border-0 text-gray-300">
                            <td className="py-2 pr-3 whitespace-nowrap">{tarih}</td>
                            <td className="py-2 pr-3 text-white">{musteri ? (musteri.company || musteri.name) : `Müşteri ${kayit.client_id}`}</td>
                            <td className={`py-2 pr-3 whitespace-nowrap ${kayit.channel === 'email' ? 'text-blue-300' : kanal === 'Fatura taslağı' ? 'text-yellow-300' : 'text-green-300'}`}>{kanal}</td>
                            <td className="py-2 pr-3">{hedef || '-'}</td>
                            <td className={`py-2 pr-3 whitespace-nowrap ${kayit.status === 'failed' ? 'text-red-300' : kayit.status === 'pending' ? 'text-yellow-300' : 'text-green-300'}`} title={kayit.error_message || ''}>
                              {durum}{kayit.error_message ? ' — ' + kayit.error_message : ''}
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
    </div>
  )
}
