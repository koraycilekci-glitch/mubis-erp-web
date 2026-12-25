import { useState, useEffect, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useClients } from '../hooks/useClients'
import { useAuth } from '../context/AuthContext'
import {
  MessageSquareText, Send, Search, RefreshCw, CheckCircle, AlertTriangle,
  Paperclip, Calendar, User, Bot, MessageCircle, Mail, Eye, Bell, Clock
} from 'lucide-react'
import {
  ONCELIKLER, AKSIYONLAR, asistanMetniOlustur, sendMessageToClient,
  getMessages, getMessageSummaryByClient, markAllAsRead,
  musteriWhatsAppNumaralari, musteriEpostaAdresleri
} from '../services/messageService'
import { efaturaSorgula } from '../services/efaturaService'
import { openWhatsAppWeb } from '../services/whatsappService'

const HAZIR_SABLONLAR = [
  {
    id: 'kdv_belge',
    baslik: 'KDV belge talebi',
    metin: 'KDV beyannamesi için alış ve satış faturalarınızı göndermenizi rica ederim.',
    aksiyon: 'belge_talebi',
    oncelik: 'onemli'
  },
  {
    id: 'muhtasar',
    baslik: 'Muhtasar hatırlatma',
    metin: 'Muhtasar beyannamenizin son günü yaklaşmaktadır. Gerekli belgeleri bugün göndermenizi rica ederim.',
    aksiyon: 'belge_talebi',
    oncelik: 'acil'
  },
  {
    id: 'sgk',
    baslik: 'SGK bildirimi',
    metin: 'SGK bildirgeniz hazırlanmıştır. Prim ödemenizi son ödeme tarihine kadar yapmanızı rica ederiz.',
    aksiyon: 'odeme',
    oncelik: 'onemli'
  },
  {
    id: 'beyanname_onay',
    baslik: 'Beyanname onayı',
    metin: 'Beyannameniz hazırlanmıştır. Portal üzerinden kontrol edip onaylamanızı rica ederiz.',
    aksiyon: 'beyanname_onay',
    oncelik: 'normal'
  },
  {
    id: 'ucret',
    baslik: 'Muhasebe ücreti',
    metin: 'Muhasebe ücreti ödemeniz ile ilgili bilgi almak isteriz. Detayları portal üzerinden görebilirsiniz.',
    aksiyon: 'odeme',
    oncelik: 'normal'
  },
  {
    id: 'evrak_eksik',
    baslik: 'Eksik evrak',
    metin: 'Bu döneme ait bazı evraklarınız tarafımıza ulaşmamıştır. Eksik belgeleri yüklemenizi rica ederiz.',
    aksiyon: 'belge_talebi',
    oncelik: 'onemli'
  }
]

const ONCELIK_STIL = {
  normal: 'bg-green-500/15 text-green-300 border-green-500/30',
  onemli: 'bg-yellow-500/15 text-yellow-300 border-yellow-500/30',
  acil: 'bg-red-500/15 text-red-300 border-red-500/30'
}

