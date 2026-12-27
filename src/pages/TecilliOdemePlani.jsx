import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Search, RefreshCw, Eye, Download, Trash2, MessageCircle, Mail, Globe,
  Loader2, Bell, BellOff, CheckSquare, Square, FolderOpen
} from 'lucide-react'
import { useClients } from '../hooks/useClients'
import { updateClient } from '../services/clientService'
import { tecilliPlanPdfOku } from '../services/tecilliService'
import { devirGidenTarihi } from '../utils/beyanKapanis'
import { formatDateTR } from '../utils/dateUtils'
import { supabase } from '../lib/supabase'

// Tecilli Tahsilat Odeme Plani yonetim sayfasi (Beyan Takip menu altinda):
//  - Musteri secimi (tek tek / toplu) + DVS otomatik sorgu: VPS yardimcisi
//    musterinin "Tecil Dosyalarim" ekranindaki TUM odeme plani PDF'lerini indirir,
//    tarayicida ayristirilip musterinin kartina (clients.tecilli_plan + Storage) yazilir.
//  - Kayitli planlar liste halinde: PDF gor / indir / WhatsApp veya e-posta ile
//    gonder (tek tek veya secerek toplu) / sil.
//  - Tecilli hatirlatma ac/kapa tek tek veya toplu (Ayarlar > Hatirlatmalar ile ayni ayar).

async function apiCagir(govde = null, yol = '/api/duyuru-otomatik') {
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  if (!token) throw new Error('Oturum gerekli')
  const r = await fetch(yol, {
    method: govde ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    ...(govde ? { body: JSON.stringify(govde) } : {}),
    cache: 'no-store'
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || j?.ok === false) throw new Error(j?.error || `Sunucu hatası (${r.status})`)
  return j
}

// VPS yardimcisina (DVS otomasyon isleri) istek atar.
async function yardimciIstek(yol, secenekler = {}) {
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  if (!token) throw new Error('Oturum gerekli')
  const r = await fetch(`/api/yardimci${yol}`, {
    ...secenekler,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(secenekler.headers || {}) },
    cache: 'no-store'
  })
  const metin = await r.text()
  let j = {}
  try { j = metin ? JSON.parse(metin) : {} } catch { j = { error: metin || `HTTP ${r.status}` } }
  if (!r.ok || j?.success === false || j?.error) throw new Error(j?.error || j?.message || `VPS isteği başarısız (HTTP ${r.status})`)
  return j
}

// VPS isini 'bitti'/'hata' olana kadar kulekle bekler. iptal() true donerse kulele birakilir.
async function vpsIsBekle(isId, { ilerleme, iptal, sureMs = 12 * 60 * 1000 } = {}) {
  const baslangic = Date.now()
  let ardisikHata = 0
  while (Date.now() - baslangic < sureMs) {
    if (iptal?.()) throw new Error('Sorgulama elle durduruldu')
    let sonuc
    try {
      sonuc = await yardimciIstek(`/is-sonuc?id=${encodeURIComponent(isId)}`)
      ardisikHata = 0
    } catch (e) {
      ardisikHata += 1
      if (ardisikHata >= 3) throw e
      await new Promise(r => setTimeout(r, 4000))
      continue
    }
    if (sonuc.durum === 'bitti') return sonuc
    if (sonuc.durum === 'hata') throw new Error(sonuc.error || 'VPS işlemi tamamlanamadı.')
    ilerleme?.(sonuc)
    await new Promise(r => setTimeout(r, 4000))
  }
  throw new Error('VPS işlemi zaman aşımına uğradı.')
}

function base64Bytes(b64) {
  const ikili = atob(String(b64 || ''))
  const buf = new Uint8Array(ikili.length)
  for (let i = 0; i < ikili.length; i++) buf[i] = ikili.charCodeAt(i)
  return buf
}

// Sorgunun baslangicindan beri gecen sure (ss formatinda, her saniye yenilenir)
function GecenSure({ basladi }) {
  const [, tick] = useState(0)
  useEffect(() => { const id = setInterval(() => tick(x => x + 1), 1000); return () => clearInterval(id) }, [])
  const sn = Math.max(0, Math.floor((Date.now() - (basladi || Date.now())) / 1000))
  return <span className="text-gray-400 text-xs whitespace-nowrap tabular-nums" title="Sorgunun başlangıcından geçen süre">{String(Math.floor(sn / 60)).padStart(2, '0')}:{String(sn % 60).padStart(2, '0')}</span>
}

