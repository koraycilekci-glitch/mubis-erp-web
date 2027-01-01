import { useState, useEffect, useMemo } from 'react'
import { useAuth } from '../context/AuthContext'
import { useClients } from '../hooks/useClients'
import { Link, useNavigate } from 'react-router-dom'
import { 
  Plus, Search, Filter, MapPin, Trash2, X, Eye, ListChecks, FileText,
  Brain, Calendar, Clock, AlertTriangle, CheckCircle, ChevronRight,
  Users, Building2, UserCheck, TrendingUp, Bell, Shield, Mail,
  FileCheck, FolderOpen, Landmark, PenTool, BarChart3, ArrowRight,
  Zap, Star, CircleDot, Timer, CalendarDays, BookOpen, Receipt,
  ShieldCheck, FileSearch, Briefcase, Settings, Activity, Send,
  Megaphone, DollarSign, Menu as MenuIcon, ChevronLeft, LayoutDashboard,
  Calculator, MessageSquareText, Inbox, Wallet
} from 'lucide-react'
import { getMonthName, getFormattedBeyanDeadline, getBeyanDeadline, getFormattedSgkOdemeGunu, getSgkOdemeGunu, formatDateTR } from '../utils/dateUtils'
import { beyanDonemiKapandi, beyanDonemiAcilmadi, devirGidenTarihi, GECICI_VERGI_DONEMLERI } from '../utils/beyanKapanis'
import { edefterAktifYil, edefterPeriyotYil, vergiMukellefTuru } from '../utils/musteriYilBilgileri'
import { muhtasarAylikMi, muhtasarUcAylikMi } from '../utils/muhtasarProfil'
import { yardimciIsYerel } from '../utils/gibOdemeHelper'
import { getNotifications, markNotificationRead, subscribeToNotifications } from '../services/notificationService'
import { hatirlatmalariGetir, hatirlatmaBugun } from '../services/hatirlatmaService'
import { supabase } from '../lib/supabase'
import HavaSaatKarti from '../components/HavaSaatKarti'
import KurAltinBandi from '../components/KurAltinBandi'
import NamazVakitleri from '../components/NamazVakitleri'
import RadioUstBant from '../components/RadioUstBant'
import YouTubeMuzik from '../components/YouTubeMuzik'
import SpotifyUstBant from '../components/SpotifyUstBant'
import AnalyticsOzet from '../components/AnalyticsOzet'
import TevkifatKdv2Uyarisi from '../components/TevkifatKdv2Uyarisi'
import GoogleDriveUyari from '../components/GoogleDriveUyari'
import EHacizOnayUyari from '../components/EHacizOnayUyari'
import { useTema } from '../components/tema/TemaSarmalayici'
import TemaBannerDekoru from '../components/tema/TemaBannerDekoru'
import { posetUcAylikMi } from '../utils/posetProfil'

// ── Beyan tipleri ve son tarih gunleri ──
const BEYAN_TYPES = [
  { id: 'kdv', label: 'KDV', day: 28, color: 'red' },
  { id: 'kdv2', label: 'KDV2', day: 25, color: 'rose' },
  { id: 'muhtasar', label: 'Muhtasar', day: 26, color: 'orange' },
  { id: 'muhtasar_3aylik', label: 'Muhtasar (3 Aylık)', day: 26, color: 'amber' },
  { id: 'poset', label: 'Poşet / GEKAP (3 Aylık)', day: 31, color: 'emerald', months: [3, 6, 9, 0] },
  { id: 'sgk', label: 'SGK', day: 26, color: 'blue' },
  { id: 'gecici_vergi', label: 'Gecici Vergi', day: 17, color: 'purple', months: [1, 4, 7, 10] },
  { id: 'kurumlar_vergi', label: 'Kurumlar Vergisi', day: 30, color: 'indigo', months: [3] },
  { id: 'gelir_vergi', label: 'Gelir Vergisi', day: 31, color: 'teal', months: [2] },
  { id: 'edefter', label: 'e-Defter', day: 30, color: 'cyan' },
  // Damga vergisi beyanı Aylık Beyan Takip'te yok ve hiçbir mükellefin
  // profilinde damga kaydı bulunmuyor. Varsayılan aktif kuralıyla 104 kişi
  // görünüyordu; listeden çıkarıldı.
]

// Aylık Beyan Takip'in checkProfile kuralı: profil/ay kaydı yoksa aktif,
// 'active:false' veya 'period:yok' kapalı. KDV/SGK/Muhtasar bu kuralı kullanır;
// KDV2 ve e-Defter gibi opt-in türler ayrıca açıkça kontrol edilir.
function beyanProfiliAktif(profile, typeId, month) {
  const p = profile?.[typeId]
  if (!p) return true
  const md = p[month]
  if (!md) return true
  return md.active !== false && md.period !== 'yok'
}

// ── Zaman bazli karsilama ──
function getGreeting() {
  const hour = new Date().getHours()
  if (hour < 6) return 'Iyi geceler'
  if (hour < 12) return 'Günaydın'
  if (hour < 18) return 'İyi günler'
  return 'İyi akşamlar'
}

function getTurkishDate() {
  const now = new Date()
  const gunler = ['Pazar', 'Pazartesi', 'Sali', 'Carsamba', 'Persembe', 'Cuma', 'Cumartesi']
  const aylar = ['Ocak', 'Subat', 'Mart', 'Nisan', 'Mayis', 'Haziran', 'Temmuz', 'Agustos', 'Eylul', 'Ekim', 'Kasim', 'Aralik']
  return `${gunler[now.getDay()]}, ${now.getDate()} ${aylar[now.getMonth()]} ${now.getFullYear()}`
}

function getDaysUntil(targetDate) {
  const now = new Date()
  now.setHours(0, 0, 0, 0)
  const target = new Date(targetDate)
  target.setHours(0, 0, 0, 0)
  return Math.ceil((target - now) / (1000 * 60 * 60 * 24))
}

function getUrgencyColor(daysLeft) {
  if (daysLeft < 0) return { bg: 'bg-red-500/20', text: 'text-red-400', border: 'border-red-500/30', badge: 'bg-red-500', label: 'Gecmis!' }
  if (daysLeft === 0) return { bg: 'bg-red-500/20', text: 'text-red-400', border: 'border-red-500/30', badge: 'bg-red-500', label: 'BUGUN!' }
  if (daysLeft <= 3) return { bg: 'bg-red-500/10', text: 'text-red-400', border: 'border-red-500/20', badge: 'bg-red-500', label: `${daysLeft} gun` }
  if (daysLeft <= 7) return { bg: 'bg-orange-500/10', text: 'text-orange-400', border: 'border-orange-500/20', badge: 'bg-orange-500', label: `${daysLeft} gun` }
  if (daysLeft <= 15) return { bg: 'bg-yellow-500/10', text: 'text-yellow-400', border: 'border-yellow-500/20', badge: 'bg-yellow-500', label: `${daysLeft} gun` }
  return { bg: 'bg-blue-500/10', text: 'text-blue-400', border: 'border-blue-500/20', badge: 'bg-blue-500', label: `${daysLeft} gun` }
}

// ── Resmi vergi takvimi: bir ayin son tarihleri ──
// month: 0-based. SGK odemesi ayin son gunu, gecici vergi 17'si (Sub/May/Agu/Kas)
function getAyinSonTarihleri(yil, ay) {
  const ayinSonGunu = new Date(yil, ay + 1, 0).getDate()
  // 2.7.266: SGK prim odemesi ayin son gunudur; hafta sonu/resmi tatile denk
  // gelirse TAKIP EDEN ilk is gunune ILERI ertelenir (Ekim 2026: 31 Cumartesi
  // -> 2 Kasim Pazartesi). Erteleme sonraki aya tasarsa ayin son gununde,
  // yanina tasinan tarih yazilarak gosterilir.
  const sgkOdeme = getSgkOdemeGunu(yil, ay)
  const kalemler = [
    // e-Defter yukleme: gercek kisi (sahis) ayin 10'u, sirket (tuzel kisi) 14'u;
    // hafta sonu/resmi tatilde takip eden ilk is gunune ertelenir.
    { gun: 10, ad: 'e-Defter Yüklemesi (Şahıs)' },
    { gun: 14, ad: 'e-Defter Yüklemesi (Şirket)' },
    { gun: 25, ad: 'KDV2 (tevkifat)' },
    { gun: 26, ad: 'Muhtasar ve Prim Hizmet' },
    { gun: 26, ad: 'Damga Vergisi' },
    { gun: 28, ad: 'KDV' },
    sgkOdeme.getMonth() === ay
      ? { gun: sgkOdeme.getDate(), ad: 'SGK Prim Ödemesi' }
      : { gun: ayinSonGunu, ad: `SGK Prim Ödemesi (${formatDateTR(getFormattedSgkOdemeGunu(yil, ay))})` }
  ]

  // GEKAP / Poşet (3 aylık): beyan ve ödeme, çeyreği izleyen ayın SON günüdür
  // (Ocak/Nisan/Temmuz/Ekim); hafta sonu/tatilde ileri iş gününe ertelenir.
  if ([0, 3, 6, 9].includes(ay)) {
    kalemler.push(sgkOdeme.getMonth() === ay
      ? { gun: sgkOdeme.getDate(), ad: 'Poşet / GEKAP (3 Aylık)' }
      : { gun: ayinSonGunu, ad: `Poşet / GEKAP (3 Aylık) (${formatDateTR(sgkOdeme)})` })
  }

  const geciciDonem = { 1: '4. Dönem', 4: '1. Dönem', 7: '2. Dönem', 10: '3. Dönem' }[ay]
  if (geciciDonem) kalemler.push({ gun: 17, ad: `Geçici Vergi (${geciciDonem})` })
  if (ay === 2) kalemler.push({ gun: 31, ad: 'Gelir Vergisi Beyannamesi' })
  if (ay === 3) kalemler.push({ gun: 30, ad: 'Kurumlar Vergisi Beyannamesi' })

  // Hafta sonu / resmi tatil ertelemesi uygula, gune gore grupla
  const map = new Map()
  kalemler.forEach(k => {
    const iso = getFormattedBeyanDeadline(yil, ay, k.gun)
    const d = new Date(iso + 'T00:00:00')
    // Erteleme sonraki aya tasarsa ayin son is gununde goster
    if (d.getMonth() !== ay) return
    const gun = d.getDate()
    if (!map.has(gun)) map.set(gun, [])
    map.get(gun).push(k.ad)
  })
  return map
}