// Mesaj yazma formu — hem TEK müşteri hem SEÇİLİ TOPLU gönderim için kullanılır.
// Tüm mesaj tipleri (aciliyet, aksiyon butonu, son tarih, kanallar) burada.
function MesajFormu({
  baslik = 'Yeni Mesaj',
  aciklama = '',
  metin, setMetin, oncelik, setOncelik, aksiyon, setAksiyon, sonTarih, setSonTarih,
  kanallar, kanalDegistir, onizleme, sonuc, gonderiliyor, onGonder,
  butonMetni = 'Asistan ile Gönder', ilerleme = null
}) {
  const sablonUygula = (s) => {
    setMetin(s.metin)
    setAksiyon(s.aksiyon)
    setOncelik(s.oncelik)
  }
  const sonucStil = sonuc?.tip === 'ok'
    ? 'bg-green-500/15 border border-green-500/40 text-green-300'
    : sonuc?.tip === 'kismi'
      ? 'bg-yellow-500/15 border border-yellow-500/40 text-yellow-200'
      : 'bg-red-500/15 border border-red-500/40 text-red-300'
  const SonucIkon = sonuc?.tip === 'ok' ? CheckCircle : AlertTriangle

  return (
    <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 p-5">
      <h2 className="text-white font-semibold text-sm mb-1 flex items-center gap-2">
        <Send className="w-4 h-4 text-yellow-400" />
        {baslik}
      </h2>
      {aciklama && <p className="text-blue-200/70 text-xs mb-3">{aciklama}</p>}

      {/* Hazir sablonlar */}
      <div className="flex flex-wrap gap-2 mb-4 mt-3">
        {HAZIR_SABLONLAR.map(s => (
          <button
            key={s.id}
            onClick={() => sablonUygula(s)}
            className="px-3 py-1.5 rounded-lg bg-blue-950/50 border border-blue-800/40 text-blue-200 text-xs hover:border-blue-600/60 hover:text-white transition-colors"
          >
            {s.baslik}
          </button>
        ))}
      </div>

      <textarea
        value={metin}
        onChange={e => setMetin(e.target.value)}
        rows={4}
        placeholder="Müşteriye iletmek istediğiniz mesajı yazın..."
        className="w-full bg-blue-950/50 border border-blue-800/40 rounded-xl px-4 py-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-600 resize-none mb-4"
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
        <div>
          <label className="block text-gray-400 text-xs mb-1.5">Aciliyet</label>
          <div className="flex gap-1.5">
            {ONCELIKLER.map(o => (
              <button
                key={o.id}
                onClick={() => setOncelik(o.id)}
                className={`flex-1 px-2 py-2 rounded-lg text-xs font-medium border transition-all ${
                  oncelik === o.id ? ONCELIK_STIL[o.id] : 'bg-blue-950/40 text-gray-400 border-blue-800/40'
                }`}
              >
                {o.ikon} {o.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-gray-400 text-xs mb-1.5">Aksiyon Butonu</label>
          <select
            value={aksiyon}
            onChange={e => setAksiyon(e.target.value)}
            className="w-full bg-blue-950/50 border border-blue-800/40 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-600"
          >
            {AKSIYONLAR.map(a => (
              <option key={a.id} value={a.id}>{a.label}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-gray-400 text-xs mb-1.5">Son Tarih</label>
          <input
            type="date"
            value={sonTarih}
            onChange={e => setSonTarih(e.target.value)}
            className="w-full bg-blue-950/50 border border-blue-800/40 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-600"
          />
        </div>
      </div>

      {/* Kanallar */}
      <div className="mb-4">
        <label className="block text-gray-400 text-xs mb-1.5">Gönderim Kanalları</label>
        <div className="flex flex-wrap gap-2">
          <span className="px-3 py-2 rounded-lg bg-blue-600/25 border border-blue-500/40 text-blue-200 text-xs font-medium flex items-center gap-1.5">
            <Bot className="w-3.5 h-3.5" /> MUBİS Asistan (her zaman)
          </span>
          <button
            onClick={() => kanalDegistir('whatsapp')}
            className={`px-3 py-2 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-all ${
              kanallar.includes('whatsapp')
                ? 'bg-green-500/20 text-green-300 border-green-500/40'
                : 'bg-blue-950/40 text-gray-400 border-blue-800/40'
            }`}
          >
            <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
          </button>
          <button
            onClick={() => kanalDegistir('email')}
            className={`px-3 py-2 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-all ${
              kanallar.includes('email')
                ? 'bg-purple-500/20 text-purple-300 border-purple-500/40'
                : 'bg-blue-950/40 text-gray-400 border-blue-800/40'
            }`}
          >
            <Mail className="w-3.5 h-3.5" /> E-posta
          </button>
        </div>
      </div>

      {/* Onizleme */}
      {onizleme && (
        <div className="bg-blue-950/50 border border-blue-800/40 rounded-xl p-4 mb-4">
          <div className="flex items-center gap-2 mb-2">
            <Eye className="w-3.5 h-3.5 text-yellow-400" />
            <span className="text-yellow-400 text-xs font-semibold">Müşteri bu şekilde görecek</span>
          </div>
          <pre className="text-gray-200 text-xs whitespace-pre-wrap font-sans leading-relaxed">{onizleme}</pre>
          {aksiyon !== 'none' && (
            <div className="mt-3 inline-flex items-center gap-1.5 bg-blue-600 text-white text-xs font-medium px-3 py-2 rounded-lg">
              <Paperclip className="w-3.5 h-3.5" />
              {AKSIYONLAR.find(a => a.id === aksiyon)?.buton}
            </div>
          )}
        </div>
      )}

      {/* Toplu gonderim ilerlemesi */}
      {ilerleme && (
        <div className="mb-4">
          <div className="flex justify-between text-xs text-blue-200/80 mb-1.5">
            <span className="truncate">{ilerleme.ad ? `Gönderiliyor: ${ilerleme.ad}` : 'Gönderiliyor...'}</span>
            <span className="flex-shrink-0">{ilerleme.islenen}/{ilerleme.toplam}</span>
          </div>
          <div className="h-1.5 rounded-full bg-blue-950/70 overflow-hidden">
            <div
              className="h-full bg-yellow-400 transition-all"
              style={{ width: `${Math.round((ilerleme.islenen / Math.max(1, ilerleme.toplam)) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {sonuc && (
        <div className={`rounded-xl p-3 mb-4 flex items-start gap-2 text-sm ${sonucStil}`}>
          <SonucIkon className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <span>{sonuc.mesaj}</span>
        </div>
      )}

      <button
        onClick={onGonder}
        disabled={gonderiliyor || !metin.trim()}
        className="btn-gold px-6 py-3 flex items-center gap-2 disabled:opacity-50"
      >
        {gonderiliyor ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        {butonMetni}
      </button>
    </div>
  )
}

export default function MesajMerkezi() {
  const { clients, loading: clientsLoading } = useClients()
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()

  const [arama, setArama] = useState('')
  const [seciliId, setSeciliId] = useState(null)
  const [ozet, setOzet] = useState({})
  const [mesajlar, setMesajlar] = useState([])
  const [mesajYukleniyor, setMesajYukleniyor] = useState(false)

  // Form
  const [metin, setMetin] = useState('')
  const [oncelik, setOncelik] = useState('normal')
  const [aksiyon, setAksiyon] = useState('none')
  const [sonTarih, setSonTarih] = useState('')
  const [kanallar, setKanallar] = useState(['portal'])
  const [gonderiliyor, setGonderiliyor] = useState(false)
  const [sonuc, setSonuc] = useState(null)

  // Secimli TOPLU mesaj
  const [seciliIdler, setSeciliIdler] = useState([])
  const [topluGonderiliyor, setTopluGonderiliyor] = useState(false)
  const [topluSonuc, setTopluSonuc] = useState(null)
  const [topluIlerleme, setTopluIlerleme] = useState(null)

  // 2.7.575: Musteri "fatura güncelleme talebi" mesajlarina admin tarafi "Fatura Güncelle" düğmesi
  const [fgIslem, setFgIslem] = useState({ mesajId: null, calisiyor: false, metin: '' })

  const faturaGuncelle = async (m) => {
    if (!seciliMusteri || fgIslem.calisiyor) return
    // Dönem bilgisi mesaj metninden okunur (dönem: AA/YYYY); yoksa içinde bulunulan ay
    const dt = /dönem:\s*(\d{2})\/(\d{4})/.exec(m.message || '')
    const simdi = new Date()
    const ay = dt ? parseInt(dt[1], 10) : simdi.getMonth() + 1
    const yil = dt ? parseInt(dt[2], 10) : simdi.getFullYear()
    const donemEtiket = `${String(ay).padStart(2, '0')}/${yil}`
    setFgIslem({ mesajId: m.id, calisiyor: true, metin: `[${donemEtiket}] Luca sorgusu başlatıldı — yardımcı program penceresini izleyin (birkaç dakika sürebilir).` })
    try {
      const sonuc = await efaturaSorgula({
        client: seciliMusteri,
        yil,
        ay,
        sorguTip: 'efatura',
        yon: 'hepsi',
        mod: 'sorgula',
        kaynak: 'luca',
        onDurum: (d) => {
          if (d === 'luca-girisi') setFgIslem(f => ({ ...f, metin: `[${donemEtiket}] Luca bağlantısı ve sorgu işlemi sürüyor; yanıt bekleniyor...` }))
          else if (d === 'dosya-bekleniyor') setFgIslem(f => ({ ...f, metin: `[${donemEtiket}] Faturalar indiriliyor, lütfen bekleyin...` }))
          else if (d === 'yukleniyor') setFgIslem(f => ({ ...f, metin: `[${donemEtiket}] İndirilen faturalar MUBiS'e yükleniyor...` }))
        }
      })
      const sayi = sonuc?.sayi ?? 0
      await sendMessageToClient({
        clientId: seciliMusteri.id,
        clientName: seciliMusteri.name,
        title: 'Fatura Yükleme',
        message: `${donemEtiket} dönemine ait güncel faturalarınız sisteme yüklendi.${sayi ? ` İşlenen dosya sayısı: ${sayi}.` : ''}`,
        priority: 'normal',
        actionType: 'bilgi',
        channels: ['portal'],
        senderName: kisaAd
      })
      setFgIslem({ mesajId: m.id, calisiyor: false, metin: `Tamamlandı — [${donemEtiket}] güncel faturalar MUBiS'e yüklendi, müşteriye bildirim gönderildi.` })
      loadMesajlar(seciliMusteri.id)
    } catch (e) {
      setFgIslem({ mesajId: m.id, calisiyor: false, metin: 'Hata: ' + (e?.message || 'Fatura sorgulama başarısız') })
    }
  }

  const listeSonu = useRef(null)

  const seciliMusteri = useMemo(
    () => clients.find(c => String(c.id) === String(seciliId)) || null,
    [clients, seciliId]
  )

  const kisaAd = (user?.name || user?.username || 'Yönetici').split(' ')[0]

  useEffect(() => { loadOzet() }, [])
  useEffect(() => { if (seciliId) loadMesajlar(seciliId) }, [seciliId])
  useEffect(() => { listeSonu.current?.scrollIntoView({ behavior: 'smooth' }) }, [mesajlar])

  // Bildirimden gelindiyse (?clientId=...) ilgili musteriyi otomatik sec
  useEffect(() => {
    const cid = searchParams.get('clientId')
    if (cid) {
      setSeciliId(cid)
      setSearchParams({}, { replace: true })
    }
  }, [searchParams])

  const loadOzet = async () => {
    setOzet(await getMessageSummaryByClient())
  }

  const loadMesajlar = async (id) => {
    setMesajYukleniyor(true)
    const data = await getMessages(id)
    setMesajlar(data)
    setMesajYukleniyor(false)
    markAllAsRead(id, 'client').then(loadOzet)
  }

  const filtreliMusteriler = useMemo(() => {
    const q = arama.trim().toLowerCase()
    const liste = q
      ? clients.filter(c =>
          (c.name || '').toLowerCase().includes(q) ||
          (c.company || '').toLowerCase().includes(q) ||
          String(c.vkn || '').includes(q) ||
          String(c.tc || '').includes(q))
      : clients
    // Müşteri listesi ALFABETİK (Türkçe sıralama) gösterilir.
    const ad = c => String(c?.name || c?.company || c?.shortName || '').trim()
    return [...liste].sort((a, b) => ad(a).localeCompare(ad(b), 'tr', { sensitivity: 'base' }))
  }, [clients, arama])

  // ---- Secimli toplu gonderim yardimcilari ----
  const seciliMi = (id) => seciliIdler.some(x => String(x) === String(id))
  const secimDegistir = (id) => setSeciliIdler(prev =>
    prev.some(x => String(x) === String(id))
      ? prev.filter(x => String(x) !== String(id))
      : [...prev, id]
  )
  const tumunuSec = () => setSeciliIdler(filtreliMusteriler.map(c => c.id))
  const secimiTemizle = () => setSeciliIdler([])
  const filtreHepSecili = filtreliMusteriler.length > 0 &&
    filtreliMusteriler.every(c => seciliIdler.some(x => String(x) === String(c.id)))

  const topluMusteriler = useMemo(
    () => clients.filter(c => seciliIdler.some(x => String(x) === String(c.id))),
    [clients, seciliIdler]
  )

  const onizleme = useMemo(() => {
    if (!metin.trim()) return ''
    return asistanMetniOlustur({
      message: metin,
      priority: oncelik,
      actionType: aksiyon,
      dueDate: sonTarih || null,
      clientName: seciliMusteri?.name || topluMusteriler[0]?.name || '',
      senderName: `${kisaAd} (SMMM)`
    })
  }, [metin, oncelik, aksiyon, sonTarih, seciliMusteri, topluMusteriler, kisaAd])

  const kanalDegistir = (k) => {
    setKanallar(prev => {
      if (k === 'portal') return prev
      return prev.includes(k) ? prev.filter(x => x !== k) : [...prev, k]
    })
  }

  const sablonUygula = (s) => {
    setMetin(s.metin)
    setAksiyon(s.aksiyon)
    setOncelik(s.oncelik)
  }

  const gonder = async () => {
    if (!seciliMusteri) { setSonuc({ tip: 'hata', mesaj: 'Önce bir müşteri seçin' }); return }
    if (!metin.trim()) { setSonuc({ tip: 'hata', mesaj: 'Mesaj boş olamaz' }); return }

    setGonderiliyor(true)
    setSonuc(null)
    try {
      const r = await sendMessageToClient({
        clientId: seciliMusteri.id,
        clientName: seciliMusteri.name,
        message: metin,
        priority: oncelik,
        actionType: aksiyon,
        dueDate: sonTarih || null,
        channels: kanallar,
        senderName: kisaAd
      })

      // WhatsApp secildiyse yardimci (VPS/yerel) uzerinden gonderilir.
      // Müşteri kartındaki WA işaretli TÜM numaralara gönderilir.
      let bilgi = 'Mesaj asistan üzerinden müşteriye iletildi.'
      if (kanallar.includes('whatsapp')) {
        const numaralar = musteriWhatsAppNumaralari(seciliMusteri)
        if (!numaralar.length) {
          bilgi += ' (WhatsApp: kayıtlı WA numarası yok)'
        } else {
          let gonderilen = 0
          const sorunlu = []
          for (const kisi of numaralar) {
            const waSonuc = await openWhatsAppWeb({ phone: kisi.phone, message: r.message.assistant_message })
            if (waSonuc?.ok === false) sorunlu.push(`${kisi.name || kisi.phone}: ${waSonuc?.not || waSonuc?.reason || 'gönderilemedi'}`)
            else gonderilen++
          }
          bilgi += ` WhatsApp: ${gonderilen}/${numaralar.length} numaraya gönderildi.`
          if (sorunlu.length) bilgi += ` (Gönderilemeyen — ${sorunlu.join('; ')})`
        }
      }

      if (r.email?.gonderildi) bilgi += ` E-posta: ${(r.email.adresler || [r.email.adres]).join(', ')}`
      if (r.email && !r.email.gonderildi && r.email.hata) bilgi += ` (E-posta gönderilemedi: ${r.email.hata})`
      if (r.email?.hatali?.length) bilgi += ` (E-posta gönderilemeyen: ${r.email.hatali.map(h => h.adres).join(', ')})`
      setSonuc({ tip: 'ok', mesaj: bilgi })
      setMetin('')
      setSonTarih('')
      setAksiyon('none')
      setOncelik('normal')
      loadMesajlar(seciliMusteri.id)
      loadOzet()
    } catch (e) {
      setSonuc({ tip: 'hata', mesaj: e.message })
    }
    setGonderiliyor(false)
  }

  // Secili TUM musterilere ayni mesaji gonderir (tum mesaj tipleri desteklenir).
  const topluGonder = async () => {
    if (!topluMusteriler.length) { setTopluSonuc({ tip: 'hata', mesaj: 'Önce en az bir müşteri seçin' }); return }
    if (!metin.trim()) { setTopluSonuc({ tip: 'hata', mesaj: 'Mesaj boş olamaz' }); return }

    setTopluGonderiliyor(true)
    setTopluSonuc(null)
    const basarili = []
    const hatali = []
    const waSorunlu = []
    const epostaYok = []

    for (let i = 0; i < topluMusteriler.length; i++) {
      const c = topluMusteriler[i]
      setTopluIlerleme({ islenen: i, toplam: topluMusteriler.length, ad: c.name })
      try {
        const r = await sendMessageToClient({
          clientId: c.id,
          clientName: c.name,
          message: metin,
          priority: oncelik,
          actionType: aksiyon,
          dueDate: sonTarih || null,
          channels: kanallar,
          senderName: kisaAd
        })

        if (kanallar.includes('whatsapp')) {
          const tel = c.phone || c.phonenumbers?.[0]?.phone
          if (tel) {
            try {
              const wa = await openWhatsAppWeb({ phone: tel, message: r.message.assistant_message })
              if (wa?.ok === false) waSorunlu.push(c.name)
            } catch { waSorunlu.push(c.name) }
          } else {
            waSorunlu.push(c.name)
          }
        }
        if (r.email && !r.email.gonderildi) epostaYok.push(c.name)
        basarili.push(c.name)
      } catch (e) {
        hatali.push(`${c.name}: ${e.message}`)
      }
    }
    setTopluIlerleme(null)
    setTopluGonderiliyor(false)

    const notlar = []
    if (waSorunlu.length) notlar.push(`WhatsApp gönderilemeyen: ${waSorunlu.length}`)
    if (epostaYok.length) notlar.push(`E-posta gönderilemeyen: ${epostaYok.length}`)
    if (hatali.length) notlar.push(`Başarısız: ${hatali.slice(0, 3).join('; ')}${hatali.length > 3 ? '…' : ''}`)

    setTopluSonuc({
      tip: hatali.length === 0 ? 'ok' : (basarili.length ? 'kismi' : 'hata'),
      mesaj: `${basarili.length}/${topluMusteriler.length} müşteriye mesaj gönderildi.${notlar.length ? ' ' + notlar.join(' · ') : ''}`
    })

    if (basarili.length) {
      setMetin('')
      setSonTarih('')
      setAksiyon('none')
      setOncelik('normal')
      loadOzet()
      if (seciliMusteri) loadMesajlar(seciliMusteri.id)
    }
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
      {/* Baslik */}
      <div className="flex items-center gap-3 mb-6">
        <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center">
          <MessageSquareText className="w-6 h-6 text-white" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-white">Mesaj Merkezi</h1>
          <p className="text-blue-200/60 text-sm">Mesajlarınız MUBİS Asistan üzerinden müşteriye iletilir</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* ══ MUSTERI LISTESI ══ */}
        <div className="lg:col-span-4 xl:col-span-3">
          <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 overflow-hidden">
            <div className="p-3 border-b border-blue-700/30">
              <div className="relative">
                <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={arama}
                  onChange={e => setArama(e.target.value)}
                  placeholder="Müşteri ara..."
                  className="w-full bg-blue-950/50 border border-blue-800/40 rounded-xl pl-9 pr-3 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-600"
                />
              </div>
              {/* Toplu secim kontrolleri */}
              <div className="flex items-center justify-between mt-2.5 gap-2">
                <label className="flex items-center gap-2 cursor-pointer select-none min-w-0">
                  <input
                    type="checkbox"
                    className="w-4 h-4 rounded border-blue-700 bg-blue-950/60 accent-yellow-400 flex-shrink-0"
                    checked={filtreHepSecili}
                    onChange={() => (filtreHepSecili ? secimiTemizle() : tumunuSec())}
                  />
                  <span className="text-blue-200 text-xs truncate">
                    {filtreHepSecili ? 'Seçimi temizle' : 'Tümünü seç'}
                  </span>
                </label>
                <span className={`text-xs flex-shrink-0 ${seciliIdler.length ? 'text-yellow-300 font-semibold' : 'text-gray-500'}`}>
                  {seciliIdler.length ? `${seciliIdler.length} seçili` : 'Seçim yok'}
                </span>
              </div>
            </div>
            <div className="max-h-[640px] overflow-y-auto">
              {clientsLoading && (
                <div className="p-6 text-center text-gray-400 text-sm">
                  <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2" />
                  Müşteriler yükleniyor...
                </div>
              )}
              {!clientsLoading && filtreliMusteriler.length === 0 && (
                <div className="p-6 text-center text-gray-500 text-sm">Müşteri bulunamadı</div>
              )}
              {filtreliMusteriler.map(c => {
                const o = ozet[c.id]
                const aktif = String(c.id) === String(seciliId)
                const secili = seciliMi(c.id)
                return (
                  <div
                    key={c.id}
                    className={`w-full flex items-start gap-2.5 px-3 py-3 border-b border-blue-800/20 transition-colors ${
                      aktif ? 'bg-blue-600/25' : secili ? 'bg-yellow-400/5' : 'hover:bg-blue-800/25'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={secili}
                      onChange={() => secimDegistir(c.id)}
                      className="mt-1 w-4 h-4 rounded border-blue-700 bg-blue-950/60 accent-yellow-400 flex-shrink-0 cursor-pointer"
                      title="Toplu mesaj için seç"
                    />
                    <button
                      onClick={() => setSeciliId(c.id)}
                      className="flex-1 min-w-0 text-left"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-blue-700/40 flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                          {(c.name || '?').slice(0, 2).toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-white text-sm font-medium truncate">{c.name}</div>
                          <div className="text-gray-400 text-xs truncate">
                            {o?.sonMesaj ? (o.sonMesaj.sender === 'admin' ? 'Siz: ' : '') + o.sonMesaj.message : (c.company || 'Henüz mesaj yok')}
                          </div>
                        </div>
                        {o?.okunmamis > 0 && (
                          <span className="bg-red-500 text-white text-[10px] font-bold rounded-full min-w-[18px] h-[18px] px-1.5 flex items-center justify-center flex-shrink-0">
                            {o.okunmamis}
                          </span>
                        )}
                      </div>
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        {/* ══ SOHBET + FORM ══ */}
        <div className="lg:col-span-8 xl:col-span-9 space-y-6">
          {!seciliMusteri && topluMusteriler.length === 0 && (
            <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 p-12 text-center">
              <Bot className="w-12 h-12 text-blue-400/60 mx-auto mb-4" />
              <h2 className="text-white font-semibold mb-1">Mesaj göndermek için müşteri seçin</h2>
              <p className="text-gray-400 text-sm">
                Tek müşteri seçebilir veya soldaki onay kutularıyla birden fazla müşteri seçip
                <span className="text-yellow-300"> toplu mesaj </span>
                gönderebilirsiniz.
              </p>
            </div>
          )}

          {/* ══ SECILEDEN TOPLU MESAJ ══ */}
          {topluMusteriler.length > 0 && (
            <div className="space-y-3">
              <div className="bg-yellow-400/10 border border-yellow-400/30 rounded-xl px-4 py-3 flex items-start gap-2">
                <User className="w-4 h-4 text-yellow-300 mt-0.5 flex-shrink-0" />
                <div className="min-w-0">
                  <div className="text-yellow-200 text-sm font-semibold">
                    {topluMusteriler.length} müşteri seçildi — toplu mesaj
                  </div>
                  <div className="text-yellow-100/70 text-xs truncate">
                    {topluMusteriler.slice(0, 4).map(c => c.name).join(', ')}
                    {topluMusteriler.length > 4 ? ` ve ${topluMusteriler.length - 4} müşteri daha` : ''}
                  </div>
                </div>
                <button
                  onClick={secimiTemizle}
                  className="ml-auto text-xs text-yellow-200 hover:text-white underline flex-shrink-0"
                >
                  Seçimi temizle
                </button>
              </div>
              <MesajFormu
                baslik={`Toplu Mesaj (${topluMusteriler.length} müşteri)`}
                aciklama="Aynı mesaj seçili tüm müşterilere gönderilir. Aciliyet, aksiyon butonu, son tarih ve kanallar tüm alıcılar için geçerlidir."
                metin={metin}
                setMetin={setMetin}
                oncelik={oncelik}
                setOncelik={setOncelik}
                aksiyon={aksiyon}
                setAksiyon={setAksiyon}
                sonTarih={sonTarih}
                setSonTarih={setSonTarih}
                kanallar={kanallar}
                kanalDegistir={kanalDegistir}
                onizleme={onizleme}
                sonuc={topluSonuc}
                gonderiliyor={topluGonderiliyor}
                onGonder={topluGonder}
                ilerleme={topluIlerleme}
                butonMetni={`${topluMusteriler.length} Müşteriye Gönder`}
              />
            </div>
          )}

          {seciliMusteri && (
            <>
              {/* Sohbet gecmisi */}
              <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-blue-700/30 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white text-xs font-bold">
                      {(seciliMusteri.name || '?').slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <div className="text-white text-sm font-semibold">{seciliMusteri.name}</div>
                      <div className="text-gray-400 text-xs">{seciliMusteri.company || seciliMusteri.vkn || ''}</div>
                    </div>
                  </div>
                  <button
                    onClick={() => loadMesajlar(seciliMusteri.id)}
                    className="p-2 text-gray-400 hover:text-white rounded-lg hover:bg-blue-800/40"
                    title="Yenile"
                  >
                    <RefreshCw className={`w-4 h-4 ${mesajYukleniyor ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                <div className="p-4 space-y-3 max-h-[340px] overflow-y-auto">
                  {mesajlar.length === 0 && !mesajYukleniyor && (
                    <div className="text-center text-gray-500 text-sm py-8">Bu müşteriyle henüz mesajlaşma yok</div>
                  )}
                  {mesajlar.map(m => {
                    const bizden = m.sender === 'admin'
                    const faturaTalebi = !bizden && /fatura güncelleme talebi/i.test(m.message || '')
                    return (
                      <div key={m.id} className={`flex flex-col ${bizden ? 'items-end' : 'items-start'}`}>
                        <div className={`max-w-[80%] rounded-2xl px-4 py-3 ${
                          bizden
                            ? 'bg-blue-600 text-white rounded-br-md'
                            : 'bg-blue-950/60 text-gray-100 border border-blue-800/40 rounded-bl-md'
                        }`}>
                          {bizden && m.priority !== 'normal' && (
                            <span className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full border mb-1.5 ${ONCELIK_STIL[m.priority]}`}>
                              {m.priority === 'acil' ? 'ACİL' : 'ÖNEMLİ'}
                            </span>
                          )}
                          <div className="text-sm whitespace-pre-wrap leading-relaxed">{m.message}</div>
                          {m.due_date && (
                            <div className="mt-2 text-[11px] flex items-center gap-1 opacity-80">
                              <Calendar className="w-3 h-3" />
                              Son tarih: {new Date(m.due_date).toLocaleDateString('tr-TR')}
                            </div>
                          )}
                          <div className="mt-1.5 text-[10px] opacity-60 flex items-center gap-2">
                            {bizden && m.sender_name && <span>{m.sender_name}</span>}
                            <span>{new Date(m.created_at).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                            {bizden && m.is_read && <span className="text-green-300">okundu</span>}
                          </div>
                        </div>
                        {/* 2.7.575: Fatura güncelleme talebi mesajına admin aksiyon düğmesi */}
                        {faturaTalebi && (
                          <>
                            <button
                              onClick={() => faturaGuncelle(m)}
                              disabled={fgIslem.calisiyor}
                              title="Müşterinin faturalarını Luca'dan sorgulayıp MUBiS'e yükler; bitince müşteriye bildirim gider"
                              className="mt-1.5 flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold bg-gradient-to-b from-yellow-300 to-amber-500 border-b-4 border-amber-700 text-blue-950 hover:from-yellow-200 hover:to-amber-400 active:translate-y-0.5 active:border-b-2 transition-all disabled:opacity-60"
                            >
                              {fgIslem.calisiyor && fgIslem.mesajId === m.id ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                              Fatura Güncelle
                            </button>
                            {fgIslem.mesajId === m.id && fgIslem.metin && (
                              <div className={`mt-1 max-w-[80%] rounded-lg px-3 py-2 text-[11px] border ${
                                fgIslem.calisiyor
                                  ? 'bg-blue-500/10 border-blue-500/30 text-blue-200'
                                  : fgIslem.metin.startsWith('Hata')
                                    ? 'bg-red-500/10 border-red-500/30 text-red-200'
                                    : 'bg-green-500/10 border-green-500/30 text-green-200'
                              }`}>
                                {fgIslem.metin}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )
                  })}
                  <div ref={listeSonu} />
                </div>
              </div>

              {/* Yeni mesaj formu */}
              <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 p-5">
                <h2 className="text-white font-semibold text-sm mb-4 flex items-center gap-2">
                  <Send className="w-4 h-4 text-yellow-400" />
                  Yeni Mesaj
                </h2>

                {/* Hazir sablonlar */}
                <div className="flex flex-wrap gap-2 mb-4">
                  {HAZIR_SABLONLAR.map(s => (
                    <button
                      key={s.id}
                      onClick={() => sablonUygula(s)}
                      className="px-3 py-1.5 rounded-lg bg-blue-950/50 border border-blue-800/40 text-blue-200 text-xs hover:border-blue-600/60 hover:text-white transition-colors"
                    >
                      {s.baslik}
                    </button>
                  ))}
                </div>

                <textarea
                  value={metin}
                  onChange={e => setMetin(e.target.value)}
                  rows={4}
                  placeholder="Müşteriye iletmek istediğiniz mesajı yazın..."
                  className="w-full bg-blue-950/50 border border-blue-800/40 rounded-xl px-4 py-3 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-600 resize-none mb-4"
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
                  <div>
                    <label className="block text-gray-400 text-xs mb-1.5">Aciliyet</label>
                    <div className="flex gap-1.5">
                      {ONCELIKLER.map(o => (
                        <button
                          key={o.id}
                          onClick={() => setOncelik(o.id)}
                          className={`flex-1 px-2 py-2 rounded-lg text-xs font-medium border transition-all ${
                            oncelik === o.id ? ONCELIK_STIL[o.id] : 'bg-blue-950/40 text-gray-400 border-blue-800/40'
                          }`}
                        >
                          {o.ikon} {o.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-gray-400 text-xs mb-1.5">Aksiyon Butonu</label>
                    <select
                      value={aksiyon}
                      onChange={e => setAksiyon(e.target.value)}
                      className="w-full bg-blue-950/50 border border-blue-800/40 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-600"
                    >
                      {AKSIYONLAR.map(a => (
                        <option key={a.id} value={a.id}>{a.label}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-gray-400 text-xs mb-1.5">Son Tarih</label>
                    <input
                      type="date"
                      value={sonTarih}
                      onChange={e => setSonTarih(e.target.value)}
                      className="w-full bg-blue-950/50 border border-blue-800/40 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>

                {/* Kanallar */}
                <div className="mb-4">
                  <label className="block text-gray-400 text-xs mb-1.5">Gönderim Kanalları</label>
                  <div className="flex flex-wrap gap-2">
                    <span className="px-3 py-2 rounded-lg bg-blue-600/25 border border-blue-500/40 text-blue-200 text-xs font-medium flex items-center gap-1.5">
                      <Bot className="w-3.5 h-3.5" /> MUBİS Asistan (her zaman)
                    </span>
                    <button
                      onClick={() => kanalDegistir('whatsapp')}
                      className={`px-3 py-2 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-all ${
                        kanallar.includes('whatsapp')
                          ? 'bg-green-500/20 text-green-300 border-green-500/40'
                          : 'bg-blue-950/40 text-gray-400 border-blue-800/40'
                      }`}
                    >
                      <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
                    </button>
                    <button
                      onClick={() => kanalDegistir('email')}
                      className={`px-3 py-2 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-all ${
                        kanallar.includes('email')
                          ? 'bg-purple-500/20 text-purple-300 border-purple-500/40'
                          : 'bg-blue-950/40 text-gray-400 border-blue-800/40'
                      }`}
                    >
                      <Mail className="w-3.5 h-3.5" /> E-posta
                    </button>
                  </div>
                </div>

                {/* Onizleme */}
                {onizleme && (
                  <div className="bg-blue-950/50 border border-blue-800/40 rounded-xl p-4 mb-4">
                    <div className="flex items-center gap-2 mb-2">
                      <Eye className="w-3.5 h-3.5 text-yellow-400" />
                      <span className="text-yellow-400 text-xs font-semibold">Müşteri bu şekilde görecek</span>
                    </div>
                    <pre className="text-gray-200 text-xs whitespace-pre-wrap font-sans leading-relaxed">{onizleme}</pre>
                    {aksiyon !== 'none' && (
                      <div className="mt-3 inline-flex items-center gap-1.5 bg-blue-600 text-white text-xs font-medium px-3 py-2 rounded-lg">
                        <Paperclip className="w-3.5 h-3.5" />
                        {AKSIYONLAR.find(a => a.id === aksiyon)?.buton}
                      </div>
                    )}
                  </div>
                )}

                {sonuc && (
                  <div className={`rounded-xl p-3 mb-4 flex items-start gap-2 text-sm ${
                    sonuc.tip === 'ok'
                      ? 'bg-green-500/15 border border-green-500/40 text-green-300'
                      : 'bg-red-500/15 border border-red-500/40 text-red-300'
                  }`}>
                    {sonuc.tip === 'ok' ? <CheckCircle className="w-4 h-4 mt-0.5" /> : <AlertTriangle className="w-4 h-4 mt-0.5" />}
                    <span>{sonuc.mesaj}</span>
                  </div>
                )}

                <button
                  onClick={gonder}
                  disabled={gonderiliyor || !metin.trim()}
                  className="btn-gold px-6 py-3 flex items-center gap-2 disabled:opacity-50"
                >
                  {gonderiliyor ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  Asistan ile Gönder
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