const paraTl = (n) => Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const unvan = (c) => c.company || c.name || c.shortName || `#${c.id}`
// Liste satirina sigan ad: her zaman tam ad/ünvan kullanilir (Luca kisa adi KULLANILMAZ),
// uzunsa 25 karakterde kesilerek kisaltilir (tamami ipucunda gorunur)
const kisaUnvan = (c) => {
  const ad = String(unvan(c)).trim()
  return ad.length > 25 ? ad.slice(0, 24).trimEnd() + '…' : ad
}
const aktifMi = (c) => !(c.status === 'inactive' || (c.closeDate && String(c.closeDate).trim()) || devirGidenTarihi(c))
// Plandaki ilk odenmemis taksit (liste sutunu icin)
const sonrakiTaksit = (b) => {
  const bugun = new Date(); bugun.setHours(0, 0, 0, 0)
  const t = (Array.isArray(b?.taksitler) ? b.taksitler : [])
    .filter(x => x && x.odenen !== true && new Date(String(x.vade || '') + 'T00:00:00') >= bugun)
    .sort((a, x) => String(a.vade).localeCompare(String(x.vade)))[0]
  if (!t) return null
  return { no: t.no, vade: formatDateTR(t.vade), vadeIso: String(t.vade), tutar: Number(t.toplam ?? t.tutar ?? 0) }
}

