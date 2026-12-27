import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Zap, Power, Play, RotateCcw, Save, Eye, EyeOff, Info, Loader2, Send, Trash2,
  CheckSquare, Square, Search, RefreshCw, CheckCircle, XCircle, Clock, AlertTriangle, MessageCircle
} from 'lucide-react'
import { supabase } from '../lib/supabase'

// 2.8.484: Duyuru Merkezi > Otomatik Mesaj
// Aylik beyan takibindeki mukellefiyetlere gore, son odeme gununden BIR GUN
// ONCE secili musterilere odeme hatirlatmasi gonderir:
//   KDV (28), KDV2 (25), aylik Muhtasar (26), Poset (25), Gecici Vergi (17),
//   SGK Sigorta Primi (ay sonu), musteri kartinda BAGKUR=Var ise BAGKUR Primi
//   ve kartinda plani kayitliysa Tecilli Tahsilat taksitleri (vade gununden
//   1 gun once; ayni gun gelen kalemler tek mesajda birlesir).
// Ayar + gonderim kaydi + otomatik calistirma sunucudadir (functions/api/_duyuru-otomatik.js);
// VPS yardimcisi her dakika /api/hatirlatma-cron?calistir=1 tetikler.

async function apiCagir(govde = null) {
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  if (!token) throw new Error('Oturum gerekli')
  const r = await fetch('/api/duyuru-otomatik', {
    method: govde ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    ...(govde ? { body: JSON.stringify(govde) } : {}),
    cache: 'no-store'
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || j?.ok === false) throw new Error(j?.error || `Sunucu hatası (${r.status})`)
  return j
}

const seciliIsaretle = (veri, id, secili) => {
  const idStr = String(id)
  const mevcut = new Set((veri?.ayar?.secili || []).map(String))
  if (secili) mevcut.add(idStr)
  else mevcut.delete(idStr)
  const yeniSecili = [...mevcut].map(Number).filter(n => Number.isSafeInteger(n) && n > 0)
  return {
    ...veri,
    ayar: { ...veri.ayar, secili: yeniSecili },
    gruplar: veri.gruplar.map(g => ({
      ...g,
      musteriler: g.musteriler.map(m => (String(m.id) === idStr ? { ...m, secili } : m))
    })),
    tecilliPlanlari: (veri.tecilliPlanlari || []).map(t => (String(t.clientId) === idStr ? { ...t, secili } : t))
  }
}

const paraTl = (n) => Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export default function OtomatikMesajSekmesi() {
  const [veri, setVeri] = useState(null)
  const [yukleniyor, setYukleniyor] = useState(true)
  const [hata, setHata] = useState('')
  const [islem, setIslem] = useState('') // 'ayar' | 'gonder' | 'imza' | 'sifirla'
  const [sonuc, setSonuc] = useState(null)
  const [arama, setArama] = useState('')
  const [onizleme, setOnizleme] = useState(null) // `${clientId}|${sonGun}`
  const [gecmisOnizleme, setGecmisOnizleme] = useState(null) // whatsapp_logs id
  const [silinenId, setSilinenId] = useState(null) // siliniyor olan whatsapp_logs id
  const [tecilliGenis, setTecilliGenis] = useState(null) // acik olan tecilli plan clientId
  const [imza, setImza] = useState('')
  const [saat, setSaat] = useState('09:00')
  const kayitZamanlayiciRef = useRef(null)
  const veriRef = useRef(null)
  veriRef.current = veri

  const yukle = useCallback(async (ilk = false) => {
    if (ilk) setYukleniyor(true)
    try {
      const j = await apiCagir()
      setVeri(j)
      if (ilk) {
        setImza(j?.ayar?.imza || '')
        setSaat(j?.ayar?.gonderimSaati || '09:00')
      }
      setHata('')
    } catch (e) {
      setHata(e?.message || 'Otomatik mesaj ayarları yüklenemedi')
    } finally {
      if (ilk) setYukleniyor(false)
    }
  }, [])

  useEffect(() => { yukle(true) }, [yukle])
  useEffect(() => () => { if (kayitZamanlayiciRef.current) clearTimeout(kayitZamanlayiciRef.current) }, [])

  const ayarKaydet = async (govde, islemAdi = 'ayar') => {
    setIslem(islemAdi)
    try {
      const j = await apiCagir({ aksiyon: 'ayar', ...govde })
      setVeri(prev => (prev ? { ...prev, ayar: { ...prev.ayar, ...(j?.ayar || {}) } } : prev))
      setHata('')
      return true
    } catch (e) {
      setHata(e?.message || 'Ayar kaydedilemedi')
      return false
    } finally {
      setIslem('')
    }
  }

  const aktifDegistir = async () => {
    const yeni = !veri?.ayar?.aktif
    const eski = veri?.ayar?.aktif
    setVeri(prev => (prev ? { ...prev, ayar: { ...prev.ayar, aktif: yeni } } : prev))
    const ok = await ayarKaydet({ aktif: yeni })
    if (!ok) setVeri(prev => (prev ? { ...prev, ayar: { ...prev.ayar, aktif: eski } } : prev))
  }

  // Secim degisince ekranda hemen guncelle, kisa gecikmeyle sunucuya kaydet
  const secimDegistir = (id, secili) => {
    setVeri(prev => (prev ? seciliIsaretle(prev, id, secili) : prev))
    if (kayitZamanlayiciRef.current) clearTimeout(kayitZamanlayiciRef.current)
    kayitZamanlayiciRef.current = setTimeout(async () => {
      const seciliListe = veriRef.current?.ayar?.secili || []
      try {
        await apiCagir({ aksiyon: 'ayar', secili: seciliListe })
        setHata('')
      } catch (e) {
        setHata(e?.message || 'Seçim kaydedilemedi')
      }
    }, 350)
  }

  const tumunuSec = (sec) => {
    const idler = [...new Set((veri?.gruplar || []).flatMap(g => g.musteriler.map(m => String(m.id))))]
    const mevcut = new Set((veri?.ayar?.secili || []).map(String))
    for (const id of idler) { if (sec) mevcut.add(id); else mevcut.delete(id) }
    const yeniSecili = [...mevcut].map(Number).filter(n => Number.isSafeInteger(n) && n > 0)
    setVeri(prev => (prev ? {
      ...prev,
      ayar: { ...prev.ayar, secili: yeniSecili },
      gruplar: prev.gruplar.map(g => ({ ...g, musteriler: g.musteriler.map(m => ({ ...m, secili: sec })) }))
    } : prev))
    if (kayitZamanlayiciRef.current) clearTimeout(kayitZamanlayiciRef.current)
    kayitZamanlayiciRef.current = setTimeout(() => { ayarKaydet({ secili: yeniSecili }) }, 200)
  }

  const imzaKaydet = async () => {
    const ok = await ayarKaydet({ imza, gonderimSaati: saat }, 'imza')
    if (ok) {
      veriRef.current && setImza(veriRef.current.ayar?.imza || imza)
      await yukle()
      setSaat(saat)
      setSonuc({ tip: 'bilgi', mesaj: `Kaydedildi. Otomatik hatırlatmalar her hatırlatma günü saat ${saat}'ten sonraki ilk kontrolde gönderilir; önizlemeler güncellendi.` })
    }
  }

  const simdiGonder = async () => {
    if (islem === 'gonder') return
    if (!confirm('Son ödeme günü YARIN olan seçili müşterilere hatırlatma mesajı ŞİMDİ gönderilecek. Devam edilsin mi?')) return
    setIslem('gonder')
    setSonuc(null)
    try {
      const j = await apiCagir({ aksiyon: 'gonder' })
      const kalanNot = j.sirada > 0 ? ` Kalan ${j.sirada} müşteri, tek seferde çok mesaj gönderilmesin diye dakikalar içinde sırayla gönderilecek.` : ''
      setSonuc({
        tip: j.gonderilen > 0 ? 'basari' : (j.hatalar?.length ? 'hata' : 'bilgi'),
        mesaj: j.gonderilen > 0
          ? `${j.gonderilen} müşteriye ödeme hatırlatma mesajı gönderildi.` + (j.hatalar?.length ? ` ${j.hatalar.length} hata: ${j.hatalar.join('; ')}` : '') + kalanNot
          : (j.hatalar?.length ? `Gönderilemedi: ${j.hatalar.join('; ')}` + kalanNot : (j.atlananlar?.length ? `Bugünkü hatırlatma gönderilmedi (${j.atlananlar[0]?.neden || 'uygun müşteri yok'}).` : 'Bugün için son ödeme günü yarın olan seçili müşteri yok.'))
      })
      await yukle()
    } catch (e) {
      setSonuc({ tip: 'hata', mesaj: e?.message || 'Gönderim başarısız' })
    } finally {
      setIslem('')
    }
  }

  const sifirla = async () => {
    if (!confirm('Gönderim kayıtları sıfırlanacak; aynı gün içinde aynı müşterilere tekrar gönderilebilir. Emin misiniz?')) return
    setIslem('sifirla')
    try {
      await apiCagir({ aksiyon: 'sifirla' })
      setSonuc({ tip: 'bilgi', mesaj: 'Gönderim kayıtları sıfırlandı.' })
      await yukle()
    } catch (e) {
      setSonuc({ tip: 'hata', mesaj: e?.message || 'Sıfırlanamadı' })
    } finally {
      setIslem('')
    }
  }

  // "Kime Ne Mesaj Gitti?" listesinden tek kayıt sil
  const gecmisKayitSil = async (k) => {
    if (silinenId) return
    if (!confirm(`"${k.ad}" — ${k.telefon || '-'} numarasına giden mesaj kaydı silinsin mi?\n\n(Bu yalnızca listeden kaydı siler; gönderilmiş mesajı geri almaz. Silinen kayıt, aynı vade için otomatik gönderimin tekrar gitmesine izin vermez.)`)) return
    setSilinenId(k.id)
    try {
      await apiCagir({ aksiyon: 'gecmis-sil', id: k.id })
      setVeri(prev => (prev ? { ...prev, gecmis: (prev.gecmis || []).filter(x => x.id !== k.id) } : prev))
      if (gecmisOnizleme === k.id) setGecmisOnizleme(null)
      setSonuc({ tip: 'bilgi', mesaj: 'Mesaj kaydı listeden silindi.' })
    } catch (e) {
      setSonuc({ tip: 'hata', mesaj: e?.message || 'Kayıt silinemedi' })
    } finally {
      setSilinenId(null)
    }
  }

  // Listeyi tamamen temizle (gönderilen tüm otomatik hatırlatma kayıtları)
  const gecmisTemizle = async () => {
    if (islem === 'gecmis-temizle') return
    if (!confirm('“Kime Ne Mesaj Gitti?” listesindeki TÜM otomatik hatırlatma kayıtları silinecek. Emin misiniz?\n\n(Bu yalnızca gönderim kayıtlarını siler; gönderilmiş mesajları geri almaz.)')) return
    setIslem('gecmis-temizle')
    try {
      const j = await apiCagir({ aksiyon: 'gecmis-temizle' })
      setVeri(prev => (prev ? { ...prev, gecmis: [] } : prev))
      setGecmisOnizleme(null)
      setSonuc({ tip: 'bilgi', mesaj: `${j.silinen || 0} mesaj kaydı listeden silindi.` })
    } catch (e) {
      setSonuc({ tip: 'hata', mesaj: e?.message || 'Kayıtlar silinemedi' })
    } finally {
      setIslem('')
    }
  }

  const bugunkuGruplar = useMemo(() => (veri?.gruplar || []).filter(g => g.bugunMu), [veri])
  const seciliSet = useMemo(() => new Set((veri?.ayar?.secili || []).map(String)), [veri])
  const seciliSayisi = seciliSet.size
  const norm = (s) => String(s || '').toLocaleLowerCase('tr')
  const grupMusterileri = (g) => g.musteriler.filter(m => !arama.trim() || norm(m.ad).includes(norm(arama)) || (m.telefonlar || []).some(t => String(t).includes(arama.trim())))

  if (yukleniyor) {
    return <div className="rounded-2xl border border-blue-800/30 bg-blue-900/20 p-10 text-center text-sm text-gray-400"><Loader2 className="mx-auto mb-2 h-6 w-6 animate-spin" /> Otomatik mesaj ayarları yükleniyor...</div>
  }
  if (!veri) {
    return (
      <div className="rounded-2xl border border-red-500/30 bg-red-900/20 p-6 text-sm text-red-200">
        {hata || 'Otomatik mesaj bilgileri yüklenemedi.'}
        <button type="button" onClick={() => yukle(true)} className="ml-3 rounded-lg bg-blue-700 px-3 py-1.5 text-xs text-white hover:bg-blue-600">Tekrar Dene</button>
      </div>
    )
  }

  const aktif = !!veri.ayar?.aktif

  return (
    <div className="space-y-5">
      {/* ANAHTAR */}
      <div className={`flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between ${aktif ? 'border-green-500/40 bg-green-950/30' : 'border-blue-800/40 bg-blue-900/20'}`}>
        <div className="flex items-start gap-3">
          <span className={`mt-0.5 rounded-xl p-2 ${aktif ? 'bg-green-500/20 text-green-300' : 'bg-blue-800/40 text-blue-300'}`}><Zap className="h-5 w-5" /></span>
          <div>
            <div className="text-white font-semibold">Otomatik hatırlatma mesajları</div>
            <p className="text-xs text-gray-400 mt-0.5 leading-relaxed">
              Açık olduğunda seçili müşterilere, ayın vergi takvimine göre <b className="text-gray-200">son ödeme gününden bir gün önce</b>, her gün saat <b className="text-gray-200">{veri.ayar?.gonderimSaati || '09:00'}</b>&apos;te WhatsApp hatırlatma mesajı gönderilir.
              İstanbul sunucusundaki yardımcı program her dakika kontrol eder; MUBİS kapalıyken de gönderilir.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {islem === 'ayar' && <span className="text-xs text-yellow-400">kaydediliyor...</span>}
          <button
            type="button"
            role="switch"
            aria-checked={aktif}
            onClick={aktifDegistir}
            disabled={islem === 'ayar'}
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-semibold transition disabled:opacity-50 ${aktif ? 'border-green-400/60 bg-green-500/25 text-green-200' : 'border-gray-600 bg-gray-700/40 text-gray-300'}`}
          >
            <Power className="h-4 w-4" />
            {aktif ? 'AÇIK' : 'KAPALI'}
            <span className={`relative h-5 w-9 rounded-full transition ${aktif ? 'bg-green-500' : 'bg-gray-600'}`}>
              <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${aktif ? 'left-[18px]' : 'left-0.5'}`} />
            </span>
          </button>
        </div>
      </div>

      {hata && (
        <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-900/20 px-4 py-2.5 text-sm text-red-200"><AlertTriangle className="h-4 w-4 shrink-0" /> {hata}</div>
      )}

      {/* BUGUN BILGISI / SIMDI GONDER */}
      <div className="rounded-2xl border border-blue-800/30 bg-blue-900/20 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="text-sm font-medium text-white">Bugün: {veri.bugun} • Yarın: {veri.yarin}</div>
            {bugunkuGruplar.length ? (
              <p className="mt-1 text-xs text-amber-200">
                <Clock className="mr-1 inline h-3.5 w-3.5" />
                Bugün son ödeme günü <b>yarın</b> olan hatırlatma{bugunkuGruplar.length > 1 ? 'lar' : ''}:
                {bugunkuGruplar.map(g => <span key={g.sonGun} className="ml-1 font-semibold">{g.sonGunMetni} — {g.etiket}</span>)}
                {aktif
                  ? ` Otomatik gönderim açık; bugün saat ${veri.ayar?.gonderimSaati || '09:00'}'ten sonra (veya saati geçtiyse en kısa sürede) kendiliğinden gönderilir.`
                  : ' Otomatik gönderim KAPALI; göndermek için aşağıdaki düğmeyi kullanın.'}
              </p>
            ) : (
              <p className="mt-1 text-xs text-blue-300/70">Bugün için son ödeme günü yarın olan bir vade bulunmuyor. Hatırlatmalar her vadeden bir gün önce gönderilir.</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={() => yukle()} disabled={!!islem} className="inline-flex items-center gap-1.5 rounded-lg border border-blue-700/40 bg-blue-900/40 px-3 py-2 text-xs text-blue-200 hover:bg-blue-800/60 disabled:opacity-50">
              <RefreshCw className={`h-3.5 w-3.5 ${islem === 'yukle' ? 'animate-spin' : ''}`} /> Yenile
            </button>
            <button
              type="button"
              onClick={simdiGonder}
              disabled={!!islem || !bugunkuGruplar.length || seciliSayisi === 0}
              title={!bugunkuGruplar.length ? 'Bugün için hatırlatma yok' : (seciliSayisi === 0 ? 'Önce mesaj gönderilecek müşterileri seçin' : 'Seçili müşterilere bugünkü hatırlatmayı hemen gönder')}
              className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white hover:bg-green-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {islem === 'gonder' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {islem === 'gonder' ? 'Gönderiliyor...' : 'Bugünkü Hatırlatmaları Şimdi Gönder'}
            </button>
          </div>
        </div>
        {sonuc && (
          <div className={`mt-3 rounded-xl border px-3 py-2 text-sm ${sonuc.tip === 'basari' ? 'border-green-500/40 bg-green-500/10 text-green-200' : sonuc.tip === 'hata' ? 'border-red-500/40 bg-red-500/10 text-red-200' : 'border-blue-500/40 bg-blue-500/10 text-blue-200'}`}>
            {sonuc.mesaj}
          </div>
        )}
      </div>

      {/* MESAJ IMZASI + GONDERIM SAATI */}
      <div className="rounded-2xl border border-blue-800/30 bg-blue-900/20 p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-medium text-white">Mesaj imzası ve gönderim saati</div>
            <p className="text-[11px] text-gray-400">İmza tüm hatırlatma mesajlarının sonuna eklenir (her satır ayrı satır olur). Otomatik mesajlar her hatırlatma günü belirtilen saatten sonraki ilk kontrolde (dakikalar içinde) gönderilir.</p>
          </div>
          <button
            type="button"
            onClick={imzaKaydet}
            disabled={!!islem || (imza.trim() === String(veri.ayar?.imza || '').trim() && saat === String(veri.ayar?.gonderimSaati || '09:00'))}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" /> Kaydet
          </button>
        </div>
        <textarea value={imza} onChange={e => setImza(e.target.value)} rows={2} className="w-full resize-y rounded-lg border border-blue-700/50 bg-blue-950/50 px-3 py-2 text-sm text-white focus:border-yellow-400 focus:outline-none" />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="text-xs font-medium text-blue-200" htmlFor="otomatik-gonderim-saati">Otomatik gönderim saati (Türkiye):</label>
          <input
            id="otomatik-gonderim-saati"
            type="time"
            value={saat}
            onChange={e => setSaat(e.target.value || '09:00')}
            className="rounded-lg border border-blue-700/50 bg-blue-950/50 px-2.5 py-1.5 text-sm text-white focus:border-yellow-400 focus:outline-none [color-scheme:dark]"
          />
          <span className="text-[11px] text-gray-400">Varsayılan: 09:00. Gece yarısı gönderim olmasın diye sabah saatini seçebilirsiniz.</span>
        </div>
      </div>

      {/* BU AYIN TAKVIMI + MUSTERI SECIMI */}
      <div className="rounded-2xl border border-blue-800/30 bg-blue-900/20 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-semibold text-white">{veri.ay} — Hatırlatma Takvimi ve Müşteri Seçimi</div>
            <p className="text-[11px] text-gray-400 mt-0.5">
              Aşağıda bu takvim ayında son ödeme günü olan vergiler ve o gün için hatırlatma alacak müşteriler listelenir (aylık beyan takibindeki mükellefiyetlere göre).
              Mesaj gitmesini istediğiniz müşterileri işaretleyin: <b className="text-gray-200">{seciliSayisi} müşteri seçili</b>.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-gray-500" />
              <input value={arama} onChange={e => setArama(e.target.value)} placeholder="Müşteri ara..." className="w-44 rounded-lg border border-blue-700/50 bg-blue-950/50 py-1.5 pl-8 pr-2 text-xs text-white placeholder:text-gray-500 focus:border-yellow-400 focus:outline-none" />
            </div>
            <button type="button" onClick={() => tumunuSec(true)} className="rounded-lg border border-blue-700/40 bg-blue-900/40 px-2.5 py-1.5 text-xs text-blue-200 hover:bg-blue-800/60">Tümünü Seç</button>
            <button type="button" onClick={() => tumunuSec(false)} className="rounded-lg border border-blue-700/40 bg-blue-900/40 px-2.5 py-1.5 text-xs text-blue-200 hover:bg-blue-800/60">Temizle</button>
          </div>
        </div>

        {veri.gruplar.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-blue-700/40 p-6 text-center text-sm text-blue-300/70">
            Bu ay için vergi takviminde vadesi olan (ve beyan profilinde aktif) müşteri bulunamadı.
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {veri.gruplar.map(g => {
              const liste = grupMusterileri(g)
              const seciliAdet = g.musteriler.filter(m => seciliSet.has(String(m.id))).length
              return (
                <div key={g.sonGun} className={`overflow-hidden rounded-2xl border ${g.bugunMu ? 'border-amber-500/50 bg-amber-950/20' : 'border-blue-800/40 bg-blue-950/30'}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-800/40 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-white">
                        <span>{g.sonGunMetni}</span>
                        <span className="text-blue-300/60">•</span>
                        <span className="text-blue-200">{g.etiket} ödemesi son günü</span>
                        {g.bugunMu && <span className="rounded-full border border-amber-400/60 bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200">BUGÜN GÖNDERİLECEK</span>}
                        {g.gectiMi && !g.bugunMu && <span className="rounded-full border border-gray-600 bg-gray-700/40 px-2 py-0.5 text-[10px] text-gray-400">geçti</span>}
                      </div>
                      <div className="mt-0.5 text-[11px] text-blue-300/75">
                        Hatırlatma günü: <b className="text-blue-200">{g.hatirlatmaGunuMetni}</b> (son ödeme gününden bir gün önce) — {g.musteriler.length} müşteri, {seciliAdet} seçili
                      </div>
                    </div>
                  </div>
                  {liste.length === 0 ? (
                    <div className="px-3.5 py-3 text-xs text-blue-300/60">Aramaya uygun müşteri yok.</div>
                  ) : (
                    <div className="max-h-[420px] divide-y divide-blue-900/50 overflow-y-auto">
                      {liste.map(m => {
                        const isSecili = seciliSet.has(String(m.id))
                        const anahtar = `${m.id}|${g.sonGun}`
                        const acik = onizleme === anahtar
                        const uyari = m.whatsappOptOut ? 'WhatsApp otomatik bildirimi kapalı — gönderilmez' : (!m.telefonlar?.length ? 'Telefon numarası yok — gönderilemez' : '')
                        return (
                          <div key={m.id} className={`px-3.5 py-2 ${isSecili ? 'bg-yellow-500/[0.05]' : ''}`}>
                            <div className="flex items-start gap-2.5">
                              <button
                                type="button"
                                onClick={() => secimDegistir(m.id, !isSecili)}
                                aria-label={isSecili ? `${m.ad} seçimini kaldır` : `${m.ad} seç`}
                                className="mt-0.5 shrink-0 text-yellow-400"
                              >
                                {isSecili ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4 text-gray-500" />}
                              </button>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="truncate text-sm text-white">{m.ad}</span>
                                  {m.bagkur && <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">BAĞKUR</span>}
                                  {m.gonderildi && <span className="inline-flex items-center gap-1 rounded border border-green-500/40 bg-green-500/15 px-1.5 py-0.5 text-[10px] text-green-300"><CheckCircle className="h-3 w-3" /> gönderildi</span>}
                                  {uyari && <span className="rounded border border-red-500/40 bg-red-500/10 px-1.5 py-0.5 text-[10px] text-red-300">{uyari}</span>}
                                </div>
                                <div className="truncate text-[11px] text-blue-300/70">
                                  {m.kalemler.join(' + ')}{m.telefonlar?.length ? ` • ${m.telefonlar.join(', ')}` : ''}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => setOnizleme(acik ? null : anahtar)}
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-blue-700/40 bg-blue-900/40 px-2 py-1 text-[11px] text-blue-200 hover:bg-blue-800/60"
                              >
                                {acik ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />} Önizle
                              </button>
                            </div>
                            {acik && (
                              <pre className="mt-2 ml-6 whitespace-pre-wrap rounded-xl border border-blue-700/40 bg-blue-950/60 p-3 font-sans text-[13px] leading-relaxed text-blue-50">{m.mesaj}</pre>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {veri.seciliBos?.length > 0 && (
          <p className="mt-3 flex items-start gap-1.5 text-[11px] text-blue-300/70">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Bu ay için seçili olup hiçbir vadesi bulunmayan {veri.seciliBos.length} müşteri var; onlara bu ay mesaj gitmez (seçimleri korunur).
          </p>
        )}
      </div>

      {/* SON GONDERIMLER */}
      <div className="rounded-2xl border border-blue-800/30 bg-blue-900/20 p-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-semibold text-white">Son Gönderimler</div>
            <p className="text-[11px] text-gray-400">
              {veri.son_calisma ? `Son otomatik kontrol: ${new Date(veri.son_calisma).toLocaleString('tr-TR')}` : 'Henüz otomatik kontrol kaydı yok.'}
            </p>
          </div>
          <button type="button" onClick={sifirla} disabled={!!islem} title="Gönderim kayıtlarını sıfırla (aynı gün tekrar gönderim için)" className="inline-flex items-center gap-1.5 rounded-lg border border-blue-700/40 bg-blue-900/40 px-2.5 py-1.5 text-[11px] text-blue-200 hover:bg-blue-800/60 disabled:opacity-50">
            <RotateCcw className="h-3.5 w-3.5" /> Kayıtları Sıfırla
          </button>
        </div>
        {(!veri.kayitlar || veri.kayitlar.length === 0) ? (
          <div className="rounded-xl border border-dashed border-blue-700/40 p-5 text-center text-xs text-blue-300/60">Henüz gönderim kaydı yok.</div>
        ) : (
          <div className="max-h-72 divide-y divide-blue-900/50 overflow-y-auto rounded-xl border border-blue-800/40 bg-blue-950/30">
            {veri.kayitlar.map((k, i) => (
              <div key={`${k.ts}-${k.clientId}-${i}`} className="flex items-start gap-2.5 px-3 py-2 text-xs">
                {k.durum === 'gonderildi' ? <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-green-400" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-gray-200">{k.ad} <span className="text-gray-500">• {new Date(k.ts).toLocaleString('tr-TR')}</span></div>
                  <div className="truncate text-[11px] text-blue-300/70">Son gün: {k.sonGun} • {(k.kalemler || []).join(' + ')}{k.adet > 1 ? ` • ${k.adet} numara` : ''}</div>
                  {k.hata && <div className="break-words text-[11px] text-red-300">{k.hata}</div>}
                </div>
                <span className={`shrink-0 font-medium ${k.durum === 'gonderildi' ? 'text-green-300' : 'text-red-300'}`}>{k.durum === 'gonderildi' ? 'Gönderildi' : 'Başarısız'}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* TECİLLİ TAHSİLAT ÖDEME PLANI */}
      <div className="rounded-2xl border border-amber-600/30 bg-amber-950/20 p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-semibold text-white flex items-center gap-2"><Clock className="h-4 w-4 text-amber-400" /> Tecilli Tahsilat Ödeme Planı</div>
            <p className="text-[11px] text-gray-400">Kartında tecilli taksit planı kayıtlı müşteriler. Taksit vadesinden <b className="text-amber-200">bir gün önce</b> hatırlatma mesajı gider (vade günü beyan ödemesi varsa tek mesajda birleşir). Kırmızı etiketli müşterilere mesaj gitmez: kutuyu işaretleyip seçili listeye ekleyin veya müşteri kartındaki “Tecilli Tahsilat” anahtarını açın.</p>
          </div>
          <span className="shrink-0 rounded-full border border-amber-600/40 bg-amber-950/50 px-2.5 py-1 text-[11px] text-amber-200">{(veri.tecilliPlanlari || []).length} müşteri</span>
        </div>
        {(!veri.tecilliPlanlari || veri.tecilliPlanlari.length === 0) ? (
          <div className="rounded-xl border border-dashed border-amber-600/40 p-5 text-center text-xs text-amber-200/70">
            Henüz tecilli ödeme planı kayıtlı müşteri yok.<br />
            Eklemek için: <b>Müşteri Kartı → Tecilli Tahsilat → Var</b> seçip vergi dairesinden taksit planını içe aktarın; plan burada otomatik görünür.
          </div>
        ) : (
          <div className="space-y-2">
            {(veri.tecilliPlanlari || []).map(t => {
              const acik = tecilliGenis === t.clientId
              const uyari = !t.secili || !t.kartAcik
              return (
                <div key={t.clientId} className={`rounded-xl border p-0 ${uyari ? 'border-red-500/30 bg-red-950/10' : 'border-amber-700/30 bg-amber-900/10'}`}>
                  <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
                    <button
                      type="button"
                      onClick={() => secimDegistir(t.clientId, !t.secili)}
                      className="shrink-0 text-amber-200 hover:text-white"
                      title={t.secili ? 'Seçili listeden çıkar' : 'Seçili listeye ekle (hatırlatma gönderilir)'}
                    >
                      {t.secili ? <CheckSquare className="h-4 w-4 text-green-400" /> : <Square className="h-4 w-4" />}
                    </button>
                    <span className="min-w-[140px] flex-1 truncate font-medium text-gray-100" title={t.ad}>{t.ad}</span>
                    {!t.secili && <span className="shrink-0 rounded-full border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-[10px] text-red-300">Seçili değil — mesaj gitmez</span>}
                    {!t.kartAcik && <span className="shrink-0 rounded-full border border-red-500/40 bg-red-500/10 px-2 py-0.5 text-[10px] text-red-300">Kartta anahtar kapalı — mesaj gitmez</span>}
                    {t.sonrakiVade && (
                      <span className="shrink-0 text-amber-200">
                        Sıradaki: {new Date(`${t.sonrakiVade}T00:00:00`).toLocaleDateString('tr-TR')} · ₺ {paraTl(t.sonrakiTutar)}
                      </span>
                    )}
                    <span className="shrink-0 text-gray-400">{t.kalanAdet} taksit · ₺ {paraTl(t.kalanTutar)}</span>
                    <button
                      type="button"
                      onClick={() => setTecilliGenis(acik ? null : t.clientId)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-700/40 bg-amber-900/40 px-2 py-1 text-[11px] text-amber-200 hover:bg-amber-800/60"
                    >
                      {acik ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />} Plan
                    </button>
                  </div>
                  {acik && (
                    <div className="space-y-2 border-t border-amber-800/30 px-3 py-2">
                      {t.belgeler.map((b, bi) => (
                        <div key={bi}>
                          <div className="text-[11px] font-medium text-amber-200/90">{[b.vergiDairesi, b.belgeNo].filter(Boolean).join(' · ') || 'Belge'}</div>
                          <div className="mt-1 overflow-hidden rounded-lg border border-amber-800/30">
                            {b.taksitler.map((tak, ti) => {
                              const gecen = tak.vade && tak.vade < (veri.bugun || '')
                              return (
                                <div key={ti} className={`flex items-center gap-3 px-2.5 py-1 text-[11px] ${gecen ? 'text-gray-500 line-through' : ti === 0 ? 'text-gray-200' : 'text-gray-300'} ${ti % 2 ? 'bg-amber-950/20' : ''}`}>
                                  <span className="w-20 shrink-0">{tak.no ? `${tak.no}. taksit` : 'Taksit'}</span>
                                  <span className="w-24 shrink-0">{tak.vade ? new Date(`${tak.vade}T00:00:00`).toLocaleDateString('tr-TR') : '-'}</span>
                                  <span className="ml-auto shrink-0 tabular-nums">₺ {paraTl(tak.tutar)}</span>
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      ))}
                      {t.gecenAdet > 0 && <p className="text-[10px] text-gray-500">{t.gecenAdet} taksit vadesi geçtiği için listeden düşüldü (üstü çizili gösterilir).</p>}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* KIME NE MESAJ GITTI (WhatsApp kayitlari) */}
      <div className="rounded-2xl border border-blue-800/30 bg-blue-900/20 p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-sm font-semibold text-white">Kime Ne Mesaj Gitti? (WhatsApp gönderim kayıtları)</div>
            <p className="text-[11px] text-gray-400">Otomatik hatırlatma olarak gönderilen her mesajın alıcısı, telefonu, zamanı ve durumu. “Mesajı Gör” ile o müşteriye giden metni okuyabilirsiniz.</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="rounded-full border border-blue-700/40 bg-blue-950/50 px-2.5 py-1 text-[11px] text-blue-200">{(veri.gecmis || []).length} kayıt</span>
            {(veri.gecmis || []).length > 0 && (
              <button
                type="button"
                onClick={gecmisTemizle}
                disabled={!!islem || !!silinenId}
                title="Listedeki tüm mesaj kayıtlarını sil"
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] font-medium text-red-200 transition hover:bg-red-500/25 disabled:opacity-50"
              >
                {islem === 'gecmis-temizle' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} Tümünü Sil
              </button>
            )}
          </div>
        </div>
        {(!veri.gecmis || veri.gecmis.length === 0) ? (
          <div className="rounded-xl border border-dashed border-blue-700/40 p-5 text-center text-xs text-blue-300/60">Henüz gönderilmiş otomatik hatırlatma mesajı yok.</div>
        ) : (
          <div className="max-h-96 divide-y divide-blue-900/50 overflow-y-auto rounded-xl border border-blue-800/40 bg-blue-950/30">
            {(veri.gecmis || []).map(k => {
              const acik = gecmisOnizleme === k.id
              return (
                <div key={k.id} className="px-3 py-2 text-xs">
                  <div className="flex items-start gap-2.5">
                    {k.durum === 'gonderildi' ? <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-green-400" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-gray-100 font-medium">{k.ad}</div>
                      <div className="truncate text-[11px] text-blue-300/75">
                        {new Date(k.ts).toLocaleString('tr-TR')} • {k.telefon || '-'}{k.kalemler?.length ? ` • ${k.kalemler.join(' + ')}` : ''}
                      </div>
                      {k.hata && <div className="break-words text-[11px] text-red-300">{k.hata}</div>}
                    </div>
                    <span className={`shrink-0 font-medium ${k.durum === 'gonderildi' ? 'text-green-300' : 'text-red-300'}`}>{k.durum === 'gonderildi' ? 'Gönderildi' : 'Başarısız'}</span>
                    {k.mesaj && (
                      <button
                        type="button"
                        onClick={() => setGecmisOnizleme(acik ? null : k.id)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-blue-700/40 bg-blue-900/40 px-2 py-1 text-[11px] text-blue-200 hover:bg-blue-800/60"
                      >
                        {acik ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />} Mesajı Gör
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => gecmisKayitSil(k)}
                      disabled={!!silinenId}
                      title="Bu mesaj kaydını listeden sil"
                      aria-label={`${k.ad} mesaj kaydını sil`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2 py-1 text-[11px] text-red-200 transition hover:bg-red-500/25 disabled:opacity-40"
                    >
                      {silinenId === k.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />} Sil
                    </button>
                  </div>
                  {acik && k.mesaj && (
                    <pre className="mt-2 ml-6 whitespace-pre-wrap rounded-xl border border-blue-700/40 bg-blue-950/60 p-3 font-sans text-[13px] leading-relaxed text-blue-50">{k.mesaj}</pre>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="flex items-start gap-2 rounded-2xl border border-blue-800/30 bg-blue-950/30 p-4 text-xs text-blue-200/80">
        <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-green-400" />
        <span>
          Mesaj örneği: <i>“Sayın …, 28 Aralık Pazartesi KDV ve Muhtasar ödemesi son günüdür. Ödemelerinizi yapmayı unutmayınız. Ödeme yaptıysanız bu mesajı dikkate almayın.”</i>
          {' '}Aynı güne denk gelen kalemler tek cümlede birleştirilir (ör. <i>Sigorta Primi ve BAGKUR Primi</i>). Müşterinin kartında <b>Bilgiler › BAĞKUR</b> anahtarı “Var” ise ay sonu hatırlatmasına BAGKUR Primi de eklenir; cari hesap/vergi dairesi bilgileri aylık beyan takibinden (beyan profili) okunur. WhatsApp otomatik bildirimi kapalı müşterilere otomatik mesaj gönderilmez.
        </span>
      </div>
    </div>
  )
}