// ── Mini vergi takvimi ──
function MiniTakvim({ isaretliGunler = [] }) {
  const bugun = new Date()
  const [gosterilen, setGosterilen] = useState(new Date(bugun.getFullYear(), bugun.getMonth(), 1))

  const yil = gosterilen.getFullYear()
  const ay = gosterilen.getMonth()
  const ilkGun = new Date(yil, ay, 1)
  const gunSayisi = new Date(yil, ay + 1, 0).getDate()
  const basSirasi = (ilkGun.getDay() + 6) % 7 // Pazartesi = 0

  const hucreler = []
  for (let i = 0; i < basSirasi; i++) hucreler.push(null)
  for (let g = 1; g <= gunSayisi; g++) hucreler.push(g)

  // Resmi vergi takvimi + musteri beyan son tarihleri birlikte isaretlenir
  const resmiTarihler = useMemo(() => getAyinSonTarihleri(yil, ay), [yil, ay])

  const isaretli = new Set(resmiTarihler.keys())
  isaretliGunler
    .filter(d => d.getFullYear() === yil && d.getMonth() === ay)
    .forEach(d => isaretli.add(d.getDate()))

  const listelenecek = [...resmiTarihler.entries()].sort((a, b) => a[0] - b[0])

  return (
    <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 overflow-hidden">
      <div className="px-5 py-4 border-b border-blue-700/30 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 bg-blue-500/20 rounded-lg flex items-center justify-center">
            <Calendar className="w-4 h-4 text-blue-400" />
          </div>
          <h2 className="text-white font-semibold text-sm">Vergi Takvimi</h2>
        </div>
        <Link to="/admin/tax-calendar" className="text-xs text-yellow-400 hover:text-yellow-300 font-medium">
          Tüm takvim
        </Link>
      </div>

      <div className="p-4">
        <div className="flex items-center justify-between mb-3">
          <button
            onClick={() => setGosterilen(new Date(yil, ay - 1, 1))}
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-blue-800/40"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-white text-sm font-semibold">{getMonthName(ay)} {yil}</span>
          <button
            onClick={() => setGosterilen(new Date(yil, ay + 1, 1))}
            className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-blue-800/40"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1 mb-1">
          {['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'].map(g => (
            <div key={g} className="text-center text-[10px] text-gray-500 font-medium py-1">{g}</div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {hucreler.map((g, i) => {
            if (!g) return <div key={i} />
            const buGun = g === bugun.getDate() && ay === bugun.getMonth() && yil === bugun.getFullYear()
            const sonTarih = isaretli.has(g)
            const aciklama = resmiTarihler.get(g)
            return (
              <div
                key={i}
                title={aciklama ? `${g} ${getMonthName(ay)}: ${aciklama.join(', ')}` : undefined}
                className={`h-8 flex items-center justify-center rounded-lg text-xs font-medium relative ${
                  buGun
                    ? 'bg-blue-500 text-white font-bold'
                    : sonTarih
                      ? 'bg-red-500/15 text-red-300'
                      : 'text-gray-400'
                }`}
              >
                {g}
                {sonTarih && !buGun && (
                  <span className="absolute bottom-1 w-1 h-1 rounded-full bg-red-400" />
                )}
              </div>
            )
          })}
        </div>

        {/* Bu ayin resmi son tarihleri */}
        {listelenecek.length > 0 && (
          <div className="mt-4 pt-3 border-t border-blue-700/30 space-y-1.5">
            {listelenecek.map(([gun, adlar]) => {
              const tarih = new Date(yil, ay, gun)
              const kalan = getDaysUntil(tarih)
              return (
                <div key={gun} className="flex items-start gap-2.5 text-xs">
                  <span className={`flex-shrink-0 w-7 h-6 rounded-md flex items-center justify-center font-bold ${
                    kalan < 0 ? 'bg-gray-700/50 text-gray-500'
                      : kalan <= 3 ? 'bg-red-500/20 text-red-300'
                        : kalan <= 10 ? 'bg-orange-500/20 text-orange-300'
                          : 'bg-blue-500/15 text-blue-300'
                  }`}>{gun}</span>
                  <span className={`flex-1 leading-6 ${kalan < 0 ? 'text-gray-500' : 'text-gray-300'}`}>
                    {adlar.join(' • ')}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

// ── 2.7.522: Son 2 günde gelen e-Tebligatlar — müşteri başına adet listesi.
// Uyarı bandındaki "Kimlere Geldi?" düğmesi bu bölüme kaydırır; satırdaki
// düğme ilgili müşterinin e-Tebligat sayfasını açar. ──
export function SonIkiGunTebligatlar() {
  const { clients } = useClients()
  const navigate = useNavigate()
  const [gruplar, setGruplar] = useState([])
  const [yukleniyor, setYukleniyor] = useState(true)

  useEffect(() => {
    let canli = true
    const yukle = async () => {
      try {
        const ikiGunOnce = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString()
        const { data, error } = await supabase
          .from('etebligatlar')
          .select('client_id, belge_no, teblig_tarihi, gonderme_tarihi, kurum, file_url, created_at')
          .gte('created_at', ikiGunOnce)
          .order('created_at', { ascending: false })
        if (error) throw error
        if (!canli) return
        const harita = new Map()
        for (const s of data || []) {
          const k = String(s.client_id)
          if (!harita.has(k)) harita.set(k, { clientId: s.client_id, adet: 0, tebligatlar: [] })
          const g = harita.get(k)
          g.adet++
          g.tebligatlar.push(s)
        }
        setGruplar([...harita.values()].sort((a, b) => b.adet - a.adet))
      } catch { /* tablo yoksa sessiz gec */ }
      if (canli) setYukleniyor(false)
    }
    yukle()
    const abonelik = subscribeToNotifications(() => yukle())
    return () => { canli = false; try { abonelik?.() } catch { /* yoksay */ } }
  }, [])

  const isim = (cid) => {
    const c = (clients || []).find(x => String(x.id) === String(cid))
    return c ? (c.company_name || c.name || `Müşteri #${cid}`) : `Müşteri #${cid}`
  }

  if (yukleniyor) return null // 2.7.542: yukleme bandi cizmiyoruz — bolum sonradan buyuyup alttaki kartlari kaydiriyor (yanlis tiklanmaya yol aciyor)

  if (!gruplar.length) return null

  const toplam = gruplar.reduce((t, g) => t + g.adet, 0)

  return (
    // 2.7.542: tam genislik bant kaldirildi — e-Tebligat simgesi (rozetli)
    // uzerine gelince asagiya acilan profesyonel panel haline getirildi.
    <div id="son-iki-gun-tebligatlar" className="relative inline-block group scroll-mt-24 mb-6 align-top">
      <button
        type="button"
        onClick={() => navigate('/admin/etebligatlar')}
        className="relative block w-14 h-14 md:w-16 md:h-16 rounded-2xl overflow-hidden shadow-lg shadow-black/40 ring-2 ring-amber-400/50 hover:ring-amber-400 transition-all duration-300 hover:scale-105 cursor-pointer"
        title="Son 2 günde gelen tebligatlar — üstünde bekleyin"
      >
        <img src="/etebligat-simge.png" alt="e-Tebligat" className="w-full h-full object-cover" draggable="false" />
        <span className="absolute -top-1.5 -right-1.5 min-w-[22px] h-[22px] px-1 rounded-full bg-red-500 text-white text-[11px] font-bold flex items-center justify-center ring-2 ring-blue-950 shadow-lg">
          {toplam > 99 ? '99+' : toplam}
        </span>
      </button>
      {/* Uzerine gelince acilan panel */}
      <div className="absolute left-0 top-full z-50 pt-2 opacity-0 translate-y-1 invisible transition-all duration-200 group-hover:opacity-100 group-hover:translate-y-0 group-hover:visible">
        <div className="w-[430px] max-w-[calc(100vw-3rem)] bg-blue-950/95 backdrop-blur-md border border-amber-500/40 rounded-2xl shadow-2xl shadow-black/60 overflow-hidden">
          <div className="flex items-center gap-2.5 px-4 py-3 border-b border-blue-800/50 bg-amber-500/5">
            <img src="/etebligat-simge.png" alt="" className="w-9 h-9 rounded-xl object-cover ring-1 ring-amber-400/40" draggable="false" />
            <div className="flex-1 min-w-0">
              <h2 className="text-white font-semibold text-sm leading-tight">Son 2 Günde Gelen Tebligatlar</h2>
              <p className="text-amber-300/80 text-xs">{gruplar.length} müşteri · {toplam} tebligat</p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/admin/etebligatlar')}
              className="shrink-0 px-3 py-1.5 rounded-lg bg-amber-500/90 hover:bg-amber-400 text-blue-950 text-xs font-bold transition"
            >
              Tümü
            </button>
          </div>
          <div className="divide-y divide-blue-800/40 max-h-72 overflow-y-auto">
            {gruplar.map((g, gi) => (
              <div key={String(g.clientId)}>
                <div className="px-4 py-2.5 flex flex-wrap items-center gap-2.5">
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-xs font-bold shrink-0">{g.adet} yeni</span>
                  <span className="text-white text-sm font-medium flex-1 min-w-[140px] truncate" title={isim(g.clientId)}>{isim(g.clientId)}</span>
                  <button
                    type="button"
                    onClick={() => navigate(`/admin/etebligatlar?musteri=${g.clientId}&yeni=1`)}
                    className="shrink-0 px-2.5 py-1 rounded-md bg-amber-500/90 hover:bg-amber-400 text-blue-950 text-[11px] font-bold transition"
                  >
                    e-Tebligat'a Git
                  </button>
                  <button
                    type="button"
                    onClick={() => setGruplar(list => list.map((x, i) => i === gi ? { ...x, acik: !x.acik } : x))}
                    className="shrink-0 px-2 py-1 rounded-md bg-blue-900/40 border border-blue-700/40 text-gray-300 text-[11px] hover:bg-blue-900/60 transition"
                  >
                    {g.acik ? 'Gizle' : 'Detay'}
                  </button>
                </div>
                {g.acik && (
                  <div className="px-4 pb-2.5">
                    {g.tebligatlar.slice(0, 12).map((s, si) => (
                      <div key={(s.belge_no || '') + si} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1 text-xs pl-2">
                        <span className="text-gray-400 min-w-[86px]">{s.teblig_tarihi || s.gonderme_tarihi || '—'}</span>
                        <span className="text-gray-200 flex-1 min-w-[140px] truncate">{s.kurum || '—'}</span>
                        {s.file_url
                          ? <span className="text-green-400">PDF hazır</span>
                          : <span className="text-gray-500">PDF indirilmedi</span>}
                      </div>
                    ))}
                    {g.tebligatlar.length > 12 && (
                      <div className="text-gray-500 text-xs pl-2 pt-1">+ {g.tebligatlar.length - 12} tebligat daha</div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

// ── e-Tebligat uyarisi: okunmamis "etebligat" bildirimlerini sari bantla goster ──
function EtebligatUyari() {
  const [uyarilar, setUyarilar] = useState([])
  const navigate = useNavigate()

  useEffect(() => {
    let canli = true
    const yukle = async () => {
      try {
        const liste = await getNotifications({ limit: 30, audience: 'admin' })
        if (canli) setUyarilar(liste.filter(n => n.type === 'etebligat' && !n.read))
      } catch { /* bildirim tablosu yoksa sessiz gec */ }
    }
    yukle()
    const abonelik = subscribeToNotifications(() => yukle())
    return () => { canli = false; try { abonelik?.() } catch { /* yoksay */ } }
  }, [])

  if (!uyarilar.length) return null

  const kapat = async (id) => {
    setUyarilar(u => u.filter(x => x.id !== id))
    try { await markNotificationRead(id) } catch { /* yoksay */ }
  }

  return (
    <div className="mb-6 space-y-2">
      {uyarilar.map(u => (
        <div key={u.id} className="flex items-center gap-3 bg-amber-500/10 border border-amber-500/40 rounded-xl px-4 py-3">
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
          <div className="flex-1 min-w-0">
            <span className="text-amber-300 font-semibold text-sm">{u.message}</span>
          </div>
          <button
            type="button"
            onClick={() => navigate(u.client_id ? `/admin/etebligatlar?musteri=${u.client_id}&yeni=1` : '/admin/etebligatlar')}
            title={u.client_id ? 'Tebligatın geldiği müşteri seçili olarak e-Tebligat sayfası açılır' : 'e-Tebligat sayfasını aç'}
            className="shrink-0 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-blue-950 text-xs font-bold transition"
          >
            Kimlere Geldi?
          </button>
          <button
            type="button"
            onClick={() => kapat(u.id)}
            aria-label="Uyarıyı kapat"
            title="Uyarıyı kapat"
            className="shrink-0 p-1.5 rounded-lg text-amber-300/70 hover:text-white hover:bg-amber-500/20 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  )
}

// ── Ana Dashboard Bileşeni ──
export default function AdminDashboard() {
  const { user, logout } = useAuth()
  const { clients, loading: clientsLoading, error: clientsError, refresh: refreshClients } = useClients()
  const navigate = useNavigate()
  // Özel Günler Tema Sistemi: admin/personel ana ekranı (Ayarlar > Özel Günler Teması)
  const tema = useTema()
  // 2.7.542: ana ekran asistani cinsiyeti (Ayarlar > Ana Ekran Asistani'ndan)
  const [adminCinsiyet, setAdminCinsiyet] = useState(() => localStorage.getItem('admin_cinsiyet_v1') || 'erkek')
  const [namazGoster, setNamazGoster] = useState(() => localStorage.getItem('admin_namaz_v1') === '1')
  const [radyoGoster, setRadyoGoster] = useState(() => localStorage.getItem('admin_radio_v1') === '1')
  const [kurlarGoster, setKurlarGoster] = useState(() => localStorage.getItem('admin_kurlar_v1') !== '0')
  const [ytMuzikGoster, setYtMuzikGoster] = useState(() => localStorage.getItem('admin_ytmusic_v1') === '1')
  const [spotifyGoster, setSpotifyGoster] = useState(() => localStorage.getItem('admin_spotify_v1') === '1')
  // Hatirlatmalar (app_settings.hatirlatmalar_v1): ozet kartindaki sayi + bugun
  // icin kayitli olanlarin uyari bandi (Hatirlatmalar sayfasi buradan yonetilir)
  const [hatirlatmalar, setHatirlatmalar] = useState([])
  const [hatirlatmaUyariKapatildi, setHatirlatmaUyariKapatildi] = useState(false)
  useEffect(() => {
    let canli = true
    hatirlatmalariGetir().then(l => { if (canli) setHatirlatmalar(l) })
    return () => { canli = false }
  }, [])
  const bugunkuHatirlatmalar = useMemo(() => {
    const b = hatirlatmaBugun()
    return hatirlatmalar.filter(h => h.tarih === b)
  }, [hatirlatmalar])
  // Tek bir interval ile tum ayar okumalarini birlestir (5 yerine 1 timer)
  useEffect(() => {
    const yenile = () => {
      setAdminCinsiyet(localStorage.getItem('admin_cinsiyet_v1') || 'erkek')
      setNamazGoster(localStorage.getItem('admin_namaz_v1') === '1')
      setRadyoGoster(localStorage.getItem('admin_radio_v1') === '1')
      setKurlarGoster(localStorage.getItem('admin_kurlar_v1') !== '0')
      setYtMuzikGoster(localStorage.getItem('admin_ytmusic_v1') === '1')
      setSpotifyGoster(localStorage.getItem('admin_spotify_v1') === '1')
    }
    window.addEventListener('storage', yenile)
    const iv = setInterval(yenile, 5000)
    return () => { window.removeEventListener('storage', yenile); clearInterval(iv) }
  }, [])
  // 2.7.543: saat + tarih + hava durumu ortak HavaSaatKarti komponentinde
  const [showAllDeadlines, setShowAllDeadlines] = useState(false)
  const [showAllTasks, setShowAllTasks] = useState(false)
  // 2.8.474: Bekleyen / Tamamlanan Beyan kartlarına tıklayınca açılan
  // beyan bazında liste penceresi ('bekleyen' | 'tamamlanan' | null)
  const [beyanModal, setBeyanModal] = useState(null)
  const [beyanModalArama, setBeyanModalArama] = useState('')
  // Mali Mühür / e-İmza uyarı listesi normalde kapalı; karta veya başlığa tıklayınca açılır
  const [maliMuhurAcik, setMaliMuhurAcik] = useState(false)

  // ── Beyan istatistikleri hesapla ──
  // Aylık beyanlar bir sonraki ayda verilir. Aylık Beyan Takip ekranı hangi
  // dönemi (beyan ayını) gösteriyorsa ana ekran da aynı dönemi saymalı.
  // Aralık 2026'da Kasım 2026 beyanları takip edilir; Aralık dönemi beyanları
  // Ocak 2027'de gündeme gelir. Bu yüzden durum anahtarlarında beyan ayı,
  // son tarihlerde ise verilme ayı (içinde bulunulan ay) kullanılır.
  const dashboardData = useMemo(() => {
    const now = new Date()
    const currentMonth = now.getMonth()      // verilme ayı (son tarihler)
    const currentYear = now.getFullYear()
    const beyanAyi = currentMonth === 0 ? 11 : currentMonth - 1
    const beyanYili = currentMonth === 0 ? currentYear - 1 : currentYear

    let bekleyenBeyanlar = 0
    let tamamlananBeyanlar = 0
    let gecmisBeyanlar = 0
    let toplamBeyanlar = 0
    const deadlines = []
    const tamamlananList = []
    // Tur bazili sayacllar (KDV / Muhtasar / SGK / e-Defter ...): tamamlanan, bekleyen, suresi gecmis
    const tamamlananTurMap = {}, bekleyenTurMap = {}, gecmisTurMap = {}
    const turSay = (m, t) => { const k = (m[t.id] = m[t.id] || { typeId: t.id, type: t.label, count: 0 }); k.count++ }
    const todaysTasks = []

    // e-Imza / Mali Muhur uyarilari
    let maliMuhurUyari = 0
    const maliMuhurList = []

    clients.forEach(client => {
      // e-Imza bitis tarih kontrol
      if (client.eimzaEnd) {
        const endDate = new Date(client.eimzaEnd)
        const daysLeft = getDaysUntil(endDate)
        if (daysLeft <= 60 && daysLeft > 0) {
          maliMuhurUyari++
          maliMuhurList.push({
            client: client.name || client.company,
            clientId: client.id,
            daysLeft,
            endDate: client.eimzaEnd,
            type: 'e-Imza'
          })
        }
      }

      // Beyan profili kontrol
      const profile = client.beyanProfile || {}
      const durumlari = client.beyanDurumlari || {}

      // 2.8.482: Muhtasar dönem türü Aylık Beyan Takip ile aynı kuraldan okunur.
      // 3 aylık mükelleflere aylık muhtasar satırı üretilmez; aksi halde
      // "28.12.2026 · Yapılmadı" diye aylık beyan gibi görünürler.
      const muhtasarProfili = profile.muhtasar || {}
      const aylikProfVar = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].some(m => muhtasarAylikMi(muhtasarProfili, m))
      const ucAylikProfVar = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].some(m => muhtasarUcAylikMi(muhtasarProfili, m))
      const karmaMuhtasar = aylikProfVar && ucAylikProfVar
      const aylikMuhtasarVar = muhtasarAylikMi(muhtasarProfili, beyanAyi) ||
        (karmaMuhtasar && typeof durumlari[`${beyanYili}_${beyanAyi}_muhtasar`] === 'string')
      const ucAylikMuhtasarVar = [2, 5, 8, 11].includes(beyanAyi) && muhtasarUcAylikMi(muhtasarProfili, beyanAyi)

      BEYAN_TYPES.forEach(beyanType => {
        // Özel aylar (geçici vergi, kurumlar, gelir) VERİLME ayına göre filtrelenir.
        // Kasım dönemi Aralık'ta verilir; Aralık'ta geçici vergi beyanı yoktur.
        if (beyanType.months && !beyanType.months.includes(currentMonth)) return
        if (beyanType.id === 'muhtasar' && !aylikMuhtasarVar) return
        if (beyanType.id === 'muhtasar_3aylik' && !ucAylikMuhtasarVar) return

        let durumAy = beyanAyi
        let durumYil = beyanYili
        let donemAylar = [beyanAyi]
        let isActive = beyanProfiliAktif(profile, beyanType.id, beyanAyi)

        if (beyanType.id === 'muhtasar_3aylik') {
          // 3 aylık muhtasarın anahtarı çeyreğin İLK ayıdır (örn. Eylül=8 -> 2026_9_muhtasar_3aylik)
          durumAy = beyanAyi - 2
          donemAylar = [durumAy, durumAy + 1, durumAy + 2]
        } else if (beyanType.id === 'poset') {
          // GEKAP/Poşet (3 aylık): profilde çeyrek SON ayı (2/5/8/11) işaretli,
          // beyan/ödeme çeyreği izleyen ayın SON günü (30 Nisan/31 Temmuz/31 Ekim/31 Ocak).
          const qEnd = (currentMonth + 11) % 12
          durumAy = qEnd
          durumYil = currentMonth === 0 ? currentYear - 1 : currentYear
          donemAylar = [qEnd - 2, qEnd - 1, qEnd]
          isActive = posetUcAylikMi(profile?.poset, qEnd)
        } else if (beyanType.id === 'kdv2') {
          // KDV2 opt-in: profilde o ay açık olmalı (Aylık Beyan Takip kuralı).
          const md = profile.kdv2?.[beyanAyi]
          isActive = !!(md && md.active !== false && md.period !== 'yok')
        } else if (beyanType.id === 'gecici_vergi') {
          // Geçici vergi çeyrek SONU ayındaki profil kaydıyla aktiftir;
          // beyan/durum anahtarı dönemin İLK ayıdır (örn. 2026_6 = 3. dönem).
          const gd = GECICI_VERGI_DONEMLERI[currentMonth]
          if (!gd) return
          durumAy = gd.months[0]
          durumYil = beyanYili + gd.yilFarki
          isActive = beyanProfiliAktif(profile, 'gecici_vergi', gd.months[gd.months.length - 1])
        } else if (beyanType.id === 'edefter') {
          // Aylık e-Defter: ilgili ayı takip eden 4. ay; 3 aylık e-Defter
          // çeyrek sonu ayında verilir. Yıl bazlı mükelleflik esas alınır.
          const edBelongM = (beyanAyi + 9) % 12
          const edBelongY = beyanAyi <= 2 ? beyanYili - 1 : beyanYili
          const ucAylik = edefterPeriyotYil(client, edBelongY) === '3aylik' ||
            (!client.edefterPeriod && String(profile.edefter?.[0]?.period || '').toLowerCase() === '3aylik')
          if (ucAylik) {
            const q = { 5: [0, 1, 2], 8: [3, 4, 5], 11: [6, 7, 8], 3: [9, 10, 11], 4: [9, 10, 11] }[currentMonth]
            durumAy = q ? q[2] : edBelongM
            durumYil = currentMonth === 3 || currentMonth === 4 ? edBelongY - 1 : edBelongY
          } else {
            durumAy = edBelongM
            durumYil = edBelongY
          }
          isActive = edefterAktifYil(client, durumYil) && beyanProfiliAktif(profile, 'edefter', durumAy)
        }

        if (!isActive) return

        // Kapalı / açılmamış dönemler Aylık Beyan Takip'te toplama girmez.
        if (beyanDonemiAcilmadi(client, durumYil, donemAylar)) return
        if (beyanDonemiKapandi(client, beyanType.id, durumYil, donemAylar)) return

        toplamBeyanlar++

        // Durum kontrol
        const statusKey = `${durumYil}_${durumAy}_${beyanType.id}`
        const status = durumlari[statusKey] || 'yapilmadi'

        // Son tarih hesapla — hafta sonu / resmi tatile denk gelirse takip eden
        // ilk iş gününe ertelenir (örn. 26 Eylül 2026 Cumartesi → 28 Pazartesi).
        // SGK: BEYAN son günü muhtasarla birlikte 26 (ertelenmiş),
        // ÖDENEcek prim son günü ayin son gunudur; hafta sonu/tatile denk
        // gelirse TAKIP EDEN ilk is gunune ertelenir — ayrı gösterilir.
        // e-Defter: takip eden ayın 10'u (gerçek kişi / şahıs) veya 14'ü (şirket).
        // Mükellef türü, dönem yılına göre belirlenir (Aylık Beyan Takip ile aynı).
        const deadlineDate = beyanType.id === 'edefter'
          ? getBeyanDeadline(currentYear, currentMonth, vergiMukellefTuru(client, durumYil) === 'gelir' ? 10 : 14)
          : beyanType.id === 'poset'
            ? getBeyanDeadline(currentYear, currentMonth, new Date(currentYear, currentMonth + 1, 0).getDate())
            : getBeyanDeadline(currentYear, currentMonth, beyanType.day)
        const daysLeft = getDaysUntil(deadlineDate)
        // SGK odeme tarihi (son gunden ILERI ertelenmis is gunu) — kartta "Odeme:" olarak yazilir
        const odemeTarihi = beyanType.id === 'sgk'
          ? getFormattedSgkOdemeGunu(currentYear, currentMonth)
          : null

        // Aylık Beyan Takip'teki "kalan" tanımı: yapıldı / onaylandı /
        // tahakkuk gönderildi / yüklendi dışındaki tüm durumlar bekliyor.
        // 2.8.481: "Dilekçe" de Onaylandı gibi tamamlanmış sayılır.
        const beyanBitti = ['yapildi', 'onaylandi', 'dilekce', 'tahakkuk_gonderildi', 'yuklendi'].includes(status)
        if (!beyanBitti) {
          bekleyenBeyanlar++
          turSay(bekleyenTurMap, beyanType)
          if (daysLeft < 0) {
            gecmisBeyanlar++
            turSay(gecmisTurMap, beyanType)
          }
        } else {
          tamamlananBeyanlar++
          turSay(tamamlananTurMap, beyanType)
          tamamlananList.push({
            client: client.name || client.company,
            clientId: client.id,
            type: beyanType.label,
            typeId: beyanType.id,
            deadline: deadlineDate,
            daysLeft,
            color: beyanType.color,
            odemeTarihi,
            status
          })
        }

        // Son tarih listesine ekle (sadece bekleyenler)
        if (!beyanBitti) {
          deadlines.push({
            client: client.name || client.company,
            clientId: client.id,
            type: beyanType.label,
            typeId: beyanType.id,
            deadline: deadlineDate,
            daysLeft,
            color: beyanType.color,
            odemeTarihi,
            status
          })
        }

        // Bugunku isler (7 gun icindekiler)
        if (!beyanBitti && daysLeft >= 0 && daysLeft <= 7) {
          todaysTasks.push({
            client: client.name || client.company,
            clientId: client.id,
            type: beyanType.label,
            typeId: beyanType.id,
            deadline: deadlineDate,
            daysLeft,
            urgency: daysLeft <= 3 ? 'critical' : 'warning'
          })
        }
      })

      // Standalone localStorage beyan kontrol (System A fallback)
      BEYAN_TYPES.forEach(beyanType => {
        const key = `beyan_${client.id}_${beyanType.id}_${beyanAyi}_${beyanYili}`
        const val = localStorage.getItem(key)
        if (val === 'overdue') {
          gecmisBeyanlar = Math.max(gecmisBeyanlar, 1)
        }
      })
    })

    // Son tarihleri beyan turune gore grupla
    const groupedDeadlines = {}
    deadlines.forEach(d => {
      if (!groupedDeadlines[d.typeId]) {
        groupedDeadlines[d.typeId] = {
          type: d.type,
          typeId: d.typeId,
          color: d.color,
          count: 0,
          deadline: d.deadline,
          daysLeft: d.daysLeft,
          odemeTarihi: d.odemeTarihi || null,
          clients: []
        }
      }
      groupedDeadlines[d.typeId].count++
      groupedDeadlines[d.typeId].clients.push(d.client)
      if (d.odemeTarihi) groupedDeadlines[d.typeId].odemeTarihi = d.odemeTarihi
      // En yakin son tarihi al
      if (d.daysLeft < groupedDeadlines[d.typeId].daysLeft) {
        groupedDeadlines[d.typeId].daysLeft = d.daysLeft
        groupedDeadlines[d.typeId].deadline = d.deadline
      }
    })
    const groupedDeadlineList = Object.values(groupedDeadlines).sort((a, b) => a.daysLeft - b.daysLeft)

    // Tur bazli ozet listeleri ("KDV 12, Muhtasar 8, SGK 10" gibi rozetler icin)
    const turOzetiSirala = (m) => {
      const sira = (id) => { const i = BEYAN_TYPES.findIndex(b => b.id === id); return i < 0 ? 99 : i }
      return Object.values(m).sort((a, b) => sira(a.typeId) - sira(b.typeId) || b.count - a.count)
    }
    const tamamlananTurOzeti = turOzetiSirala(tamamlananTurMap)
    const bekleyenTurOzeti = turOzetiSirala(bekleyenTurMap)
    const gecmisTurOzeti = turOzetiSirala(gecmisTurMap)

    todaysTasks.sort((a, b) => a.daysLeft - b.daysLeft)
    maliMuhurList.sort((a, b) => a.daysLeft - b.daysLeft)

    return {
      bekleyenBeyanlar,
      tamamlananBeyanlar,
      gecmisBeyanlar,
      toplamBeyanlar,
      deadlines,
      tamamlananList,
      tamamlananTurOzeti,
      bekleyenTurOzeti,
      gecmisTurOzeti,
      groupedDeadlines: groupedDeadlineList,
      todaysTasks,
      maliMuhurUyari,
      maliMuhurList,
      clientStats: (() => {
        // Kartlar yalnizca AKIF musterileri sayar: aktif = kapali/devir giden degil.
        // Apartman/Dernek: type alani (ice aktarim isareti) VEYA unvanda APARTMAN/SITE/DERNEK
        // koku ("APARTMANI", "DERNEGİ" gibi ekli yazimlar dahil — kelime siniri kullanilmaz).
        const aktifMi = (c) => !(c.status === 'inactive' || (c.closeDate && String(c.closeDate).trim()) || devirGidenTarihi(c))
        const serbestMi = (c) => c.serbestMeslek === true || /serbest/i.test(String(c.taxType || ''))
        const dernekApartmanMi = (c) => {
          if (c.type === 'dernek' || c.type === 'apartman_yonetimi') return true
          const ad = `${c.company || ''} ${c.name || ''} ${c.shortName || ''}`.toLocaleUpperCase('tr')
          return /APARTMAN|SİTE|SITE|DERNE/.test(ad)
        }
        return {
          total: clients.length,
          active: clients.filter(aktifMi).length,
          kurumlar: clients.filter(c => aktifMi(c) && c.taxType === 'Kurumlar Vergisi').length,
          gelir: clients.filter(c => aktifMi(c) && c.taxType === 'Gelir Vergisi').length,
          serbest: clients.filter(c => aktifMi(c) && serbestMi(c)).length,
          apartmanDernek: clients.filter(c => aktifMi(c) && dernekApartmanMi(c)).length,
        }
      })()
    }
  }, [clients])

  const totalTasks = dashboardData.bekleyenBeyanlar + dashboardData.maliMuhurUyari
  const veriBekleniyor = !clients.length && (clientsLoading || !!clientsError)
  const ozetDeger = (deger) => veriBekleniyor ? '—' : deger

  // 2.8.474: Bekleyen / Tamamlanan Beyan penceresi verisi — beyan türüne göre
  // gruplanmış, isim veya tür ile aranabilen liste (ör. "KDV (18)").
  const beyanDurumEtiket = {
    yapildi: 'Yapıldı', onaylandi: 'Onaylandı', tahakkuk_gonderildi: 'Gönderildi', yuklendi: 'Yüklendi',
    yapilmadi: 'Yapılmadı', hazir: 'Hazır', dilekce: 'Dilekçe', eksik: 'Eksik', belirlenmedi: 'Belirlenmedi'
  }
  const beyanModalVerisi = useMemo(() => {
    if (!beyanModal) return null
    const kaynak = beyanModal === 'bekleyen' ? dashboardData.deadlines : dashboardData.tamamlananList
    const q = beyanModalArama.trim().toLocaleLowerCase('tr')
    const filtreli = q
      ? kaynak.filter(k =>
        String(k.client || '').toLocaleLowerCase('tr').includes(q) ||
        String(k.type || '').toLocaleLowerCase('tr').includes(q))
      : kaynak
    const gruplar = new Map()
    for (const k of filtreli) {
      if (!gruplar.has(k.typeId)) gruplar.set(k.typeId, { typeId: k.typeId, type: k.type, color: k.color, items: [] })
      gruplar.get(k.typeId).items.push(k)
    }
    const sira = (id) => { const i = BEYAN_TYPES.findIndex(b => b.id === id); return i < 0 ? 99 : i }
    const liste = [...gruplar.values()].sort((a, b) => sira(a.typeId) - sira(b.typeId))
    for (const g of liste) g.items.sort((a, b) => String(a.client || '').localeCompare(String(b.client || ''), 'tr'))
    return { gruplar: liste, toplam: filtreli.length, toplamKayit: kaynak.length }
  }, [beyanModal, beyanModalArama, dashboardData])

  // Yardimci program admin bayragi (yesil ADMIN AKTIF / kirmizi KAPALI):
  // Bu ayar YEREL registry'de tutulur (HKCU AppCompatFlags). Sunucu modu
  // acik olsa bile VPS'e degil, daima yerel yardimciya sorulmalidir.
  const [yardimciAdmin, setYardimciAdmin] = useState(null)
  useEffect(() => {
    let canli = true
    const oku = async () => {
      try {
        const s = await yardimciIsYerel('admin-durum', {}, 8000)
        if (canli) setYardimciAdmin(s?.ok ? !!s.ata : null)
      } catch { if (canli) setYardimciAdmin(null) }
    }
    oku()
    window.addEventListener('mubis-admin-ata-degisti', oku)
    const iv = setInterval(oku, 30000)
    return () => { canli = false; window.removeEventListener('mubis-admin-ata-degisti', oku); clearInterval(iv) }
  }, [])

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-yellow-400"></div>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen">
      {/* â•â•â•â•â•â•â•â•â•â•â• ICERIK (sol menu global AdminSidebar'da) â•â•â•â•â•â•â•â•â•â•â• */}
      <div className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6 pt-16 lg:pt-6">

      {/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */}
      {/* KARSILAMA SERIDI + ASISTAN (2.7.542) */}
      {/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */}
      <div
        className={`relative bg-gradient-to-r from-blue-950 via-blue-900 to-indigo-950 rounded-2xl border border-blue-700/30 px-6 md:px-8 pt-6 pb-8 mb-6 ${tema.aktif ? 'tema-cerceve' : ''}`}
        style={tema.aktif ? { background: tema.ton.banner, borderColor: tema.ton.cerceve } : undefined}
      >
        {/* Filigran + dekorlar kendi kivrilma katmaninda — ustbandin kendisi acik
            (overflow-hidden) degil, cunku namaz/imsakiye acilir paneli banda tasmaali */}
        <div className="absolute inset-0 overflow-hidden rounded-2xl pointer-events-none">
          <img
            src="/ustbar-ataturk.png"
            alt=""
            aria-hidden="true"
            draggable="false"
            className="hidden md:block absolute top-1/2 left-[27%] -translate-y-1/2 w-[30%] max-w-[440px] h-[150%] object-cover select-none opacity-30"
            style={{
              mixBlendMode: 'luminosity',
              WebkitMaskImage: 'radial-gradient(ellipse 75% 65% at 50% 50%, black 40%, transparent 98%)',
              maskImage: 'radial-gradient(ellipse 75% 65% at 50% 50%, black 40%, transparent 98%)'
            }}
          />
          <div className="absolute top-0 right-0 w-64 h-64 bg-yellow-400/5 rounded-full -translate-y-1/2 translate-x-1/2" />
          <div className="absolute bottom-0 left-0 w-48 h-48 bg-blue-400/5 rounded-full translate-y-1/2 -translate-x-1/2" />
          {tema.aktif && (
            <TemaBannerDekoru tonAdi={tema.tonAdi} ton={tema.ton} efektler={tema.efektler} yil={tema.yil} />
          )}
        </div>
        <div className="relative z-10 flex flex-col md:flex-row md:items-center gap-4">
          {/* Sol: karsilama */}
          <div className="flex-1 min-w-0">
            {tema.aktif ? (
              <div className="inline-flex items-center gap-2 text-[11px] md:text-xs font-bold uppercase tracking-[0.2em] mb-1.5" style={{ color: tema.ton.parlak }}>
                <span aria-hidden="true" className="text-base leading-none">{tema.k.ikon}</span>
                <span>{tema.k.kisa}</span>
                {tema.yil != null && <span className="opacity-80">• {tema.yil}</span>}
              </div>
            ) : (
              <div className="text-gray-300 text-lg md:text-xl">{getGreeting()},</div>
            )}
            <h1 className="text-2xl md:text-3xl font-bold text-white flex items-center gap-3 flex-wrap">
              {tema.aktif ? (
                <>
                  <span>{tema.k.selamlama}</span>
                  <span
                    className={`tema-altin-yazi italic ${tema.tonAdi === 'altin' ? '' : 'tema-altin-notr'}`}
                    style={tema.tonAdi === 'altin' ? undefined : { backgroundImage: `linear-gradient(100deg, ${tema.ton.vurgu}, ${tema.ton.parlak}, #ffffff, ${tema.ton.parlak}, ${tema.ton.vurgu})` }}
                  >
                    {user?.name || user?.username || 'Admin'}!
                  </span>
                </>
              ) : (
                <>
                  <span>{user?.name || user?.username || 'Admin'}</span>
                  <span aria-hidden="true">👋</span>
                </>
              )}
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
                yardimciAdmin === null ? 'bg-gray-500/20 text-gray-400' : yardimciAdmin ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'
              }`} title={yardimciAdmin === null ? 'MUBiS yardımcı programı bu bilgisayarda çalışmıyor' : yardimciAdmin ? 'Yardımcı program Yönetici olarak çalıştırılacak' : 'Yardımcı program yönetici olarak atanmadı — Ayarlar > Ana Ekran Asistanı'}>
                <span className={`w-2 h-2 rounded-full ${yardimciAdmin ? 'bg-green-400' : 'bg-red-400'}`}></span>
                {yardimciAdmin === null ? 'YARDIMCI KAPALI' : yardimciAdmin ? 'ADMIN AKTİF' : 'ADMIN KAPALI'}
              </span>
            </h1>
            {tema.aktif ? (
              <>
                <p className="text-blue-100/90 text-sm md:text-base leading-relaxed mt-2">
                  {tema.id === 'yilbasi'
                    ? 'Yeni yılda da doğru veri, sağlam gelecek için birlikte çalışmaya devam ediyoruz.'
                    : tema.k.mesaj}
                </p>
                <p className="text-sm md:text-[15px] font-semibold mt-1.5" style={{ color: tema.ton.parlak }}>
                  {tema.k.altYazi}
                </p>
              </>
            ) : totalTasks > 0 ? (
              <p className="text-gray-300 text-sm md:text-base leading-relaxed mt-1.5">
                Bugün yapmanız gereken <span className="text-yellow-400 font-semibold">{totalTasks} iş</span> var. Öncelik sırasına göre birlikte tamamlayalım.
              </p>
            ) : (
              <p className="text-gray-300 text-sm md:text-base mt-1.5">
                {clientsLoading && !clients.length
                  ? 'Müşteri verileri yükleniyor…'
                  : clientsError && !clients.length
                    ? 'Müşteri verileri şu anda doğrulanamıyor.'
                    : clients.length > 0
                      ? 'Tüm işler güncel görünüyor. Harika bir gün olacak!'
                      : 'Henüz müşteri eklenmemiş. Yeni müşteri ekleyerek başlayabilirsiniz.'}
              </p>
            )}
          </div>
          {/* Orta: tarih + saat + hava, altinda yan yana radyo + namaz vakitleri (Ayarlar'dan açılır) */}
          <div className="flex flex-col items-center gap-3 shrink-0">
            <HavaSaatKarti />
            {kurlarGoster && <KurAltinBandi />}
            <div className="flex flex-wrap items-center justify-center gap-3">
              {radyoGoster && <RadioUstBant />}
              {ytMuzikGoster && <YouTubeMuzik />}
              {spotifyGoster && <SpotifyUstBant />}
              {namazGoster && <NamazVakitleri />}
            </div>
          </div>
          {/* Sağ: asistan modeli + konuşma balonu */}
          <div className="hidden lg:flex items-end gap-2 shrink-0">
            <div className="relative mb-8">
              <div className="bg-white/95 text-blue-950 rounded-xl rounded-br-sm px-3 py-2 text-xs font-semibold shadow-lg whitespace-nowrap">
                                "Doğru veri, sağlam gelecek."
                <span className="absolute -bottom-1 right-5 h-2.5 w-2.5 rotate-45 bg-white/95" />
              </div>
            </div>
            <img
              src={adminCinsiyet === 'kadin' ? '/mascot-admin-kadin.png' : adminCinsiyet === 'erkek2' ? '/mascot-admin-erkek2-v4.png' : adminCinsiyet === 'kadin2' ? '/mascot-admin-kadin2-v2.png' : adminCinsiyet === 'kadin3' ? '/mascot-admin-kadin3-v2.png' : adminCinsiyet === 'kadin4' ? '/mascot-admin-kadin4.png' : '/mascot-admin-erkek.png'}
              alt={adminCinsiyet === 'kadin' || adminCinsiyet === 'kadin2' || adminCinsiyet === 'kadin3' || adminCinsiyet === 'kadin4' ? 'Kadın asistan' : 'Erkek asistan'}
              className="h-36 w-auto object-contain drop-shadow-[0_10px_20px_rgba(0,0,0,0.5)]"
            />
          </div>
        </div>
      </div>

      {/* GOOGLE DRIVE BAGLANTI UYARISI */}
      <GoogleDriveUyari />

      {clientsError && (
        <div role="alert" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          <span>{clientsError}</span>
          <button type="button" onClick={() => refreshClients()} disabled={clientsLoading} className="rounded-lg bg-red-500/20 px-3 py-1.5 font-semibold text-red-100 hover:bg-red-500/30 disabled:opacity-50">
            {clientsLoading ? 'Yeniden deneniyor…' : 'Yeniden dene'}
          </button>
        </div>
      )}

      {/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */}
      {/* TEVKÄ°FATLI ALIÅ â†’ KDV2 BEYAN UYARISI */}
      {/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */}
      <TevkifatKdv2Uyarisi />

      {/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */}
      {/* E-TEBLIGAT UYARISI */}
      {/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */}
      <EtebligatUyari />
      {/* e-HACIZ: onay bekleyen bildirim uyarisi -> Ayarlar > Otomatik Sorgular > e-Haciz */}
      <EHacizOnayUyari />
      {/* HATIRLATMALAR: bugun tarihine kaydedilmis hatirlatmalarin uyari bandi */}
      {bugunkuHatirlatmalar.length > 0 && !hatirlatmaUyariKapatildi && (
        <div className="mb-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <Bell className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-amber-300 text-sm font-semibold">Bugün için {bugunkuHatirlatmalar.length} hatırlatmanız var</p>
                <ul className="mt-1 space-y-0.5">
                  {bugunkuHatirlatmalar.map(h => (
                    <li key={h.id} className="text-amber-100/90 text-xs">
                      <span className="font-medium">{h.musteriAd || h.musteriId ? `${h.musteriAd || 'Müşteri'} — ` : ''}{h.baslik}</span>
                      {h.not && <span className="text-amber-100/60"> · {h.not}</span>}
                    </li>
                  ))}
                </ul>
                <Link to="/admin/hatirlatmalar" className="inline-block mt-1.5 text-[11px] text-amber-300 hover:text-amber-200 underline">Hatırlatmalara git →</Link>
              </div>
            </div>
            <button type="button" onClick={() => setHatirlatmaUyariKapatildi(true)} title="Kapat" className="text-amber-300/70 hover:text-amber-100 shrink-0">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
      {/* 2.7.542: e-Tebligat bildirim simgesi kaldirildi — MUBiS asistan balonu
          uyarir, panel acar ve e-Tebligat sayfasina goturur (MubisAssistant.jsx) */}

      {/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */}
      {/* OZET KARTLARI (2.7.542: beyaz kart tasarimi) */}
      {/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 md:gap-4 mb-6">
        {/* Bekleyen Beyanlar — tıklayınca beyan bazında liste açılır (sayfa değişmez) */}
        <button
          type="button"
          onClick={() => { setBeyanModalArama(''); setBeyanModal('bekleyen') }}
          className={`group text-left bg-blue-800/20 rounded-xl p-4 border border-blue-700/30 hover:-translate-y-0.5 transition-all duration-300 cursor-pointer ${tema.aktif && tema.efektler.isik ? 'tema-isik' : ''}`}
        >
          <div className="flex items-center justify-between mb-3">
            <div className="w-9 h-9 bg-red-500 rounded-lg flex items-center justify-center shadow-md shadow-red-500/30">
              <FileText className="w-4.5 h-4.5 text-white" />
            </div>
            <ChevronRight className="w-4 h-4 text-gray-300 group-hover:text-red-500 group-hover:translate-x-0.5 transition-all" />
          </div>
          <div className="text-2xl font-bold text-white">{ozetDeger(dashboardData.bekleyenBeyanlar)}</div>
          <div className="text-red-500 text-xs font-medium mt-0.5">Bekleyen Beyan</div>
          <div className="text-gray-400 text-[10px]">Son 7 gün</div>
          {dashboardData.gecmisBeyanlar > 0 && (
            <div className="mt-2 text-[10px] bg-red-500/10 text-red-500 px-2 py-0.5 rounded-full inline-block font-medium">
              {dashboardData.gecmisBeyanlar} süresi geçmiş
            </div>
          )}
        </button>

        {/* Tamamlanan Beyanlar — tıklayınca beyan bazında liste açılır (sayfa değişmez) */}
        <button
          type="button"
          onClick={() => { setBeyanModalArama(''); setBeyanModal('tamamlanan') }}
          className={`group text-left bg-blue-800/20 rounded-xl p-4 border border-blue-700/30 hover:-translate-y-0.5 transition-all duration-300 cursor-pointer ${tema.aktif && tema.efektler.isik ? 'tema-isik' : ''}`}
        >
          <div className="flex items-center justify-between mb-3">
            <div className="w-9 h-9 bg-green-500 rounded-lg flex items-center justify-center shadow-md shadow-green-500/30">
              <CheckCircle className="w-4.5 h-4.5 text-white" />
            </div>
            <ChevronRight className="w-4 h-4 text-gray-300 group-hover:text-green-500 group-hover:translate-x-0.5 transition-all" />
          </div>
          <div className="text-2xl font-bold text-white">{ozetDeger(dashboardData.tamamlananBeyanlar)}</div>
          <div className="text-green-600 text-xs font-medium mt-0.5">Tamamlanan Beyan</div>
          <div className="text-gray-400 text-[10px]">Bu hafta</div>
        </button>

        {/* Mali Muhur Uyarlari — tıklayınca aşağıdaki uyarı listesi açılır/kapanır */}
        <button
          type="button"
          onClick={() => setMaliMuhurAcik(p => !p)}
          title="Mali mühür / e-imza uyarılarını aç-kapat"
          className={`group text-left bg-blue-800/20 rounded-xl p-4 border border-blue-700/30 hover:-translate-y-0.5 transition-all duration-300 cursor-pointer ${tema.aktif && tema.efektler.isik ? 'tema-isik' : ''}`}
        >
          <div className="flex items-center justify-between mb-3">
            <div className="w-9 h-9 bg-amber-500 rounded-lg flex items-center justify-center shadow-md shadow-amber-500/30">
              <Shield className="w-4.5 h-4.5 text-white" />
            </div>
            {dashboardData.maliMuhurUyari > 0 ? (
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-400"></span>
              </span>
            ) : (
              <ChevronRight className={`w-4 h-4 text-gray-300 group-hover:text-amber-500 transition-all ${maliMuhurAcik ? 'rotate-90' : ''}`} />
            )}
          </div>
          <div className="text-2xl font-bold text-white">{ozetDeger(dashboardData.maliMuhurUyari)}</div>
          <div className="text-amber-600 text-xs font-medium mt-0.5">Mali Mühür / e-İmza</div>
          <div className="text-gray-400 text-[10px]">{maliMuhurAcik ? 'Listeyi kapatmak için tıklayın' : 'Listeyi görmek için tıklayın'}</div>
        </button>

        {/* Musteri Sayisi */}
        <Link
          to="/admin/musteriler"
          className={`group bg-blue-800/20 rounded-xl p-4 border border-blue-700/30 hover:-translate-y-0.5 transition-all duration-300 cursor-pointer ${tema.aktif && tema.efektler.isik ? 'tema-isik' : ''}`}
        >
          <div className="flex items-center justify-between mb-3">
            <div className="w-9 h-9 bg-blue-500 rounded-lg flex items-center justify-center shadow-md shadow-blue-500/30">
              <Users className="w-4.5 h-4.5 text-white" />
            </div>
            <ChevronRight className="w-4 h-4 text-gray-300 group-hover:text-blue-500 group-hover:translate-x-0.5 transition-all" />
          </div>
          <div className="text-2xl font-bold text-white">{ozetDeger(dashboardData.clientStats.active)}</div>
          <div className="text-blue-600 text-xs font-medium mt-0.5">Aktif Müşteri</div>
          <div className="text-gray-400 text-[10px]">kapanan ve devir gidenler hariç</div>
        </Link>

        {/* Hatirlatmalar — kayitli hatirlatma sayisi; tiklayinca Hatirlatmalar sayfasi */}
        <Link
          to="/admin/hatirlatmalar"
          className={`group col-span-2 lg:col-span-1 bg-blue-800/20 rounded-xl p-4 border border-blue-700/30 hover:-translate-y-0.5 transition-all duration-300 ${tema.aktif && tema.efektler.isik ? 'tema-isik' : ''}`}
        >
          <div className="flex items-center justify-between mb-3">
            <div className="w-9 h-9 bg-violet-500 rounded-lg flex items-center justify-center shadow-md shadow-violet-500/30">
              <Bell className="w-4.5 h-4.5 text-white" />
            </div>
            <ChevronRight className="w-4 h-4 text-gray-300 group-hover:text-violet-500 group-hover:translate-x-0.5 transition-all" />
          </div>
          <div className="text-2xl font-bold text-white">{ozetDeger(hatirlatmalar.length)}</div>
          <div className="text-violet-600 text-xs font-medium mt-0.5">Hatırlatmalar</div>
          <div className="text-gray-400 text-[10px]">
            {bugunkuHatirlatmalar.length > 0
              ? <span className="text-amber-400 font-medium">Bugün {bugunkuHatirlatmalar.length} hatırlatma</span>
              : 'Tıklayın: hatırlatma listesi'}
          </div>
        </Link>
      </div>

      {/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */}
      {/* ANA İÇERİK - 2 KOLON */}
      {/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* ── SOL KOLON (2/3) ── */}
        <div className="lg:col-span-2 space-y-6">
          
          {/* YAKLASAN SON TARİHLER */}
          <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 overflow-hidden">
            <div className="px-5 py-4 border-b border-blue-700/30 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 bg-red-500/20 rounded-lg flex items-center justify-center">
                  <Timer className="w-4 h-4 text-red-400" />
                </div>
                <div>
                  <h2 className="text-white font-semibold text-sm">Yaklasan Son Tarihler</h2>
                  <p className="text-gray-500 text-[11px]">Öncelik sırasına göre</p>
                </div>
              </div>
              {dashboardData.groupedDeadlines.length > 5 && (
                <button
                  onClick={() => setShowAllDeadlines(!showAllDeadlines)}
                  className="text-xs text-yellow-400 hover:text-yellow-300 transition-colors font-medium"
                >
                  {showAllDeadlines ? 'Daralt' : `Tumunu Gor (${dashboardData.groupedDeadlines.length})`}
                </button>
              )}
            </div>

            <div className="divide-y divide-blue-700/20">
              {dashboardData.groupedDeadlines.length === 0 ? (
                <div className="px-5 py-8 text-center">
                  <CheckCircle className="w-10 h-10 text-green-500/40 mx-auto mb-2" />
                  <p className="text-gray-400 text-sm">Bekleyen beyan bulunmuyor</p>
                  <p className="text-gray-500 text-xs mt-1">Tum beyanlar guncel!</p>
                </div>
              ) : (
                dashboardData.groupedDeadlines.map((group) => {
                  const urgency = getUrgencyColor(group.daysLeft)
                  return (
                    <div
                      key={group.typeId}
                      onClick={() => navigate(group.typeId === 'edefter'
                        ? '/admin/aylik-beyan-takip?beyan=edefter&gorunum=matris&durum=yapilmadi'
                        : `/admin/aylik-beyan-takip?beyan=${group.typeId}&durum=yapilamadi`)}
                      className={`px-5 py-3.5 flex items-center gap-3 hover:bg-blue-800/20 transition-colors cursor-pointer ${
                        group.daysLeft <= 0 ? 'bg-red-500/5' : ''
                      }`}
                    >
                      <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${urgency.badge}`} />
                      
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded text-xs font-bold ${urgency.bg} ${urgency.text}`}>
                            {group.type}
                          </span>
                          <span className="text-white text-sm font-semibold">
                            {group.count} musteri
                          </span>
                        </div>
                        <div className="text-gray-500 text-[11px] mt-0.5">
                          {group.odemeTarihi ? (
                            <>Beyan: {formatDateTR(group.deadline)} • Ödeme: {formatDateTR(group.odemeTarihi)}</>
                          ) : (
                            <>Son tarih: {formatDateTR(group.deadline)}</>
                          )}
                        </div>
                      </div>

                      <div className="text-right flex-shrink-0">
                        <div className={`text-xs font-bold ${urgency.text}`}>
                          {urgency.label}
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            {dashboardData.deadlines.length > 0 && (
              <div className="px-5 py-3 border-t border-blue-700/30 bg-blue-900/20">
                <Link
                  to="/admin/aylik-beyan-takip"
                  className="text-xs text-yellow-400 hover:text-yellow-300 transition-colors font-medium flex items-center gap-1"
                >
                  <span>Aylik Beyan Takip'e Git</span>
                  <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
            )}
          </div>

          {/* MALİ MUHUR / e-IMZA UYARILARI — normalde kapalı, başlığa tıklayınca açılır */}
          {dashboardData.maliMuhurList.length > 0 && (
            <div className="bg-yellow-500/5 rounded-2xl border border-yellow-500/20 overflow-hidden">
              <button
                type="button"
                onClick={() => setMaliMuhurAcik(p => !p)}
                className="w-full text-left px-5 py-4 border-b border-yellow-500/20 flex items-center gap-2.5 hover:bg-yellow-500/5 transition-colors"
              >
                <div className="w-8 h-8 bg-yellow-500/20 rounded-lg flex items-center justify-center">
                  <Shield className="w-4 h-4 text-yellow-400" />
                </div>
                <div className="flex-1 min-w-0">
                  <h2 className="text-white font-semibold text-sm">Mali Mühür / e-İmza Uyarıları</h2>
                  <p className="text-yellow-500/60 text-[11px]">60 gun icinde suresi dolacaklar — {dashboardData.maliMuhurList.length} mükellef</p>
                </div>
                <ChevronRight className={`w-4 h-4 text-yellow-400 transition-transform ${maliMuhurAcik ? 'rotate-90' : ''}`} />
              </button>
              {maliMuhurAcik && (
                <div className="divide-y divide-yellow-500/10">
                  {dashboardData.maliMuhurList.map((item, i) => (
                    <div
                      key={i}
                      onClick={() => navigate(`/admin/client/${item.clientId}`)}
                      className="px-5 py-3 flex items-center gap-3 hover:bg-yellow-500/5 transition-colors cursor-pointer"
                    >
                      <AlertTriangle className={`w-4 h-4 flex-shrink-0 ${
                        item.daysLeft <= 15 ? 'text-red-400' : item.daysLeft <= 30 ? 'text-orange-400' : 'text-yellow-400'
                      }`} />
                      <div className="flex-1 min-w-0">
                        <span className="text-white text-sm font-medium truncate block">{item.client}</span>
                         <span className="text-gray-500 text-[11px]">{item.type} - Bitis: {formatDateTR(item.endDate)}</span>
                      </div>
                      <div className={`text-xs font-bold ${
                        item.daysLeft <= 15 ? 'text-red-400' : item.daysLeft <= 30 ? 'text-orange-400' : 'text-yellow-400'
                      }`}>
                        {item.daysLeft} gun
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* MÃœÅTERÄ° LÄ°STESÄ° OZET */}
          <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 overflow-hidden">
            <div className="px-5 py-4 border-b border-blue-700/30 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 bg-blue-500/20 rounded-lg flex items-center justify-center">
                  <Users className="w-4 h-4 text-blue-400" />
                </div>
                <div>
                  <h2 className="text-white font-semibold text-sm">Musteriler</h2>
                  <p className="text-gray-500 text-[11px]">{dashboardData.clientStats.active} aktif müşteri</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  to="/admin/clients/new"
                  className="bg-gradient-to-r from-yellow-400 to-yellow-600 text-blue-950 px-3 py-1.5 rounded-lg font-semibold text-xs hover:shadow-lg hover:shadow-yellow-500/30 transition-all duration-300 flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Yeni</span>
                </Link>
                <Link
                  to="/admin/musteriler"
                  className="text-xs text-yellow-400 hover:text-yellow-300 transition-colors font-medium flex items-center gap-1"
                >
                  <span>Tumu</span>
                  <ArrowRight className="w-3 h-3" />
                </Link>
              </div>
            </div>

            {/* Mini musteri istatistikleri — vergi turu/ozellik bazli 6 kart */}
            <div className="grid grid-cols-3 sm:grid-cols-6 divide-x divide-blue-700/20 border-b border-blue-700/20">
              {[
                { label: 'Toplam', value: dashboardData.clientStats.total, color: 'text-white' },
                { label: 'Aktif', value: dashboardData.clientStats.active, color: 'text-green-400' },
                { label: 'Kurumlar', value: dashboardData.clientStats.kurumlar, color: 'text-blue-400' },
                { label: 'Gelir', value: dashboardData.clientStats.gelir, color: 'text-orange-400' },
                { label: 'Serbest M.', value: dashboardData.clientStats.serbest, color: 'text-purple-400' },
                { label: 'Apartman/Dernek', value: dashboardData.clientStats.apartmanDernek, color: 'text-teal-400' },
              ].map((stat, i) => (
                <div key={i} className="px-3 py-2.5 text-center">
                  <div className={`text-lg font-bold ${stat.color}`}>{stat.value}</div>
                  <div className="text-gray-500 text-[10px]">{stat.label}</div>
                </div>
              ))}
            </div>

            {/* Son eklenen musteriler */}
            <div className="divide-y divide-blue-700/20">
              {clients.length === 0 ? (
                <div className="px-5 py-6 text-center">
                  <Users className="w-8 h-8 text-gray-600 mx-auto mb-2" />
                  <p className="text-gray-500 text-sm">{clientsLoading ? 'Müşteriler yükleniyor…' : clientsError ? 'Müşteri verileri alınamadı' : 'Henuz musteri eklenmemis'}</p>
                </div>
              ) : (
                [...clients]
                  .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
                  .slice(0, 5)
                  .map(client => (
                    <div
                      key={client.id}
                      onClick={() => navigate(`/admin/client/${client.id}`)}
                      className="px-5 py-3 flex items-center gap-3 hover:bg-blue-800/20 transition-colors cursor-pointer"
                    >
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold ${
                        client.type === 'company'
                          ? 'bg-blue-500/20 text-blue-400'
                          : 'bg-purple-500/20 text-purple-400'
                      }`}>
                        {client.type === 'company' ? (
                          <Building2 className="w-4 h-4" />
                        ) : (
                          <UserCheck className="w-4 h-4" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-white text-sm font-medium truncate">{client.name}</div>
                        <div className="text-gray-500 text-[11px] truncate">
                          {client.company || client.taxOffice || client.city || '-'}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                          client.status === 'active' ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'
                        }`}>
                          {client.status === 'active' ? 'Aktif' : 'Pasif'}
                        </span>
                        <ChevronRight className="w-4 h-4 text-gray-600" />
                      </div>
                    </div>
                  ))
              )}
            </div>
          </div>

          {/* AY DURUMU — Musteriler kartinin altinda; bekleyen ve suresi gecmis tur bazinda */}
          <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 overflow-hidden">
            <div className="px-5 py-4 border-b border-blue-700/30 flex items-center gap-2.5">
              <div className="w-8 h-8 bg-emerald-500/20 rounded-lg flex items-center justify-center">
                <TrendingUp className="w-4 h-4 text-emerald-400" />
              </div>
              <div>
                <h2 className="text-white font-semibold text-sm">{getMonthName(new Date().getMonth())} Durumu</h2>
                <p className="text-gray-500 text-[11px]">{new Date().getFullYear()}</p>
              </div>
            </div>
            <div className="p-5">
              {/* Progress bar */}
              <div className="mb-4">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-gray-400">Tamamlanma</span>
                  <span className="text-white font-semibold">
                    {dashboardData.toplamBeyanlar > 0
                      ? Math.round((dashboardData.tamamlananBeyanlar / dashboardData.toplamBeyanlar) * 100)
                      : 0
                    }%
                  </span>
                </div>
                <div className="w-full bg-blue-900/50 rounded-full h-2.5">
                  <div
                    className="bg-gradient-to-r from-emerald-400 to-green-500 h-2.5 rounded-full transition-all duration-500"
                    style={{
                      width: `${dashboardData.toplamBeyanlar > 0
                        ? (dashboardData.tamamlananBeyanlar / dashboardData.toplamBeyanlar) * 100
                        : 0}%`
                    }}
                  />
                </div>
              </div>

              {/* Detay — her satirin altinda beyan turu bazinda sayilar */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-green-400" />
                    <span className="text-gray-400 text-xs">Tamamlanan</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setBeyanModalArama(''); setBeyanModal('tamamlanan') }}
                    className="text-green-400 text-sm font-bold hover:text-green-300 transition-colors"
                    title="Tamamlanan beyan listesini aç"
                  >
                    {dashboardData.tamamlananBeyanlar}
                  </button>
                </div>
                {dashboardData.tamamlananTurOzeti.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pl-4">
                    {dashboardData.tamamlananTurOzeti.map(t => (
                      <span key={t.typeId} className="text-[10px] px-2 py-0.5 rounded-full bg-green-500/10 border border-green-500/30 text-green-300">
                        {t.type} <span className="font-bold text-green-200">{t.count}</span>
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex items-center justify-between pt-2 border-t border-blue-700/30">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-yellow-400" />
                    <span className="text-gray-400 text-xs">Bekleyen</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setBeyanModalArama(''); setBeyanModal('bekleyen') }}
                    className="text-yellow-400 text-sm font-bold hover:text-yellow-300 transition-colors"
                    title="Bekleyen beyan listesini aç"
                  >
                    {dashboardData.bekleyenBeyanlar}
                  </button>
                </div>
                {dashboardData.bekleyenTurOzeti.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pl-4">
                    {dashboardData.bekleyenTurOzeti.map(t => (
                      <span key={t.typeId} className="text-[10px] px-2 py-0.5 rounded-full bg-yellow-500/10 border border-yellow-500/30 text-yellow-300">
                        {t.type} <span className="font-bold text-yellow-200">{t.count}</span>
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex items-center justify-between pt-2 border-t border-blue-700/30">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-red-400" />
                    <span className="text-gray-400 text-xs">Süresi Geçmiş</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setBeyanModalArama(''); setBeyanModal('bekleyen') }}
                    className={`text-sm font-bold hover:brightness-125 transition-colors ${dashboardData.gecmisBeyanlar > 0 ? 'text-red-400' : 'text-gray-500'}`}
                    title="Süresi geçmiş beyanlar için bekleyen listesini aç"
                  >
                    {dashboardData.gecmisBeyanlar}
                  </button>
                </div>
                {dashboardData.gecmisTurOzeti.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pl-4">
                    {dashboardData.gecmisTurOzeti.map(t => (
                      <span key={t.typeId} className="text-[10px] px-2 py-0.5 rounded-full bg-red-500/10 border border-red-500/30 text-red-300">
                        {t.type} <span className="font-bold text-red-200">{t.count}</span>
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex items-center justify-between pt-2 border-t border-blue-700/30">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-white" />
                    <span className="text-gray-300 text-xs font-medium">Toplam Beyan</span>
                  </div>
                  <span className="text-white text-sm font-bold">{dashboardData.toplamBeyanlar}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* â”€â”€ SAÄ KOLON (1/3) â”€â”€ */}
        <div className="space-y-6">

          {/* VERGİ TAKVİMİ (mini) */}
          <MiniTakvim isaretliGunler={dashboardData.groupedDeadlines.map(g => g.deadline)} />

          {/* HIZLI ERİŞİM */}
          <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 overflow-hidden">
            <div className="px-5 py-4 border-b border-blue-700/30 flex items-center gap-2.5">
              <div className="w-8 h-8 bg-purple-500/20 rounded-lg flex items-center justify-center">
                <Zap className="w-4 h-4 text-purple-400" />
              </div>
              <h2 className="text-white font-semibold text-sm">Hızlı Erişim</h2>
            </div>
            <div className="p-3 grid grid-cols-2 gap-2">
              {[
                { to: '/admin/musteriler', icon: Users, label: 'Müşteriler', color: 'from-blue-500 to-blue-600' },
                { to: '/admin/clients/new', icon: Plus, label: 'Yeni Müşteri', color: 'from-yellow-400 to-yellow-600' },
                { to: '/admin/aylik-beyan-takip', icon: CalendarDays, label: 'Aylık Beyan', color: 'from-emerald-500 to-emerald-600' },
                { to: '/admin/etebligatlar', icon: Inbox, label: 'e-Tebligat', color: 'from-sky-500 to-sky-600' },
                { to: '/admin/kdv-dokumleri', icon: BarChart3, label: 'KDV Dökümleri', color: 'from-teal-500 to-teal-600' },
                { to: '/admin/fatura-sorgulama', icon: Receipt, label: 'Fatura Sorgulama', color: 'from-violet-500 to-violet-600' },
                { to: '/admin/musteriler?tax=gelir', icon: TrendingUp, label: 'Gelir', color: 'from-orange-500 to-orange-600' },
                { to: '/admin/duyuru-merkezi', icon: Megaphone, label: 'Duyuru Merkezi', color: 'from-purple-500 to-purple-600' },
                { to: '/admin/smart-import', icon: Brain, label: 'AI Import', color: 'from-purple-500 to-purple-600' },
                { to: '/admin/e-invoice', icon: Receipt, label: 'e-Fatura', color: 'from-indigo-500 to-indigo-600' },
                { to: '/admin/documents', icon: FolderOpen, label: 'Evrak Merkezi', color: 'from-pink-500 to-pink-600' },
                { to: '/admin/tax-calendar', icon: Calendar, label: 'Vergi Takvimi', color: 'from-red-500 to-red-600' },
                { to: '/admin/odeme-takip', icon: Wallet, label: 'Ödeme Takip', color: 'from-green-500 to-green-600' },
                { to: '/admin/institutions', icon: Building2, label: 'Kurumlar', color: 'from-slate-500 to-slate-600' },
                { to: '/admin/notifications', icon: Bell, label: 'Bildirimler', color: 'from-rose-500 to-rose-600' },
              ].map((item, i) => (
                <Link
                  key={i}
                  to={item.to}
                  className="group flex items-center gap-2.5 p-2.5 rounded-xl hover:bg-blue-800/30 transition-all duration-200"
                >
                  <div className={`w-8 h-8 bg-gradient-to-br ${item.color} rounded-lg flex items-center justify-center shadow-sm group-hover:shadow-md transition-shadow flex-shrink-0`}>
                    <item.icon className="w-3.5 h-3.5 text-white" />
                  </div>
                  <span className="text-gray-300 text-xs font-medium group-hover:text-white transition-colors">{item.label}</span>
                </Link>
              ))}
            </div>
          </div>

          {/* BEYAN TİPLERİNE GORE DAĞILIM */}
          {dashboardData.deadlines.length > 0 && (
            <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 overflow-hidden">
              <div className="px-5 py-4 border-b border-blue-700/30 flex items-center gap-2.5">
                <div className="w-8 h-8 bg-indigo-500/20 rounded-lg flex items-center justify-center">
                  <BarChart3 className="w-4 h-4 text-indigo-400" />
                </div>
                <h2 className="text-white font-semibold text-sm">Bekleyen Beyan Dagilimi</h2>
              </div>
              <div className="p-4 space-y-2">
                {(() => {
                  const typeCounts = {}
                  dashboardData.deadlines.forEach(d => {
                    typeCounts[d.type] = (typeCounts[d.type] || 0) + 1
                  })
                  const maxCount = Math.max(...Object.values(typeCounts))
                  return Object.entries(typeCounts)
                    .sort((a, b) => b[1] - a[1])
                    .map(([type, count]) => (
                      <div key={type}>
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="text-gray-400">{type}</span>
                          <span className="text-white font-semibold">{count}</span>
                        </div>
                        <div className="w-full bg-blue-900/50 rounded-full h-1.5">
                          <div
                            className="bg-gradient-to-r from-indigo-400 to-purple-500 h-1.5 rounded-full transition-all duration-500"
                            style={{ width: `${(count / maxCount) * 100}%` }}
                          />
                        </div>
                      </div>
                    ))
                })()}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 2.8.474: Bekleyen / Tamamlanan Beyan listesi (beyan bazında) */}
      {beyanModal && beyanModalVerisi && (() => {
        const bekleyen = beyanModal === 'bekleyen'
        const renkNokta = { red: 'bg-red-500', rose: 'bg-rose-500', orange: 'bg-orange-500', amber: 'bg-amber-500', blue: 'bg-blue-500', purple: 'bg-purple-500', indigo: 'bg-indigo-500', teal: 'bg-teal-500', cyan: 'bg-cyan-500' }
        const durumRenk = (st) => {
          if (['yapildi', 'onaylandi', 'tahakkuk_gonderildi', 'yuklendi'].includes(st)) return 'bg-green-500/15 text-green-300 border-green-500/30'
          if (st === 'hazir') return 'bg-yellow-500/15 text-yellow-300 border-yellow-500/30'
          if (st === 'dilekce') return 'bg-teal-500/15 text-teal-300 border-teal-500/30'
          if (st === 'eksik') return 'bg-amber-500/15 text-amber-300 border-amber-500/30'
          if (st === 'belirlenmedi') return 'bg-gray-500/15 text-gray-300 border-gray-500/30'
          return 'bg-red-500/15 text-red-300 border-red-500/30'
        }
        const kalanMetni = (gun) => {
          if (gun == null) return ''
          if (gun < 0) return `${-gun} gün geçti`
          if (gun === 0) return 'Bugün'
          return `${gun} gün kaldı`
        }
        return (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={() => setBeyanModal(null)}>
            <div className="bg-blue-950 rounded-2xl border border-blue-700/50 shadow-2xl w-full max-w-2xl max-h-[85vh] flex flex-col" onClick={e => e.stopPropagation()}>
              <div className="flex items-center justify-between gap-3 p-5 border-b border-blue-700/30 shrink-0">
                <div>
                  <h3 className="text-lg font-bold text-white flex items-center gap-2">
                    {bekleyen ? <FileText className="w-5 h-5 text-red-400" /> : <CheckCircle className="w-5 h-5 text-green-400" />}
                    {bekleyen ? 'Bekleyen Beyanlar' : 'Tamamlanan Beyanlar'}
                    <span className="text-sm font-normal text-gray-400">({beyanModalVerisi.toplamKayit})</span>
                  </h3>
                  <p className="text-xs text-gray-400 mt-0.5">{getMonthName((new Date().getMonth() === 0 ? 11 : new Date().getMonth() - 1))} dönemi · beyan bazında liste</p>
                </div>
                <button type="button" onClick={() => setBeyanModal(null)} className="text-gray-400 hover:text-white p-1 rounded-lg hover:bg-blue-800/40" title="Kapat">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="px-5 pt-4 shrink-0">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                  <input
                    type="text"
                    value={beyanModalArama}
                    onChange={e => setBeyanModalArama(e.target.value)}
                    placeholder="Müşteri adı veya beyan türü ara (ör. KDV, Muhtasar)…"
                    className="w-full bg-blue-900/30 border border-blue-700/50 rounded-lg py-2 pl-9 pr-3 text-white text-sm focus:outline-none focus:border-yellow-400"
                  />
                </div>
              </div>
              <div className="overflow-y-auto p-5 space-y-4">
                {beyanModalVerisi.gruplar.length === 0 ? (
                  <div className="text-center py-10 text-gray-400 text-sm">
                    {beyanModalVerisi.toplamKayit === 0 ? (bekleyen ? 'Bekleyen beyan bulunmuyor.' : 'Tamamlanan beyan bulunmuyor.') : 'Aramaya uygun beyan bulunamadı.'}
                  </div>
                ) : beyanModalVerisi.gruplar.map(grup => (
                  <div key={grup.typeId} className="rounded-xl border border-blue-700/30 bg-blue-900/20 overflow-hidden">
                    <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-blue-900/50 border-b border-blue-700/30">
                      <span className="flex items-center gap-2 text-sm font-semibold text-white">
                        <span className={`w-2.5 h-2.5 rounded-full ${renkNokta[grup.color] || 'bg-blue-500'}`} />
                        {grup.type} beyanı
                      </span>
                      <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-blue-800/70 text-blue-100">{grup.items.length} beyan</span>
                    </div>
                    <div className="divide-y divide-blue-700/20">
                      {grup.items.map((k, i) => (
                        <div key={`${k.clientId}-${i}`} className="flex items-center justify-between gap-3 px-4 py-2 hover:bg-blue-800/20">
                          <span className="text-sm text-gray-100 truncate" title={k.client}>{k.client}</span>
                          <div className="flex items-center gap-2 shrink-0">
                            {bekleyen && k.deadline && (
                              <span className={`text-[11px] ${k.daysLeft < 0 ? 'text-red-400' : k.daysLeft <= 3 ? 'text-orange-400' : 'text-gray-400'}`} title="Son tarih">
                                Son: {formatDateTR(k.deadline)}{k.daysLeft != null ? ` · ${kalanMetni(k.daysLeft)}` : ''}
                              </span>
                            )}
                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border ${durumRenk(k.status)}`}>
                              {beyanDurumEtiket[k.status] || k.status || (bekleyen ? 'Yapılmadı' : 'Tamamlandı')}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <div className="px-5 py-3 border-t border-blue-700/30 flex items-center justify-between gap-3 shrink-0">
                <span className="text-xs text-gray-400">{beyanModalVerisi.toplam} beyan · {beyanModalVerisi.gruplar.length} tür</span>
                <button type="button" onClick={() => setBeyanModal(null)} className="bg-blue-800/60 text-white px-4 py-1.5 rounded-lg text-sm font-medium border border-blue-600/50 hover:bg-blue-700 transition-colors">Kapat</button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* SITE İSTATİSTİKLERİ (Google Analytics 4) — ana ekranın en altında */}
      {['admin', 'super_admin'].includes(user?.role) && (
        <div className="mt-6">
          <AnalyticsOzet gun={30} />
        </div>
      )}
      </div>
    </div>
  )
}