export default function TecilliOdemePlani() {
  const { clients, loading, refresh } = useClients()
  const [ayarlar, setAyarlar] = useState({})
  const [aramaSecim, setAramaSecim] = useState('')
  const [filtrePlanDurumu, setFiltrePlanDurumu] = useState('hepsi') // liste filtresi: hepsi | var | yok
  const [seciliMusteri, setSeciliMusteri] = useState(() => new Set())
  const [tarama, setTarama] = useState(null) // { mesaj, yuzde }
  const durdurRef = useRef(false) // sorgu dongusunu elle durdurmak icin
  const taramaBasladiRef = useRef(0) // gecen sure gosterimi icin baslangic ani
  const [ozet, setOzet] = useState([])
  const [islemSatiri, setIslemSatiri] = useState(null) // gonderim/silme anahteri
  const [topluDurum, setTopluDurum] = useState('')
  const [sonuc, setSonuc] = useState(null)

  const yukleAyarlar = async () => {
    try { const j = await apiCagir(null, '/api/hatirlatma-cron'); setAyarlar(j.musteriAyarlar || {}) } catch { /* rozetler bos kalir */ }
  }
  useEffect(() => { yukleAyarlar() }, [])

  const hatirlatmaAcik = (c) => ayarlar?.[String(c.id)]?.tecilli === true && c.tecilliTahsilat !== false

  // ── Kayitli plan satirlari (belge bazinda) ──
  const planSatirlari = useMemo(() => clients
    .flatMap(c => (Array.isArray(c.tecilliPlan) ? c.tecilliPlan : [])
      .map(b => ({ anahtar: `${c.id}||${b?.belgeNo || ''}`, clientId: c.id, ad: unvan(c), belge: b })))
    .filter(r => r.belge?.belgeNo)
    .sort((a, b) => a.ad.localeCompare(b.ad, 'tr') || String(a.belge.belgeNo).localeCompare(String(b.belge.belgeNo))), [clients])
  // Gruplama mukellef bazinda: tek satirda o mukellefin TUM planlari;
  // islem kolonunda her plan icin ayri gor/indir simgesi, tek gonder/sil.
  const planGruplari = useMemo(() => {
    const m = new Map()
    planSatirlari.forEach(r => { const k = String(r.clientId); if (!m.has(k)) m.set(k, []); m.get(k).push(r) })
    return [...m.entries()].map(([clientId, satirlar]) => ({ clientId: Number(clientId), ad: satirlar[0].ad, satirlar }))
  }, [planSatirlari])
  const planGrubuById = useMemo(() => new Map(planGruplari.map(g => [String(g.clientId), g])), [planGruplari])

  // ── Tek liste: aktif mukellefler + plan durumu (plani olmayana '-') ──
  const adayMusteriler = useMemo(() => clients.filter(aktifMi).sort((a, b) => unvan(a).localeCompare(unvan(b), 'tr')), [clients])
  const filtrelimusteriler = useMemo(() => {
    const q = aramaSecim.trim().toLocaleLowerCase('tr')
    return adayMusteriler.filter(c => {
      const g = planGrubuById.get(String(c.id))
      if (filtrePlanDurumu === 'var' && !g) return false
      if (filtrePlanDurumu === 'yok' && g) return false
      if (!q) return true
      const planMetni = g ? g.satirlar.map(r => `${r.belge.belgeNo} ${r.belge.vergiDairesi || ''}`).join(' ') : ''
      return `${unvan(c)} ${c.vkn || ''} ${c.tc || ''} ${planMetni}`.toLocaleLowerCase('tr').includes(q)
    })
  }, [adayMusteriler, aramaSecim, planGrubuById, filtrePlanDurumu])
  // Secili mukelleflerden plani olanlar (toplu gonderim butonlari icin)
  const seciliPlanSayisi = planGruplari.reduce((n, g) => n + (seciliMusteri.has(String(g.clientId)) ? 1 : 0), 0)

  const toggleMusteri = (id) => setSeciliMusteri(prev => {
    const s = new Set(prev); const k = String(id)
    if (s.has(k)) s.delete(k); else s.add(k)
    return s
  })
  const tumMusteriSec = (ac) => setSeciliMusteri(ac ? new Set(filtrelimusteriler.map(c => String(c.id))) : new Set())

  // ── DVS otomatik sorgu (secili musteriler, sirali) ──
  const dvsSorgula = async () => {
    if (tarama) return
    const hedefler = [...seciliMusteri]
    if (!hedefler.length) { setSonuc({ tip: 'hata', mesaj: 'Önce sorgulanacak müşterileri seçin.' }); return }
    durdurRef.current = false
    taramaBasladiRef.current = Date.now()
    setOzet([])
    const parcalar = []
    setTarama({ mesaj: 'Başlatılıyor…', yuzde: 2 })
    for (let i = 0; i < hedefler.length; i++) {
      if (durdurRef.current) { parcalar.push(`Sorgulama durduruldu — ${hedefler.length - i} mükellef atlandı`); break }
      const cid = hedefler[i]
      const c = clients.find(x => String(x.id) === String(cid))
      const ad = c ? unvan(c) : `#${cid}`
      const taban = Math.round((i / hedefler.length) * 100) // bu musterinin baslangic yuzdesi
      if (!c?.dvsUsername) { parcalar.push(`${ad}: DVS kullanıcı bilgisi yok — atlandı`); setOzet([...parcalar]); setTarama({ mesaj: `${ad} (${i + 1}/${hedefler.length}): atlandı`, yuzde: Math.round(((i + 1) / hedefler.length) * 100) }); continue }
      try {
        setTarama({ mesaj: `${ad} (${i + 1}/${hedefler.length}): Dijital Vergi Dairesi’ne giriliyor…`, yuzde: taban })
        const basla = await yardimciIstek('/is', { method: 'POST', body: JSON.stringify({ is: 'dvs-tecil-odeme-plani', asenkron: true, clientId: Number(cid) }) })
        if (!basla.isId) throw new Error('VPS işlem numarası döndürmedi.')
        const sonucIs = await vpsIsBekle(basla.isId, {
          iptal: () => durdurRef.current,
          ilerleme: (s) => setTarama(t => ({
            mesaj: `${ad} (${i + 1}/${hedefler.length}): ${s.adim === 'kuyrukta-bekliyor' ? `sunucu kuyruğunda bekliyor — önünde ${s.ek?.onUndeki || 1} işlem var…` : s.adim === 'odeme-plani-indiriliyor' ? `ödeme planı indiriliyor (${s.ek?.sira || '?'}/${s.ek?.toplam || '?'})` : s.adim === 'tecil-dosyalari-aciliyor' ? 'tecil dosyaları listeleniyor' : (s.adim || 'işleniyor')}`,
            yuzde: Math.max(t?.yuzde || 0, Math.round(((i + Math.min(100, Math.max(0, Number(s.yuzde) || 0))) / 100 / hedefler.length) * 100))
          }))
        })
        const dosyalar = sonucIs.dosyalar || []
        if (!dosyalar.length) { parcalar.push(`${ad}: indirilebilir ödeme planı bulunamadı${sonucIs.uyari ? ` (${sonucIs.uyari})` : ''}`); setOzet([...parcalar]); continue }
        const kayitlar = []
        const cozulemeyen = []
        for (const d of dosyalar) {
          if (durdurRef.current) break
          try {
            setTarama(t => ({ ...t, mesaj: `${ad} (${i + 1}/${hedefler.length}): ${d.dosyaNo || d.ad || 'PDF'} ayrıştırılıyor…` }))
            const file = new File([base64Bytes(d.base64)], d.ad || `${d.dosyaNo || 'tecil-odeme-plani'}.pdf`, { type: 'application/pdf' })
            const belgeler = await tecilliPlanPdfOku(file)
            kayitlar.push({ clientId: Number(cid), belgeler, pdf: { ad: d.ad || `${d.dosyaNo || 'tecil'}.pdf`, base64: d.base64 } })
          } catch { cozulemeyen.push(d.dosyaNo || d.ad || 'PDF') }
        }
        if (durdurRef.current) { parcalar.push(`${ad}: sorgulama durduruldu — bu müşteri kaydedilmedi`); setOzet([...parcalar]); break }
        if (!kayitlar.length) { parcalar.push(`${ad}: PDF içerikleri çözülemedi (${cozulemeyen.join(', ')})`); setOzet([...parcalar]); continue }
        const j = await apiCagir({ aksiyon: 'tecilli-plan-kaydet', kayitlar })
        const oz = (j.sonuclar || []).map(s => `${s.belgeAdedi} belge / ${s.taksitAdedi} taksit + PDF`).join('; ')
        parcalar.push(`${ad}: ${oz || 'kaydedildi'}${j.hatalar?.length ? ` — uyarı: ${j.hatalar.join('; ')}` : ''}${cozulemeyen.length ? ` (${cozulemeyen.length} PDF çözülemedi)` : ''}`)
      } catch (e) {
        parcalar.push(`${ad}: ${e?.message || 'sorgu başarısız'}`)
      }
      setOzet([...parcalar])
      if (durdurRef.current) { parcalar.push(`Kalan mükellefler atlandı.`); setOzet([...parcalar]); break }
    }
    const durduruldu = durdurRef.current
    durdurRef.current = false
    setTarama({ mesaj: durduruldu ? 'Durduruldu — kayıtlar yenileniyor…' : 'Tamamlandı — kayıtlar yenileniyor…', yuzde: 100 })
    await refresh(true)
    setTarama(null)
    const hataVar = parcalar.some(p => /başarısız|bulunamadı|çözülemedi|yok|uyarı|durduruldu|atlandı/i.test(p))
    setSonuc({ tip: hataVar ? 'hata' : 'basari', mesaj: `${durduruldu ? 'Sorgulama durduruldu. ' : ''}${parcalar.join(' • ') || 'Tamamlandı'}` })
  }

  // ── Hatirlatma ac/kapa (tek tek veya toplu) ──
  const hatirlatmaDegistir = async (ids, aktif) => {
    const hedefler = (Array.isArray(ids) ? ids : [ids]).filter(Boolean)
    if (!hedefler.length) { setSonuc({ tip: 'hata', mesaj: aktif ? 'Açılacak müşteri seçin.' : 'Kapatılacak müşteri seçin.' }); return }
    setIslemSatiri('hatirlatma-toplu')
    let ok = 0
    const hatalar = []
    for (const cid of hedefler) {
      try {
        const c = clients.find(x => String(x.id) === String(cid))
        // Hatirlatmanin calisabilmesi icin karttaki "Tecilli Tahsilat" anahtari da acik olmali
        if (aktif && c && c.tecilliTahsilat === false) {
          const r = await updateClient(Number(cid), { tecilli_tahsilat: true })
          if (r?.error) throw new Error(r.error)
        }
        await apiCagir({ aksiyon: 'tecilli-ayar', clientId: Number(cid), aktif }, '/api/hatirlatma-cron')
        ok += 1
      } catch (e) { const c2 = clients.find(x => String(x.id) === String(cid)); hatalar.push(`${c2 ? unvan(c2) : '#' + cid}: ${e?.message || 'hata'}`) }
    }
    await Promise.all([yukleAyarlar(), refresh(true)])
    setIslemSatiri(null)
    setSonuc({ tip: hatalar.length ? 'hata' : 'basari', mesaj: `${ok} müşteri için hatırlatma ${aktif ? 'açıldı' : 'kapatıldı'}${hatalar.length ? ` — ${hatalar.join('; ')}` : ''}` })
  }

  // ── PDF gor / indir ──
  const pdfGor = async (r) => {
    setIslemSatiri(r.anahtar)
    try {
      const j = await apiCagir({ aksiyon: 'tecilli-pdf-url', clientId: r.clientId, belgeNo: r.belge.belgeNo })
      window.open(j.url, '_blank', 'noopener')
    } catch (e) { setSonuc({ tip: 'hata', mesaj: 'Belge açılamadı: ' + (e?.message || '') }) } finally { setIslemSatiri(null) }
  }
  const pdfIndir = async (r) => {
    setIslemSatiri(r.anahtar)
    try {
      const j = await apiCagir({ aksiyon: 'tecilli-pdf-url', clientId: r.clientId, belgeNo: r.belge.belgeNo })
      const res = await fetch(j.url)
      if (!res.ok) throw new Error('Belge indirilemedi')
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = j.ad || `${r.belge.belgeNo}.pdf`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
    } catch (e) { setSonuc({ tip: 'hata', mesaj: 'Belge indirilemedi: ' + (e?.message || '') }) } finally { setIslemSatiri(null) }
  }

  // ── Gonderim (WhatsApp / e-posta) ──
  const gonder = async (clientId, kanal, belgeNo) => {
    const j = await apiCagir({ aksiyon: 'tecilli-gonder', clientId, kanal, ...(belgeNo ? { belgeNo } : {}) })
    return `${(j.yapilan || []).join(' + ') || kanal} ile ${j.adet} PDF`
  }
  // Tek gonderme simgesi: mukellefin TUM plan PDF'leri tek mesaj akisiyla gider (belgeNo verilmez)
  const gonderGrup = async (g, kanal) => {
    if (islemSatiri) return
    setIslemSatiri('grup:' + g.clientId)
    try {
      const oz = await gonder(g.clientId, kanal)
      setSonuc({ tip: 'basari', mesaj: `${g.ad}: ${oz} gönderildi` })
    } catch (e) { setSonuc({ tip: 'hata', mesaj: 'Gönderilemedi: ' + (e?.message || '') }) } finally { setIslemSatiri(null) }
  }
  const topluGonder = async (kanal) => {
    if (islemSatiri || topluDurum) return
    const secilenler = planGruplari.filter(g => seciliMusteri.has(String(g.clientId)))
    if (!secilenler.length) { setSonuc({ tip: 'hata', mesaj: 'Önce gönderilecek mükellefleri seçin (yalnızca kayıtlı planı olanlar gönderilir).' }); return }
    let ok = 0
    const hatalar = []
    for (let i = 0; i < secilenler.length; i++) {
      const g = secilenler[i]
      setTopluDurum(`Gönderiliyor ${i + 1}/${secilenler.length}: ${g.ad}`)
      try { await gonder(g.clientId, kanal); ok += 1 }
      catch (e) { hatalar.push(`${g.ad}: ${e?.message || 'hata'}`) }
    }
    setTopluDurum('')
    setSeciliMusteri(new Set())
    setSonuc({ tip: hatalar.length ? 'hata' : 'basari', mesaj: `${ok}/${secilenler.length} mükellefin planları ${kanal === 'whatsapp' ? 'WhatsApp' : 'e-posta'} ile gönderildi${hatalar.length ? ` — ${hatalar.join('; ')}` : ''}` })
  }

  // ── Silme: tek simge, mükellefin TÜM planlarini (PDF'ler dahil) kaldirir ──
  const musteriPlanlariSil = async (g) => {
    if (islemSatiri) return
    if (!window.confirm(`"${g.ad}" mükellefine ait ${g.satirlar.length} ödeme planı (PDF'ler dahil) kalıcı olarak silinsin mi?`)) return
    setIslemSatiri('grup:' + g.clientId)
    try {
      await apiCagir({ aksiyon: 'tecilli-plan-sil', clientId: g.clientId })
      await refresh(true)
      setSonuc({ tip: 'basari', mesaj: `${g.ad} — tüm ödeme planları silindi` })
    } catch (e) { setSonuc({ tip: 'hata', mesaj: 'Silinemedi: ' + (e?.message || '') }) } finally { setIslemSatiri(null) }
  }

  const btn = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-40'
  return (
    <div className="space-y-6 pt-9 px-4 md:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2"><FolderOpen className="w-6 h-6 text-amber-400" /> Tecilli Tahsilat Ödeme Planı</h1>
          <p className="text-gray-400 text-sm mt-1">Seçtiğiniz mükelleflerin ödeme planlarını Dijital Vergi Dairesi’nden indirin; planları listeleyin, gönderin, silin ve hatırlatmaları yönetin.</p>
        </div>
        <button onClick={() => { refresh(true); yukleAyarlar() }} className={`${btn} bg-blue-700 hover:bg-blue-600 text-white`}>
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Yenile
        </button>
      </div>

      {sonuc && (
        <div className={`rounded-xl border px-4 py-3 text-sm whitespace-pre-wrap ${sonuc.tip === 'basari' ? 'bg-green-900/30 border-green-600/40 text-green-200' : 'bg-red-900/30 border-red-600/40 text-red-200'}`}>
          <div className="flex items-start justify-between gap-3">
            <span>{sonuc.mesaj}</span>
            <button onClick={() => setSonuc(null)} className="text-gray-400 hover:text-white shrink-0">✕</button>
          </div>
        </div>
      )}

      {tarama && (
        <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 p-4">
          <div className="flex items-center gap-2 text-blue-200 text-sm mb-2 flex-wrap">
            <Loader2 className="w-4 h-4 animate-spin" /> <span>{tarama.mesaj}</span>
            <span className="ml-auto font-bold text-cyan-300 text-base whitespace-nowrap">%{Math.max(0, Math.min(100, Number(tarama.yuzde) || 0))}</span>
            <GecenSure basladi={taramaBasladiRef.current} />
            <button onClick={() => { durdurRef.current = true }} title="Sorgulamayı durdurur — önceki mükelleflerin inen planları kayıtlı kalır, mevcut müşteri tamamlanmaz"
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 hover:bg-red-600 px-3 py-1 text-xs font-semibold text-white transition">
              <Square className="w-3.5 h-3.5" /> Sorgulamayı Durdur
            </button>
          </div>
          <div className="w-full bg-blue-900/50 rounded-full h-2 mb-3">
            <div className="bg-gradient-to-r from-blue-400 to-cyan-400 h-2 rounded-full transition-all" style={{ width: `${Math.max(2, Math.min(100, Number(tarama.yuzde) || 0))}%` }} />
          </div>
          {ozet.length > 0 && <div className="text-xs text-gray-300 space-y-1 max-h-40 overflow-y-auto">{ozet.map((p, i) => <div key={i}>• {p}</div>)}</div>}
        </div>
      )}

      {topluDurum && (
        <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 px-4 py-3 flex items-center gap-2 text-blue-200 text-sm">
          <Loader2 className="w-4 h-4 animate-spin" /> {topluDurum}
        </div>
      )}

      {/* ── TEK LISTE: Mukellefler + odeme planlari + islemler ── */}
      <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 overflow-hidden">
        <div className="px-5 py-4 border-b border-blue-700/30 flex flex-wrap items-center gap-3 justify-between">
          <div>
            <h2 className="text-white font-semibold text-sm">Mükellefler ve Ödeme Planları ({planGruplari.length} mükellef / {planSatirlari.length} plan kayıtlı)</h2>
            <p className="text-gray-500 text-[11px]">Kutucuğu işaretlediğiniz mükellefler için: DVS’ten İndir (“Tecil Dosyalarım”daki tüm plan PDF’leri kartına kaydedilir), hatırlatma aç/kapat ve toplu gönderim. Planı olmayanlar “—” görünür.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => dvsSorgula()} disabled={!!tarama || !seciliMusteri.size} className={`${btn} bg-amber-600 hover:bg-amber-500 text-white`}>
              <Globe className="w-3.5 h-3.5" /> DVS’ten İndir ({seciliMusteri.size})
            </button>
            <button onClick={() => topluGonder('whatsapp')} disabled={!!islemSatiri || !!topluDurum || !seciliPlanSayisi} className={`${btn} bg-green-700 hover:bg-green-600 text-white`}>
              <MessageCircle className="w-3.5 h-3.5" /> WhatsApp ile Gönder ({seciliPlanSayisi})
            </button>
            <button onClick={() => topluGonder('mail')} disabled={!!islemSatiri || !!topluDurum || !seciliPlanSayisi} className={`${btn} bg-indigo-700 hover:bg-indigo-600 text-white`}>
              <Mail className="w-3.5 h-3.5" /> E-posta ile Gönder ({seciliPlanSayisi})
            </button>
            <button onClick={() => hatirlatmaDegistir([...seciliMusteri], true)} disabled={!!islemSatiri || !seciliMusteri.size} className={`${btn} bg-green-800 hover:bg-green-700 text-white`}>
              <Bell className="w-3.5 h-3.5" /> Hatırlatma Aç ({seciliMusteri.size})
            </button>
            <button onClick={() => hatirlatmaDegistir([...seciliMusteri], false)} disabled={!!islemSatiri || !seciliMusteri.size} className={`${btn} bg-gray-700 hover:bg-gray-600 text-white`}>
              <BellOff className="w-3.5 h-3.5" /> Kapat ({seciliMusteri.size})
            </button>
          </div>
        </div>
        <div className="px-5 py-3 flex flex-wrap items-center gap-2 border-b border-blue-700/20">
          <div className="relative flex-1 min-w-52">
            <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={aramaSecim} onChange={e => setAramaSecim(e.target.value)} placeholder="Ünvan / VKN / belge no / vergi dairesi ara…"
              className="w-full bg-blue-900/40 border border-blue-700/40 rounded-lg pl-9 pr-3 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500" />
          </div>
          <select value={filtrePlanDurumu} onChange={e => setFiltrePlanDurumu(e.target.value)} title="Ödeme planı durumuna göre filtrele"
            className="bg-blue-900/40 border border-blue-700/40 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-blue-500">
            <option value="hepsi">Ödeme planı: Tümü</option>
            <option value="var">Ödeme planı: Var</option>
            <option value="yok">Ödeme planı: Yok</option>
          </select>
          <button onClick={() => tumMusteriSec(true)} className={`${btn} text-blue-300 hover:bg-blue-800/40`}><CheckSquare className="w-3.5 h-3.5" /> Tümünü Seç</button>
          <button onClick={() => tumMusteriSec(false)} className={`${btn} text-gray-400 hover:bg-blue-800/40`}><Square className="w-3.5 h-3.5" /> Temizle</button>
          <span className="text-gray-500 text-xs">{filtrelimusteriler.length} mükellef</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] text-gray-500 uppercase">
                <th className="px-5 py-2 w-10"></th>
                <th className="px-2 py-2">Mükellef</th>
                <th className="px-2 py-2">Vergi Dairesi</th>
                <th className="px-2 py-2">Belge No</th>
                <th className="px-2 py-2 text-right">Plan</th>
                <th className="px-2 py-2 text-right">Taksit</th>
                <th className="px-2 py-2 text-right">Toplam</th>
                <th className="px-2 py-2">Sonraki Taksit</th>
                <th className="px-2 py-2 text-center">Hatırlatma</th>
                <th className="px-2 py-2 text-right">İşlemler</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-700/20">
              {filtrelimusteriler.slice(0, 150).map(c => {
                const secili = seciliMusteri.has(String(c.id))
                const g = planGrubuById.get(String(c.id))
                const mesgul = islemSatiri === 'grup:' + c.id
                const vd = g ? [...new Set(g.satirlar.map(r => r.belge.vergiDairesi).filter(Boolean))].join(', ') : ''
                // Taksit sayilari plan bazinda ve sirayla gosterilir (ornek: "36 / 12") - toplanmaz
                const taksitYazisi = g ? g.satirlar.map(r => Number(r.belge.taksitSayisi) || (r.belge.taksitler || []).length || '?').join(' / ') : ''
                const tutarToplam = g ? g.satirlar.reduce((s, r) => s + (Number(r.belge.toplamTutar) || 0), 0) : 0
                const st = g ? g.satirlar.map(r => sonrakiTaksit(r.belge)).filter(Boolean).sort((a, b) => String(a.vadeIso).localeCompare(String(b.vadeIso)))[0] : null
                const pdfliPlanVar = g ? g.satirlar.some(r => r.belge.pdfYol || r.belge.pdfAd) : false
                return (
                  <tr key={c.id} className={`hover:bg-blue-800/20 ${secili ? 'bg-blue-800/20' : ''}`}>
                    <td className="px-5 py-2">
                      <button onClick={() => toggleMusteri(c.id)} className="text-blue-300">
                        {secili ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-gray-500" />}
                      </button>
                    </td>
                    <td className="px-2 py-2 text-white">
                      <button onClick={() => toggleMusteri(c.id)} className="text-left whitespace-nowrap" title={unvan(c)}>
                        {kisaUnvan(c)}
                        <span className={`ml-1.5 inline-block w-1.5 h-1.5 rounded-full align-middle ${c.dvsUsername ? 'bg-green-400' : 'bg-gray-600'}`} title={c.dvsUsername ? 'DVS bilgisi var — sorgu yapılabilir' : 'DVS bilgisi yok — kartına kullanıcı kodu/şifre girin'} />
                      </button>
                    </td>
                    <td className="px-2 py-2 text-gray-400 text-xs whitespace-nowrap">{vd || <span className="text-gray-600">—</span>}</td>
                    <td className="px-2 py-2 text-gray-300 font-mono text-xs whitespace-nowrap">
                      {g ? g.satirlar.map(r => <div key={r.anahtar}>{r.belge.belgeNo}</div>) : <span className="text-gray-600">—</span>}
                    </td>
                    <td className="px-2 py-2 text-gray-300 text-right">{g ? g.satirlar.length : <span className="text-gray-600">—</span>}</td>
                    <td className="px-2 py-2 text-gray-300 text-right whitespace-nowrap">{g ? (taksitYazisi || '—') : <span className="text-gray-600">—</span>}</td>
                    <td className="px-2 py-2 text-gray-200 text-right whitespace-nowrap">{g ? `${paraTl(tutarToplam)} ₺` : <span className="text-gray-600">—</span>}</td>
                    <td className="px-2 py-2 text-xs whitespace-nowrap">
                      {g ? (st ? <span className="text-yellow-300">{st.vade} · {paraTl(st.tutar)} ₺</span> : <span className="text-green-400">Tüm taksitler ödendi</span>) : <span className="text-gray-600">—</span>}
                    </td>
                    <td className="px-2 py-2 text-center">
                      <button onClick={() => hatirlatmaDegistir([c.id], !hatirlatmaAcik(c))} disabled={!!islemSatiri}
                        title={`Tecilli taksit hatırlatması: ${hatirlatmaAcik(c) ? 'açık' : 'kapalı'} — değiştirmek için tıklayın`}
                        className={`p-1.5 rounded-lg transition ${hatirlatmaAcik(c) ? 'bg-green-500/20 text-green-400 hover:bg-green-500/30' : 'bg-gray-500/10 text-gray-500 hover:bg-gray-500/20'}`}>
                        {islemSatiri === 'hatirlatma-toplu' ? <Loader2 className="w-4 h-4 animate-spin" /> : hatirlatmaAcik(c) ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                      </button>
                    </td>
                    <td className="px-2 py-2">
                      {g ? (
                        <div className="flex items-center justify-end gap-1 flex-wrap">
                          {/* Her plan icin ayri gor + indir simgesi */}
                          {g.satirlar.map(rr => {
                            const pdfVar = !!(rr.belge.pdfYol || rr.belge.pdfAd)
                            const mesgulMu = islemSatiri === rr.anahtar
                            return (
                              <span key={rr.anahtar} className="contents">
                                <button onClick={() => pdfGor(rr)} disabled={!pdfVar || mesgulMu} title={`Görüntüle: ${rr.belge.belgeNo}${pdfVar ? '' : ' (PDF yok — yeniden indirin)'}`}
                                  className="p-1.5 rounded-lg bg-blue-500/20 text-blue-400 hover:bg-blue-500/30 disabled:opacity-25">
                                  {mesgulMu ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
                                </button>
                                <button onClick={() => pdfIndir(rr)} disabled={!pdfVar || mesgulMu} title={`İndir: ${rr.belge.belgeNo}${pdfVar ? '' : ' (PDF yok — yeniden indirin)'}`}
                                  className="p-1.5 rounded-lg bg-cyan-500/20 text-cyan-400 hover:bg-cyan-500/30 disabled:opacity-25"><Download className="w-4 h-4" /></button>
                              </span>
                            )
                          })}
                          {/* Tek gonderme (WhatsApp, tum planlar) + tek silme (tum planlar) */}
                          <button onClick={() => gonderGrup(g, 'whatsapp')} disabled={!pdfliPlanVar || mesgul} title="WhatsApp ile gönder (tüm plan PDF'leri)"
                            className="p-1.5 rounded-lg bg-green-500/20 text-green-400 hover:bg-green-500/30 disabled:opacity-25">
                            {mesgul ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageCircle className="w-4 h-4" />}
                          </button>
                          <button onClick={() => musteriPlanlariSil(g)} disabled={mesgul} title="Bu mükellefin tüm planlarını ve PDF'lerini sil"
                            className="p-1.5 rounded-lg bg-red-500/20 text-red-400 hover:bg-red-500/30 disabled:opacity-25"><Trash2 className="w-4 h-4" /></button>
                        </div>
                      ) : <span className="text-gray-600 text-xs block text-right">—</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {filtrelimusteriler.length > 150 && <p className="px-5 py-2 text-[11px] text-gray-500">İlk 150 kayıt gösteriliyor — aramayla veya “Ödeme planı” filtresiyle daraltın. (“Tümünü Seç” filtreyi uygular.)</p>}
          {filtrelimusteriler.length === 0 && <p className="px-5 py-6 text-center text-gray-500 text-sm">{loading ? 'Müşteriler yükleniyor…' : 'Filtreyle eşleşen mükellef yok.'}</p>}
        </div>
      </div>
    </div>
  )
}
