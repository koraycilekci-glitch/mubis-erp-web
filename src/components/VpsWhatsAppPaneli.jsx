import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, RefreshCw, Search, Send, MessageSquareText, MonitorPlay, User, X } from 'lucide-react'
import { yardimciIsSunucu } from '../utils/gibOdemeHelper'

// 2.8.469: Ayarlar > VPS WhatsApp.
// VPS'te açık olan WhatsApp Web'in canlı ekranını gösterir, sohbet listesini
// ve seçilen sohbetin mesajlarını okur. Ekrana tıklayınca tıklama VPS'teki
// WhatsApp'a iletilir; mesaj kutusuna yazılan metin seçili sohbete gönderilir.
const EKRAN_MS = 3000
const SOHBET_MS = 4000

export default function VpsWhatsAppPaneli() {
  const [ekran, setEkran] = useState(null) // { gorsel, giris, qr, baslik, w, h }
  const [ekranHata, setEkranHata] = useState('')
  const [ekranAcik, setEkranAcik] = useState(true)
  const [yukleniyorEkran, setYukleniyorEkran] = useState(false)

  const [sohbetler, setSohbetler] = useState([])
  const [sohbetHata, setSohbetHata] = useState('')
  const [arama, setArama] = useState('')
  const [sohbetYukleniyor, setSohbetYukleniyor] = useState(false)

  const [secili, setSecili] = useState(null) // { ad, telefon }
  const [mesajlar, setMesajlar] = useState([])
  const [mesajHata, setMesajHata] = useState('')
  const [mesajYukleniyor, setMesajYukleniyor] = useState(false)
  const [cevap, setCevap] = useState('')
  const [gonderiliyor, setGonderiliyor] = useState(false)

  const imgRef = useRef(null)
  const ekranRef = useRef(null)
  const seciliRef = useRef(null)
  seciliRef.current = secili

  const ekranYenile = useCallback(async () => {
    setYukleniyorEkran(true)
    try {
      const r = await yardimciIsSunucu('whatsapp-web-ekran', {}, 60000)
      if (r?.ok && r.gorsel) {
        setEkran(r)
        setEkranHata('')
      } else {
        setEkranHata(r?.error || r?.not || r?.reason || 'VPS ekranı alınamadı.')
      }
    } catch (e) {
      setEkranHata(e?.message || 'VPS ekranı alınamadı.')
    } finally {
      setYukleniyorEkran(false)
    }
  }, [])

  const sohbetleriYenile = useCallback(async (q) => {
    setSohbetYukleniyor(true)
    try {
      const r = await yardimciIsSunucu('whatsapp-web-sohbetler', { arama: q || '' }, 60000)
      if (r?.ok) {
        setSohbetler(Array.isArray(r.sohbetler) ? r.sohbetler : [])
        setSohbetHata('')
      } else {
        setSohbetHata(r?.error || r?.not || r?.reason || 'Sohbet listesi alınamadı.')
      }
    } catch (e) {
      setSohbetHata(e?.message || 'Sohbet listesi alınamadı.')
    } finally {
      setSohbetYukleniyor(false)
    }
  }, [])

  const sohbetOku = useCallback(async (hedef) => {
    if (!hedef) return
    setMesajYukleniyor(true)
    try {
      const r = await yardimciIsSunucu('whatsapp-web-sohbet', { telefon: hedef.telefon || '', ad: hedef.telefon ? '' : (hedef.ad || '') }, 90000)
      if (r?.ok) {
        setMesajlar(Array.isArray(r.mesajlar) ? r.mesajlar : [])
        setMesajHata('')
      } else {
        setMesajHata(r?.error || r?.not || r?.reason || 'Sohbet okunamadı.')
      }
    } catch (e) {
      setMesajHata(e?.message || 'Sohbet okunamadı.')
    } finally {
      setMesajYukleniyor(false)
    }
  }, [])

  // Canlı ekran: panel açıkken 3 sn'de bir yenile
  useEffect(() => {
    if (!ekranAcik) return undefined
    ekranYenile()
    const iv = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      ekranYenile()
    }, EKRAN_MS)
    return () => clearInterval(iv)
  }, [ekranAcik, ekranYenile])

  // Sohbet listesi: açılışta + 15 sn'de bir
  useEffect(() => {
    sohbetleriYenile('')
    const iv = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      sohbetleriYenile(arama)
    }, 15000)
    return () => clearInterval(iv)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Seçili sohbet: 4 sn'de bir yeni mesaj var mı diye oku
  useEffect(() => {
    if (!secili) return undefined
    const iv = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      const s = seciliRef.current
      if (s) sohbetOku(s)
    }, SOHBET_MS)
    return () => clearInterval(iv)
  }, [secili, sohbetOku])

  const filtrelenmis = useMemo(() => {
    const q = arama.toLocaleLowerCase('tr').trim()
    if (!q) return sohbetler
    return sohbetler.filter(s => `${s.ad || ''} ${s.sonMesaj || ''}`.toLocaleLowerCase('tr').includes(q))
  }, [sohbetler, arama])

  const ekranaTikla = async (e) => {
    const img = imgRef.current
    if (!img || !ekran?.w || !ekran?.h) return
    const rect = img.getBoundingClientRect()
    const x = Math.round(((e.clientX - rect.left) / rect.width) * ekran.w)
    const y = Math.round(((e.clientY - rect.top) / rect.height) * ekran.h)
    if (x < 0 || y < 0 || x > ekran.w || y > ekran.h) return
    try {
      const r = await yardimciIsSunucu('whatsapp-web-ekran', { tikla: { x, y } }, 60000)
      if (r?.ok && r.gorsel) { setEkran(r); setEkranHata('') }
    } catch { /* sonraki yenilemede gelir */ }
  }

  const sohbetSec = (s) => {
    setSecili({ ad: s.ad || '', telefon: s.telefon || '' })
    setMesajlar([])
    setMesajHata('')
    sohbetOku({ ad: s.ad || '', telefon: s.telefon || '' })
    setTimeout(() => ekranRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50)
  }

  const mesajGonder = async () => {
    const metin = cevap.trim()
    const hedef = secili
    if (!metin || !hedef || gonderiliyor) return
    setGonderiliyor(true)
    setMesajHata('')
    try {
      // Önce sohbeti aç (telefon varsa numaradan, yoksa sohbet adından), sonra
      // açık sohbete yardımcıdaki yazma işiyle mesajı gönder.
      const ac = await yardimciIsSunucu('whatsapp-web-sohbet', { telefon: hedef.telefon || '', ad: hedef.telefon ? '' : hedef.ad }, 90000)
      if (!ac?.ok) throw new Error(ac?.error || 'Sohbet açılamadı.')
      const r = await yardimciIsSunucu('whatsapp-web-sohbet-gonder', { mesaj: metin }, 60000)
      if (r?.ok === false) throw new Error(r?.error || r?.not || r?.reason || 'Mesaj gönderilemedi.')
      setCevap('')
      sohbetOku(hedef)
    } catch (e) {
      setMesajHata(e?.message || 'Mesaj gönderilemedi.')
    } finally {
      setGonderiliyor(false)
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold text-white flex items-center gap-2">
          <MessageSquareText className="w-5 h-5 text-emerald-400" /> VPS WhatsApp
        </h2>
        <p className="text-xs text-gray-400 mt-1">
          İstanbul sunucusunda (VPS) açık olan WhatsApp Web'in canlı ekranı ve sohbetleri. Ekrana tıklayınca tıklama VPS'teki WhatsApp'a iletilir; sohbeti seçip mesaj yazabilirsiniz.
        </p>
      </div>

      {/* Canlı ekran */}
      <section className="rounded-2xl border border-emerald-700/40 bg-emerald-950/20 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 text-sm text-emerald-100">
            <MonitorPlay className="w-4 h-4 text-emerald-400" />
            <span className="font-semibold">WhatsApp Ekranı</span>
            {ekran?.giris === true && <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] text-emerald-300">Giriş aktif</span>}
            {ekran?.giris === false && <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] text-amber-300">QR bekleniyor olabilir</span>}
            {ekran?.baslik && <span className="truncate text-[11px] text-emerald-300/80 max-w-[280px]">{ekran.baslik}</span>}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setEkranAcik(v => !v)}
              className="rounded-lg border border-emerald-700/50 px-3 py-1.5 text-xs text-emerald-200 hover:bg-emerald-800/30">
              {ekranAcik ? 'Canlı ekranı kapat' : 'Canlı ekranı aç'}
            </button>
            <button type="button" onClick={ekranYenile} disabled={yukleniyorEkran}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60">
              {yukleniyorEkran ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Yenile
            </button>
          </div>
        </div>
        {ekranHata && <p className="text-xs text-rose-300 mb-2" role="alert">{ekranHata}</p>}
        {ekranAcik && (
          ekran?.gorsel ? (
            <div className="relative overflow-hidden rounded-xl border border-emerald-800/60 bg-black/60">
              <img
                ref={imgRef}
                src={`data:image/jpeg;base64,${ekran.gorsel}`}
                alt="VPS WhatsApp ekranı"
                onClick={ekranaTikla}
                className="block w-full h-auto cursor-crosshair select-none"
                draggable={false}
              />
              <div className="pointer-events-none absolute right-2 top-2 rounded bg-black/60 px-2 py-0.5 text-[10px] text-white/80">
                tıkla → VPS'e iletilir
              </div>
            </div>
          ) : (
            <div className="flex h-48 items-center justify-center rounded-xl border border-emerald-800/40 bg-black/30 text-xs text-emerald-200/70">
              {yukleniyorEkran ? <><Loader2 className="w-4 h-4 animate-spin mr-2" /> VPS ekranı alınıyor…</> : 'Ekran bekleniyor…'}
            </div>
          )
        )}
      </section>

      {/* Sohbetler */}
      <div ref={ekranRef} className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <section className="rounded-2xl border border-blue-700/40 bg-blue-950/40 p-3">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-sm font-semibold text-white">Sohbetler</span>
            <span className="text-[11px] text-gray-400">{sohbetler.length} sohbet</span>
            <button type="button" onClick={() => sohbetleriYenile(arama)} disabled={sohbetYukleniyor}
              className="ml-auto rounded-md border border-blue-700/50 p-1.5 text-blue-200 hover:bg-blue-800/40 disabled:opacity-50" title="Sohbetleri yenile" aria-label="Sohbetleri yenile">
              <RefreshCw className={`w-3.5 h-3.5 ${sohbetYukleniyor ? 'animate-spin' : ''}`} />
            </button>
          </div>
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 w-4 h-4 text-blue-400" />
            <input
              value={arama}
              onChange={e => setArama(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') sohbetleriYenile(arama) }}
              placeholder="Sohbet ara (ad / mesaj)"
              className="w-full rounded-lg border border-blue-700/40 bg-blue-950/60 py-2 pl-8 pr-3 text-sm text-white placeholder:text-blue-400/70"
            />
          </div>
          {sohbetHata && <p className="mb-2 text-xs text-amber-300" role="status">{sohbetHata}</p>}
          <div className="max-h-[460px] space-y-1 overflow-y-auto pr-1">
            {sohbetYukleniyor && !sohbetler.length && <p className="px-1 py-3 text-xs text-blue-300">Sohbetler yükleniyor…</p>}
            {!sohbetYukleniyor && !filtrelenmis.length && <p className="px-1 py-3 text-xs text-blue-300">Sohbet bulunamadı.</p>}
            {filtrelenmis.map((s, i) => (
              <button
                key={`${s.ad}-${i}`}
                type="button"
                onClick={() => sohbetSec(s)}
                className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition ${secili?.ad === s.ad ? 'bg-emerald-600 text-white' : 'text-blue-100 hover:bg-blue-800/40'}`}
              >
                <User className="mt-0.5 h-4 w-4 shrink-0 opacity-70" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{s.ad}</span>
                    {s.rozet && <span className="shrink-0 rounded-full bg-emerald-500/30 px-1.5 text-[10px] text-emerald-200">{s.rozet.slice(0, 12)}</span>}
                  </span>
                  {s.sonMesaj && <span className="block truncate text-[11px] opacity-70">{s.sonMesaj}</span>}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-blue-700/40 bg-blue-950/40 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-semibold text-white">
              <MessageSquareText className="w-4 h-4 text-blue-300" />
              {secili ? (secili.ad || 'Sohbet') : 'Sohbet Mesajları'}
            </span>
            {secili && (
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => sohbetOku(secili)} disabled={mesajYukleniyor}
                  className="inline-flex items-center gap-1.5 rounded-md border border-blue-700/50 px-2.5 py-1.5 text-xs text-blue-200 hover:bg-blue-800/40 disabled:opacity-50">
                  {mesajYukleniyor ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Yenile
                </button>
                <button type="button" onClick={() => { setSecili(null); setMesajlar([]); setMesajHata('') }}
                  className="rounded-md border border-blue-700/50 p-1.5 text-blue-200 hover:bg-blue-800/40" title="Kapat" aria-label="Kapat">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
          {!secili ? (
            <p className="py-10 text-center text-xs text-blue-300">Mesajları görmek için soldan bir sohbet seçin.</p>
          ) : (
            <>
              {mesajHata && <p className="mb-2 text-xs text-rose-300" role="alert">{mesajHata}</p>}
              <div className="max-h-[400px] space-y-1.5 overflow-y-auto rounded-xl border border-blue-800/40 bg-blue-950/50 p-3">
                {!mesajlar.length && !mesajYukleniyor && <p className="py-6 text-center text-xs text-blue-300">Mesaj yok.</p>}
                {mesajlar.map((m, i) => (
                  <div key={i} className={`flex ${m.giden ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[82%] whitespace-pre-wrap break-words rounded-xl px-3 py-1.5 text-xs leading-relaxed ${m.giden ? 'bg-emerald-700/60 text-emerald-50' : 'bg-blue-800/60 text-blue-50'}`}>
                      {m.belge && <div className="mb-0.5 inline-flex items-center gap-1 rounded bg-black/25 px-1.5 py-0.5 text-[10px] text-white/80">PDF belge</div>}
                      <div>{m.metin}</div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex items-end gap-2">
                <textarea
                  value={cevap}
                  onChange={e => setCevap(e.target.value)}
                  rows={2}
                  placeholder="Seçili sohbete mesaj yaz…"
                  className="flex-1 resize-none rounded-lg border border-blue-700/40 bg-blue-950/60 px-3 py-2 text-sm text-white placeholder:text-blue-400/70"
                />
                <button type="button" onClick={mesajGonder} disabled={!cevap.trim() || gonderiliyor}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50">
                  {gonderiliyor ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Gönder
                </button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
