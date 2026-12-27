import { useEffect, useMemo, useState } from 'react'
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

// VPS isini 'bitti'/'hata' olana kadar kulekle bekler.
async function vpsIsBekle(isId, { ilerleme, sureMs = 12 * 60 * 1000 } = {}) {
  const baslangic = Date.now()
  let ardisikHata = 0
  while (Date.now() - baslangic < sureMs) {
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

const paraTl = (n) => Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const unvan = (c) => c.company || c.name || c.shortName || `#${c.id}`
const aktifMi = (c) => !(c.status === 'inactive' || (c.closeDate && String(c.closeDate).trim()) || devirGidenTarihi(c))
// Plandaki ilk odenmemis taksit (liste sutunu icin)
const sonrakiTaksit = (b) => {
  const bugun = new Date(); bugun.setHours(0, 0, 0, 0)
  const t = (Array.isArray(b?.taksitler) ? b.taksitler : [])
    .filter(x => x && x.odenen !== true && new Date(String(x.vade || '') + 'T00:00:00') >= bugun)
    .sort((a, x) => String(a.vade).localeCompare(String(x.vade)))[0]
  if (!t) return null
  return { no: t.no, vade: formatDateTR(t.vade), tutar: Number(t.toplam ?? t.tutar ?? 0) }
}

export default function TecilliOdemePlani() {
  const { clients, loading, refresh } = useClients()
  const [ayarlar, setAyarlar] = useState({})
  const [aramaSecim, setAramaSecim] = useState('')
  const [aramaPlan, setAramaPlan] = useState('')
  const [seciliMusteri, setSeciliMusteri] = useState(() => new Set())
  const [seciliBelge, setSeciliBelge] = useState(() => new Set())
  const [tarama, setTarama] = useState(null) // { mesaj, yuzde }
  const [ozet, setOzet] = useState([])
  const [islemSatiri, setIslemSatiri] = useState(null) // gonderim/silme anahteri
  const [topluDurum, setTopluDurum] = useState('')
  const [sonuc, setSonuc] = useState(null)

  const yukleAyarlar = async () => {
    try { const j = await apiCagir(null, '/api/hatirlatma-cron'); setAyarlar(j.musteriAyarlar || {}) } catch { /* rozetler bos kalir */ }
  }
  useEffect(() => { yukleAyarlar() }, [])

  const hatirlatmaAcik = (c) => ayarlar?.[String(c.id)]?.tecilli === true && c.tecilliTahsilat !== false

  // ── Musteri secim listesi ──
  const adayMusteriler = useMemo(() => clients.filter(aktifMi).sort((a, b) => unvan(a).localeCompare(unvan(b), 'tr')), [clients])
  const filtrelimusteriler = useMemo(() => {
    const q = aramaSecim.trim().toLocaleLowerCase('tr')
    if (!q) return adayMusteriler
    return adayMusteriler.filter(c => `${unvan(c)} ${c.vkn || ''} ${c.tc || ''}`.toLocaleLowerCase('tr').includes(q))
  }, [adayMusteriler, aramaSecim])

  // ── Kayitli plan satirlari (belge bazinda) ──
  const planSatirlari = useMemo(() => clients
    .flatMap(c => (Array.isArray(c.tecilliPlan) ? c.tecilliPlan : [])
      .map(b => ({ anahtar: `${c.id}||${b?.belgeNo || ''}`, clientId: c.id, ad: unvan(c), belge: b })))
    .filter(r => r.belge?.belgeNo)
    .sort((a, b) => a.ad.localeCompare(b.ad, 'tr') || String(a.belge.belgeNo).localeCompare(String(b.belge.belgeNo))), [clients])
  const filtreplanSatirlari = useMemo(() => {
    const q = aramaPlan.trim().toLocaleLowerCase('tr')
    if (!q) return planSatirlari
    return planSatirlari.filter(r => `${r.ad} ${r.belge.belgeNo} ${r.belge.vergiDairesi || ''}`.toLocaleLowerCase('tr').includes(q))
  }, [planSatirlari, aramaPlan])

  const toggleMusteri = (id) => setSeciliMusteri(prev => {
    const s = new Set(prev); const k = String(id)
    if (s.has(k)) s.delete(k); else s.add(k)
    return s
  })
  const tumMusteriSec = (ac) => setSeciliMusteri(ac ? new Set(filtrelimusteriler.map(c => String(c.id))) : new Set())
  const toggleBelge = (anahtar) => setSeciliBelge(prev => {
    const s = new Set(prev)
    if (s.has(anahtar)) s.delete(anahtar); else s.add(anahtar)
    return s
  })
  const tumBelgeSec = (ac) => setSeciliBelge(ac ? new Set(filtreplanSatirlari.map(r => r.anahtar)) : new Set())

  // ── DVS otomatik sorgu (secili musteriler, sirali) ──
  const dvsSorgula = async () => {
    if (tarama) return
    const hedefler = [...seciliMusteri]
    if (!hedefler.length) { setSonuc({ tip: 'hata', mesaj: 'Önce sorgulanacak müşterileri seçin.' }); return }
    setOzet([])
    const parcalar = []
    setTarama({ mesaj: 'Başlatılıyor…', yuzde: 0 })
    for (let i = 0; i < hedefler.length; i++) {
      const cid = hedefler[i]
      const c = clients.find(x => String(x.id) === String(cid))
      const ad = c ? unvan(c) : `#${cid}`
      if (!c?.dvsUsername) { parcalar.push(`${ad}: DVS kullanıcı bilgisi yok — atlandı`); setOzet([...parcalar]); continue }
      try {
        setTarama({ mesaj: `${ad}: Dijital Vergi Dairesi’ne giriliyor…`, yuzde: Math.round((i / hedefler.length) * 100) })
        const basla = await yardimciIstek('/is', { method: 'POST', body: JSON.stringify({ is: 'dvs-tecil-odeme-plani', asenkron: true, clientId: Number(cid) }) })
        if (!basla.isId) throw new Error('VPS işlem numarası döndürmedi.')
        const sonucIs = await vpsIsBekle(basla.isId, {
          ilerleme: (s) => setTarama({
            mesaj: `${ad}: ${s.adim === 'odeme-plani-indiriliyor' ? `ödeme planı indiriliyor (${s.ek?.sira || '?'}/${s.ek?.toplam || '?'})` : s.adim === 'tecil-dosyalari-aciliyor' ? 'tecil dosyaları listeleniyor' : (s.adim || 'işleniyor')}`,
            yuzde: Math.round(((i + (Number(s.yuzde) || 0) / 100) / hedefler.length) * 100)
          })
        })
        const dosyalar = sonucIs.dosyalar || []
        if (!dosyalar.length) { parcalar.push(`${ad}: indirilebilir ödeme planı bulunamadı${sonucIs.uyari ? ` (${sonucIs.uyari})` : ''}`); setOzet([...parcalar]); continue }
        const kayitlar = []
        const cozulemeyen = []
        for (const d of dosyalar) {
          try {
            setTarama({ mesaj: `${ad}: ${d.dosyaNo || d.ad || 'PDF'} ayrıştırılıyor…` })
            const file = new File([base64Bytes(d.base64)], d.ad || `${d.dosyaNo || 'tecil-odeme-plani'}.pdf`, { type: 'application/pdf' })
            const belgeler = await tecilliPlanPdfOku(file)
            kayitlar.push({ clientId: Number(cid), belgeler, pdf: { ad: d.ad || `${d.dosyaNo || 'tecil'}.pdf`, base64: d.base64 } })
          } catch { cozulemeyen.push(d.dosyaNo || d.ad || 'PDF') }
        }
        if (!kayitlar.length) { parcalar.push(`${ad}: PDF içerikleri çözülemedi (${cozulemeyen.join(', ')})`); setOzet([...parcalar]); continue }
        const j = await apiCagir({ aksiyon: 'tecilli-plan-kaydet', kayitlar })
        const oz = (j.sonuclar || []).map(s => `${s.belgeAdedi} belge / ${s.taksitAdedi} taksit + PDF`).join('; ')
        parcalar.push(`${ad}: ${oz || 'kaydedildi'}${j.hatalar?.length ? ` — uyarı: ${j.hatalar.join('; ')}` : ''}${cozulemeyen.length ? ` (${cozulemeyen.length} PDF çözülemedi)` : ''}`)
      } catch (e) {
        parcalar.push(`${ad}: ${e?.message || 'sorgu başarısız'}`)
      }
      setOzet([...parcalar])
    }
    setTarama(null)
    await refresh(true)
    const hataVar = parcalar.some(p => /başarısız|bulunamadı|çözülemedi|yok|uyarı/i.test(p))
    setSonuc({ tip: hataVar ? 'hata' : 'basari', mesaj: parcalar.join(' • ') || 'Tamamlandı' })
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
      } catch (e) { hatalar.push(`${c ? unvan(c) : '#' + cid}: ${e?.message || 'hata'}`) }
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
  const satirGonder = async (r, kanal) => {
    if (islemSatiri) return
    setIslemSatiri(r.anahtar)
    try {
      const oz = await gonder(r.clientId, kanal, r.belge.belgeNo)
      setSonuc({ tip: 'basari', mesaj: `${r.ad} — ${r.belge.belgeNo}: ${oz} gönderildi` })
    } catch (e) { setSonuc({ tip: 'hata', mesaj: 'Gönderilemedi: ' + (e?.message || '') }) } finally { setIslemSatiri(null) }
  }
  const topluGonder = async (kanal) => {
    if (islemSatiri || topluDurum) return
    if (!seciliBelge.size) { setSonuc({ tip: 'hata', mesaj: 'Önce gönderilecek planları seçin.' }); return }
    const secilenler = planSatirlari.filter(r => seciliBelge.has(r.anahtar))
    let ok = 0
    const hatalar = []
    for (let i = 0; i < secilenler.length; i++) {
      const r = secilenler[i]
      setTopluDurum(`Gönderiliyor ${i + 1}/${secilenler.length}: ${r.ad} — ${r.belge.belgeNo}`)
      try { await gonder(r.clientId, kanal, r.belge.belgeNo); ok += 1 }
      catch (e) { hatalar.push(`${r.ad}: ${e?.message || 'hata'}`) }
    }
    setTopluDurum('')
    setSeciliBelge(new Set())
    setSonuc({ tip: hatalar.length ? 'hata' : 'basari', mesaj: `${ok}/${secilenler.length} ödeme planı ${kanal === 'whatsapp' ? 'WhatsApp' : 'e-posta'} ile gönderildi${hatalar.length ? ` — ${hatalar.join('; ')}` : ''}` })
  }

  // ── Silme ──
  const belgeSil = async (r) => {
    if (islemSatiri) return
    if (!window.confirm(`"${r.ad}" — ${r.belge.belgeNo} numaralı ödeme planı (PDF dahil) kalıcı olarak silinsin mi?`)) return
    setIslemSatiri(r.anahtar)
    try {
      await apiCagir({ aksiyon: 'tecilli-plan-sil', clientId: r.clientId, belgeNo: r.belge.belgeNo })
      setSeciliBelge(prev => { const s = new Set(prev); s.delete(r.anahtar); return s })
      await refresh(true)
      setSonuc({ tip: 'basari', mesaj: `${r.ad} — ${r.belge.belgeNo} silindi` })
    } catch (e) { setSonuc({ tip: 'hata', mesaj: 'Silinemedi: ' + (e?.message || '') }) } finally { setIslemSatiri(null) }
  }

  const btn = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition disabled:opacity-40'
  return (
    <div className="space-y-6 pt-9">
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
          <div className="flex items-center gap-2 text-blue-200 text-sm mb-2">
            <Loader2 className="w-4 h-4 animate-spin" /> {tarama.mesaj}
          </div>
          <div className="w-full bg-blue-900/50 rounded-full h-2 mb-3">
            <div className="bg-gradient-to-r from-blue-400 to-cyan-400 h-2 rounded-full transition-all" style={{ width: `${tarama.yuzde || 5}%` }} />
          </div>
          {ozet.length > 0 && <div className="text-xs text-gray-300 space-y-1 max-h-40 overflow-y-auto">{ozet.map((p, i) => <div key={i}>• {p}</div>)}</div>}
        </div>
      )}

      {topluDurum && (
        <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 px-4 py-3 flex items-center gap-2 text-blue-200 text-sm">
          <Loader2 className="w-4 h-4 animate-spin" /> {topluDurum}
        </div>
      )}

      {/* ── MUSTERI SECIMI + DVS SORGU ── */}
      <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 overflow-hidden">
        <div className="px-5 py-4 border-b border-blue-700/30 flex flex-wrap items-center gap-3 justify-between">
          <div>
            <h2 className="text-white font-semibold text-sm">Mükellef Seçimi ve Dijital Vergi Dairesi Sorgusu</h2>
            <p className="text-gray-500 text-[11px]">Sorgu, seçili mükellefin DVS bilgileriyle yapılır ve “Tecil Dosyalarım”daki TÜM plan PDF’lerini kartına kaydeder.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => dvsSorgula()} disabled={!!tarama || !seciliMusteri.size} className={`${btn} bg-amber-600 hover:bg-amber-500 text-white`}>
              <Globe className="w-3.5 h-3.5" /> DVS’ten İndir ({seciliMusteri.size})
            </button>
            <button onClick={() => hatirlatmaDegistir([...seciliMusteri], true)} disabled={!!islemSatiri || !seciliMusteri.size} className={`${btn} bg-green-700 hover:bg-green-600 text-white`}>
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
            <input value={aramaSecim} onChange={e => setAramaSecim(e.target.value)} placeholder="Ünvan / VKN ara…"
              className="w-full bg-blue-900/40 border border-blue-700/40 rounded-lg pl-9 pr-3 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500" />
          </div>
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
                <th className="px-2 py-2">VKN / TCKN</th>
                <th className="px-2 py-2">DVS</th>
                <th className="px-2 py-2">Kayıtlı Plan</th>
                <th className="px-2 py-2">Hatırlatma</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blue-700/20">
              {filtrelimusteriler.slice(0, 150).map(c => {
                const secili = seciliMusteri.has(String(c.id))
                const planSayi = (Array.isArray(c.tecilliPlan) ? c.tecilliPlan : []).length
                return (
                  <tr key={c.id} className={`hover:bg-blue-800/20 ${secili ? 'bg-blue-800/20' : ''}`}>
                    <td className="px-5 py-2">
                      <button onClick={() => toggleMusteri(c.id)} className="text-blue-300">
                        {secili ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-gray-500" />}
                      </button>
                    </td>
                    <td className="px-2 py-2 text-white">
                      <button onClick={() => toggleMusteri(c.id)} className="text-left">{unvan(c)}</button>
                    </td>
                    <td className="px-2 py-2 text-gray-400 font-mono text-xs">{c.vkn || c.tc || '—'}</td>
                    <td className="px-2 py-2">
                      {c.dvsUsername
                        ? <span className="text-[10px] px-2 py-0.5 rounded-full bg-green-500/10 border border-green-500/30 text-green-300">Var</span>
                        : <span className="text-[10px] px-2 py-0.5 rounded-full bg-gray-500/10 border border-gray-500/30 text-gray-400" title="Kartına DVS kullanıcı kodu/şifresi girilmemiş">Yok</span>}
                    </td>
                    <td className="px-2 py-2">
                      {planSayi > 0
                        ? <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-300">{planSayi} belge</span>
                        : <span className="text-gray-600 text-xs">—</span>}
                    </td>
                    <td className="px-2 py-2">
                      <button onClick={() => hatirlatmaDegistir([c.id], !hatirlatmaAcik(c))} disabled={!!islemSatiri} title="Tecilli taksit hatırlatmasını aç/kapat"
                        className={`text-[10px] px-2 py-0.5 rounded-full border transition ${hatirlatmaAcik(c) ? 'bg-green-500/10 border-green-500/30 text-green-300 hover:bg-green-500/20' : 'bg-gray-500/10 border-gray-500/30 text-gray-400 hover:bg-gray-500/20'}`}>
                        {islemSatiri === 'hatirlatma-toplu' ? '…' : hatirlatmaAcik(c) ? 'Açık' : 'Kapalı'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {filtrelimusteriler.length > 150 && <p className="px-5 py-2 text-[11px] text-gray-500">İlk 150 kayıt gösteriliyor — aramayla daraltın. (“Tümünü Seç” filtreyi uygular.)</p>}
          {filtrelimusteriler.length === 0 && <p className="px-5 py-6 text-center text-gray-500 text-sm">{loading ? 'Müşteriler yükleniyor…' : 'Listelenecek aktif mükellef yok.'}</p>}
        </div>
      </div>

      {/* ── KAYITLI ODEME PLANLARI ── */}
      <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 overflow-hidden">
        <div className="px-5 py-4 border-b border-blue-700/30 flex flex-wrap items-center gap-3 justify-between">
          <div>
            <h2 className="text-white font-semibold text-sm">Kayıtlı Ödeme Planları ({planSatirlari.length})</h2>
            <p className="text-gray-500 text-[11px]">İndirilen planlar; PDF olarak görüntülenebilir, indirilebilir, WhatsApp/e-posta ile gönderilebilir ve silinebilir.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => topluGonder('whatsapp')} disabled={!!islemSatiri || !!topluDurum || !seciliBelge.size} className={`${btn} bg-green-700 hover:bg-green-600 text-white`}>
              <MessageCircle className="w-3.5 h-3.5" /> WhatsApp ile Gönder ({seciliBelge.size})
            </button>
            <button onClick={() => topluGonder('mail')} disabled={!!islemSatiri || !!topluDurum || !seciliBelge.size} className={`${btn} bg-indigo-700 hover:bg-indigo-600 text-white`}>
              <Mail className="w-3.5 h-3.5" /> E-posta ile Gönder ({seciliBelge.size})
            </button>
          </div>
        </div>
        <div className="px-5 py-3 flex flex-wrap items-center gap-2 border-b border-blue-700/20">
          <div className="relative flex-1 min-w-52">
            <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={aramaPlan} onChange={e => setAramaPlan(e.target.value)} placeholder="Mükellef / belge no / vergi dairesi ara…"
              className="w-full bg-blue-900/40 border border-blue-700/40 rounded-lg pl-9 pr-3 py-1.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500" />
          </div>
          <button onClick={() => tumBelgeSec(true)} className={`${btn} text-blue-300 hover:bg-blue-800/40`}><CheckSquare className="w-3.5 h-3.5" /> Tümünü Seç</button>
          <button onClick={() => tumBelgeSec(false)} className={`${btn} text-gray-400 hover:bg-blue-800/40`}><Square className="w-3.5 h-3.5" /> Temizle</button>
        </div>
        {filtreplanSatirlari.length === 0 ? (
          <p className="px-5 py-8 text-center text-gray-500 text-sm">Kayıtlı ödeme planı yok — yukarıdan mükellef seçip “DVS’ten İndir” ile planları çekin.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] text-gray-500 uppercase">
                  <th className="px-5 py-2 w-10"></th>
                  <th className="px-2 py-2">Mükellef</th>
                  <th className="px-2 py-2">Vergi Dairesi</th>
                  <th className="px-2 py-2">Belge No</th>
                  <th className="px-2 py-2 text-right">Taksit</th>
                  <th className="px-2 py-2 text-right">Toplam</th>
                  <th className="px-2 py-2">Sonraki Taksit</th>
                  <th className="px-2 py-2">PDF</th>
                  <th className="px-2 py-2 text-right">İşlemler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-700/20">
                {filtreplanSatirlari.map(r => {
                  const b = r.belge
                  const st = sonrakiTaksit(b)
                  const gonderilebilir = !!(b.pdfYol || b.pdfAd)
                  const mesgul = islemSatiri === r.anahtar
                  return (
                    <tr key={r.anahtar}
                      onClick={() => gonderilebilir && pdfGor(r)}
                      title={gonderilebilir ? 'PDF\'i açmak için satıra tıklayın' : 'Saklanmış PDF yok — yeniden indirin'}
                      className={`cursor-pointer hover:bg-blue-800/20 ${seciliBelge.has(r.anahtar) ? 'bg-blue-800/20' : ''}`}>
                      <td className="px-5 py-2" onClick={e => e.stopPropagation()}>
                        <button onClick={() => toggleBelge(r.anahtar)} className="text-blue-300">
                          {seciliBelge.has(r.anahtar) ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-gray-500" />}
                        </button>
                      </td>
                      <td className="px-2 py-2 text-white whitespace-nowrap">{r.ad}</td>
                      <td className="px-2 py-2 text-gray-400 text-xs whitespace-nowrap">{b.vergiDairesi || '—'}</td>
                      <td className="px-2 py-2 text-gray-300 font-mono text-xs whitespace-nowrap">{b.belgeNo}</td>
                      <td className="px-2 py-2 text-gray-300 text-right">{b.taksitSayisi || (b.taksitler || []).length || '—'}</td>
                      <td className="px-2 py-2 text-gray-200 text-right whitespace-nowrap">{paraTl(b.toplamTutar)} ₺</td>
                      <td className="px-2 py-2 text-xs whitespace-nowrap">
                        {st ? <span className="text-yellow-300">{st.no}. taksit · {st.vade} · {paraTl(st.tutar)} ₺</span> : <span className="text-green-400">Tüm taksitler ödendi</span>}
                      </td>
                      <td className="px-2 py-2">
                        {gonderilebilir
                          ? <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-300">Var</span>
                          : <span className="text-[10px] px-2 py-0.5 rounded-full bg-gray-500/10 border border-gray-500/30 text-gray-400" title="Bu belge için saklanmış PDF yok (eski kayıt) — yeniden indirin">Yok</span>}
                      </td>
                      <td className="px-2 py-2" onClick={e => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {mesgul && <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-300" />}
                          <button onClick={() => pdfGor(r)} disabled={!gonderilebilir || mesgul} title="PDF'i yeni sekmede aç" className="inline-flex items-center gap-1 rounded-lg bg-blue-700/60 hover:bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-30"><Eye className="w-3 h-3" /> Görüntüle</button>
                          <button onClick={() => pdfIndir(r)} disabled={!gonderilebilir || mesgul} title="PDF'i indir" className="inline-flex items-center gap-1 rounded-lg bg-blue-700/60 hover:bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-30"><Download className="w-3 h-3" /> İndir</button>
                          <button onClick={() => satirGonder(r, 'whatsapp')} disabled={!gonderilebilir || mesgul} title="Ödeme planı PDF'ini WhatsApp ile gönder" className="inline-flex items-center gap-1 rounded-lg bg-green-700 hover:bg-green-600 px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-30"><MessageCircle className="w-3 h-3" /> WhatsApp</button>
                          <button onClick={() => satirGonder(r, 'mail')} disabled={!gonderilebilir || mesgul} title="Ödeme planı PDF'ini e-posta ile gönder" className="inline-flex items-center gap-1 rounded-lg bg-indigo-700 hover:bg-indigo-600 px-2 py-1 text-[11px] font-semibold text-white disabled:opacity-30"><Mail className="w-3 h-3" /> E-posta</button>
                          <button onClick={() => belgeSil(r)} disabled={mesgul} title="Planı ve PDF'ini sil" className="inline-flex items-center gap-1 rounded-lg bg-red-800/70 hover:bg-red-700 px-2 py-1 text-[11px] font-semibold text-red-100 disabled:opacity-30"><Trash2 className="w-3 h-3" /> Sil</button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
