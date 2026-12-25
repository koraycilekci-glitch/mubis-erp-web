import { useCallback, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, Building2, CheckCircle2, ChevronLeft, Download, Loader2, Send, ShieldCheck, Square, X,
} from 'lucide-react'
import { borcuYokIsiDurdur, dvsTecilBasvuru, dvsTecilBilgi } from '../services/borcuYokService'
import { odemePlaniPdf, tumOdemePlani } from '../utils/tecilOdemePlani'

const musteriAdi = c => c?.company || c?.name || c?.shortName || 'Müşteri'
const kimlikNo = c => c?.vkn || c?.taxNo || c?.tc || ''
const para = n => (Number(n) || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const taksitAraligi = (enFazla) => Array.from({ length: enFazla }, (_, i) => i + 1)

const DEFTER_ETIKET = { IHO: 'İşletme Hesabı', BILANCO: 'Bilanço', YOK: 'Defter yok' }
// VPS, DVS telefon onayı/güncelleme ekranına takıldığında hatayı bu işaretle
// döndürür; kırmızı hata yerine açıklayıcı uyarı gösterilir.
const TELEFON_MARKER = '[telefon-guncelleme] '

// DVS Seri:B Sıra No:21 Tahsilat Genel Tebliği kapsamında tecil dilekçesi.
// Sihirbaz adımları Mubis'te yürütülür: müşteri → ev/iş telefonu → vergi
// dairesi → borç/taksit → özet → onay → SMS kodu → başvuru.
export default function TecilDilekcesiPaneli({ clientId, client, musteriModu = false }) {
  const [asama, setAsama] = useState('giris') // giris | vergi-dairesi | borc | ozet | basarili
  const [evIsTel, setEvIsTel] = useState(client?.phone || client?.telefon || client?.whatsapp || '')
  const [ePosta, setEPosta] = useState(client?.email || '')
  const [bilgi, setBilgi] = useState(null)
  const [secilenVd, setSecilenVd] = useState('')
  const [borc, setBorc] = useState(null)
  const [taksitler, setTaksitler] = useState({ kdv: '', diger: '', plaka: '' })
  const [ekDosya, setEkDosya] = useState(null)
  const [islemde, setIslemde] = useState(false)
  const [durduruluyor, setDurduruluyor] = useState(false)
  const [hata, setHata] = useState('')
  const [bilgiMesaji, setBilgiMesaji] = useState('')
  const [ilerleme, setIlerleme] = useState('')
  const [sms, setSms] = useState({ acik: false, telefon: '' })
  const [smsKod, setSmsKod] = useState('')
  const [sonuc, setSonuc] = useState(null)
  const durdurRef = useRef(false)
  const smsRef = useRef(null)

  const iptalKontrol = useCallback(() => durdurRef.current, [])
  const vdList = bilgi?.vdList || []
  const mukellefTipi = bilgi?.mukellefTipi
  const defterTuru = bilgi?.defterTuru
  const ekBelgeGerekebilir = mukellefTipi !== 'BELEDIYE' && (defterTuru === 'IHO' || defterTuru === 'BILANCO')

  const temizle = () => { setHata(''); setBilgiMesaji(''); setIlerleme('') }

  const islemiDurdur = async () => {
    durdurRef.current = true
    setDurduruluyor(true)
    await borcuYokIsiDurdur()
    if (smsRef.current) {
      try { smsRef.current.reject(new Error('İşlem kullanıcı tarafından durduruldu.')) } catch { /* yoksay */ }
      smsRef.current = null
      setSms({ acik: false, telefon: '' })
    }
  }

  const bilgiGetir = async () => {
    if (!clientId) return
    durdurRef.current = false
    setDurduruluyor(false)
    temizle(); setIslemde(true)
    try {
      const veri = await dvsTecilBilgi({ clientId }, { iptalKontrol, ilerleme: s => setIlerleme(adimEtiket(s?.adim)) })
      setBilgi(veri)
      if (!veri.basvuruYapabilirMi) {
        setHata('Bu mükellef Seri:B Sıra No:21 kapsamında başvuru yapamıyor.' + (veri.aciklama ? ' ' + veri.aciklama : ''))
        return
      }
      if (!veri.vdList?.length) {
        if (veri.vdUyari && /^HTTP\s/i.test(veri.vdUyari)) {
          setHata('DVS vergi dairesi listesi alınamadı (' + veri.vdUyari + '). Lütfen "Bilgileri Getir" ile tekrar deneyin.')
        } else {
          setBilgiMesaji(veri.basvuruVarMi
            ? 'Bu mükellefin tüm borçları için zaten bir başvuru bulunuyor.'
            : ('Tecillendirilebilir borç bulunamadı.' + (veri.vdUyari ? ' ' + veri.vdUyari : '')))
        }
        return
      }
      setAsama('vergi-dairesi')
      const tek = veri.vdList.length === 1 ? veri.vdList[0] : null
      if (tek && veri.borc) {
        uygulaBorc(tek.vdKodu, veri.borc)
      } else if (tek) {
        await vdSec(tek.vdKodu)
      }
    } catch (e) {
      const ham = e?.message || 'Bilgiler alınamadı.'
      if (ham.startsWith(TELEFON_MARKER)) {
        setBilgiMesaji(ham.slice(TELEFON_MARKER.length).trim())
      } else {
        setHata(ham)
      }
    } finally { setIslemde(false) }
  }

  const uygulaBorc = (vdKodu, b) => {
    if (!b) return
    setSecilenVd(vdKodu)
    setBorc(b)
    const kdvVar = Number(b.toplamKdvBsmvBorc?.borc) > 0
    const digerVar = Number(b.toplamDigerBorc?.borc) > 0
    const plakaVar = Number(b.toplamPlakaBorc?.borc) > 0
    setTaksitler({
      kdv: kdvVar ? '36' : '',
      diger: digerVar ? '60' : '',
      plaka: plakaVar ? '60' : '',
    })
    setAsama('borc')
  }

  const vdSec = async (vdKodu) => {
    durdurRef.current = false
    setDurduruluyor(false)
    temizle(); setIslemde(true); setSecilenVd(vdKodu)
    try {
      const cevap = await dvsTecilBilgi({ clientId, vdKodu }, { iptalKontrol, ilerleme: s => setIlerleme(adimEtiket(s?.adim)) })
      const b = cevap?.borc
      if (!b) throw new Error('Borç dökümü alınamadı.')
      uygulaBorc(vdKodu, b)
    } catch (e) {
      setHata(e?.message || 'Borç dökümü alınamadı.')
    } finally { setIslemde(false) }
  }

  const ozeteGec = () => {
    temizle()
    const kdvVar = Number(borc?.toplamKdvBsmvBorc?.borc) > 0
    const digerVar = Number(borc?.toplamDigerBorc?.borc) > 0
    const plakaVar = Number(borc?.toplamPlakaBorc?.borc) > 0
    if (kdvVar && !Number(taksitler.kdv)) { setHata('KDV borcu için taksit sayısı seçin.'); return }
    if (digerVar && !Number(taksitler.diger)) { setHata('Diğer borçlar için taksit sayısı seçin.'); return }
    if (plakaVar && !Number(taksitler.plaka)) { setHata('Plakaya ait borç için taksit sayısı seçin.'); return }
    if (ekBelgeGerekebilir && (Number(taksitler.diger) > 36 || Number(taksitler.plaka) > 36) && !ekDosya) {
      setHata('36 ay üzeri taksit için bilanço / işletme hesap bilgisi belgesi yüklemelisiniz.')
      return
    }
    setAsama('ozet')
  }

  const dosyaSec = async (file) => {
    if (!file) { setEkDosya(null); return }
    const buf = await file.arrayBuffer()
    const bayt = new Uint8Array(buf)
    let ikili = ''
    for (let i = 0; i < bayt.length; i += 8192) ikili += String.fromCharCode.apply(null, bayt.subarray(i, i + 8192))
    setEkDosya({ ad: file.name || 'belge.pdf', tip: file.type || 'application/octet-stream', base64: btoa(ikili) })
  }

  const onayla = async () => {
    durdurRef.current = false
    setDurduruluyor(false)
    temizle(); setIslemde(true)
    try {
      const smsKoduAl = () => new Promise((resolve, reject) => { smsRef.current = { resolve, reject } })
      const cevap = await dvsTecilBasvuru({
        clientId,
        vdKodu: secilenVd,
        taksitler: { kdv: taksitler.kdv, diger: taksitler.diger, plaka: taksitler.plaka },
        evIsTel,
        ePosta,
        ekler: ekDosya ? [ekDosya] : [],
      }, {
        iptalKontrol,
        ilerleme: s => setIlerleme(adimEtiket(s?.adim)),
        smsKoduAl,
        onSmsBekleniyor: ek => setSms({ acik: true, telefon: ek?.telefon || '' }),
      })
      setSonuc(cevap)
      setAsama('basarili')
    } catch (e) {
      const ham = e?.message || 'Başvuru tamamlanamadı.'
      if (ham.startsWith(TELEFON_MARKER)) setBilgiMesaji(ham.slice(TELEFON_MARKER.length).trim())
      else setHata(ham)
    } finally {
      smsRef.current = null
      setSms({ acik: false, telefon: '' })
      setIslemde(false); setDurduruluyor(false)
    }
  }

  const smsOnayla = () => {
    const kod = String(smsKod || '').replace(/\D/g, '')
    if (kod.length !== 6) { setHata('SMS kodu 6 haneli olmalıdır.'); return }
    setHata('')
    try { smsRef.current?.resolve(kod) } catch { /* yoksay */ }
    smsRef.current = null
    setSms({ acik: false, telefon: '' })
    setSmsKod('')
    setIlerleme('Dilekçe kaydediliyor…')
  }

  const smsIptal = () => {
    try { smsRef.current?.reject(new Error('SMS onayı iptal edildi. İşlem tamamlanmadı.')) } catch { /* yoksay */ }
    smsRef.current = null
    setSms({ acik: false, telefon: '' })
  }

  const yenidenBaslat = () => {
    setAsama('giris'); setBilgi(null); setBorc(null); setSecilenVd('')
    setTaksitler({ kdv: '', diger: '', plaka: '' }); setEkDosya(null); setSonuc(null)
    temizle()
  }

  const secilenVdAdi = useMemo(() => (bilgi?.vdList || []).find(v => v.vdKodu === secilenVd)?.vdAdi || '', [bilgi, secilenVd])
  const kdvBorc = Number(borc?.toplamKdvBsmvBorc?.borc) || 0
  const digerBorc = Number(borc?.toplamDigerBorc?.borc) || 0
  const plakaBorc = Number(borc?.toplamPlakaBorc?.borc) || 0
  const toplamBorc = kdvBorc + digerBorc + plakaBorc

  // Seçilen taksit sayılarına göre TAHMİNİ ödeme planı (faiz + taksit tutarları).
  const plan = useMemo(() => {
    if (!borc) return null
    return tumOdemePlani({
      kdvBorc, kdvTaksit: taksitler.kdv,
      digerBorc, digerTaksit: taksitler.diger,
      plakaBorc, plakaTaksit: taksitler.plaka,
    })
  }, [borc, kdvBorc, digerBorc, plakaBorc, taksitler.kdv, taksitler.diger, taksitler.plaka])

  const [planAcik, setPlanAcik] = useState(false)
  const [pdfHazirlaniyor, setPdfHazirlaniyor] = useState(false)

  const pdfIndir = async () => {
    if (!plan) { setHata('Önce taksit sayılarını seçin.'); return }
    setPdfHazirlaniyor(true)
    setHata('')
    try {
      const sonuc = await odemePlaniPdf({
        plan,
        musteri: musteriAdi(client),
        vkn: kimlikNo(client),
        vergiDairesi: secilenVdAdi,
        dosyaAdi: `Tecil_Odeme_Plani_${String(kimlikNo(client) || clientId).replace(/\W/g, '')}.pdf`,
      })
      if (!sonuc) throw new Error('Ödeme planı oluşturulamadı.')
      sonuc.pdf.save(sonuc.dosyaAdi)
    } catch (e) {
      setHata(e?.message || 'PDF oluşturulamadı.')
    } finally { setPdfHazirlaniyor(false) }
  }

  if (!clientId) {
    return <div className="rounded-2xl border border-blue-700/30 bg-blue-900/30 p-6 text-sm text-blue-200">Başvuru için önce bir müşteri seçin.</div>
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-blue-700/30 bg-blue-900/30 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2 text-white">
          <ShieldCheck className="h-5 w-5 text-blue-300" />
          <span className="font-semibold">Taksitlendirme / Tecil Dilekçesi</span>
          <span className="rounded-md border border-blue-600/40 bg-blue-950/50 px-2 py-0.5 text-[11px] text-blue-300">Seri:B Sıra No:21</span>
        </div>
        <p className="mt-1 text-xs text-blue-300">
          Dijital Vergi Dairesi'ndeki "Seri:B Sıra No:21 Tahsilat Tebliği Kapsamında Tecil Dilekçesi" başvurusu Mubis üzerinden doldurulur.
        </p>
      </div>

      {hata && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-700/40 bg-rose-500/10 p-3 text-sm text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span className="flex-1">{hata}</span>
        </div>
      )}
      {bilgiMesaji && (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-amber-600/40 bg-amber-500/10 p-3 text-sm text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>{bilgiMesaji}</span>
        </div>
      )}
      {ilerleme && islemde && (
        <div className="flex items-center gap-2 text-xs text-blue-300"><Loader2 className="h-3.5 w-3.5 animate-spin" /> {ilerleme}</div>
      )}

      {/* 1. Adım: iletişim bilgileri */}
      {asama === 'giris' && (
        <section className="rounded-2xl border border-blue-700/30 bg-blue-900/30 p-4 sm:p-5">
          <h3 className="text-base font-semibold text-white">1. Adım · Mükellef ve İletişim Bilgileri</h3>
          <div className="mt-3 rounded-xl border border-blue-800/50 bg-blue-950/40 p-3 text-sm text-blue-100">
            <div className="flex items-center gap-2"><Building2 className="h-4 w-4 text-blue-300" /><span className="font-medium">{musteriAdi(client)}</span></div>
            {kimlikNo(client) && <div className="mt-1 font-mono text-xs text-blue-300">VKN/TCKN: {kimlikNo(client)}</div>}
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="block text-sm text-blue-200">
              <span className="mb-1 block text-xs text-blue-300">Ev / İş Telefonu</span>
              <input value={evIsTel} onChange={e => setEvIsTel(e.target.value)} placeholder="0 (5xx) xxx xx xx"
                className="w-full rounded-lg border border-blue-700/40 bg-blue-950/60 px-3 py-2 text-white placeholder:text-blue-400/60" />
            </label>
            <label className="block text-sm text-blue-200">
              <span className="mb-1 block text-xs text-blue-300">e-Posta (isteğe bağlı)</span>
              <input type="email" value={ePosta} onChange={e => setEPosta(e.target.value)} placeholder="ornek@eposta.com"
                className="w-full rounded-lg border border-blue-700/40 bg-blue-950/60 px-3 py-2 text-white placeholder:text-blue-400/60" />
            </label>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" onClick={bilgiGetir} disabled={islemde}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60">
              {islemde ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Bilgileri Getir
            </button>
            {islemde && !musteriModu && (
              <button type="button" onClick={islemiDurdur} disabled={durduruluyor}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-500/60 bg-rose-600/20 px-4 py-2 text-sm font-semibold text-rose-100 hover:bg-rose-600/40 disabled:opacity-60">
                <Square className="h-4 w-4" /> {durduruluyor ? 'Durduruluyor…' : 'Durdur'}
              </button>
            )}
          </div>
          <p className="mt-3 text-xs text-blue-400">
            Telefon, müşteri kartından otomatik doldurulur; gerekirse değiştirebilirsiniz. e-Posta boş bırakılabilir.
          </p>
        </section>
      )}

      {/* 2. Adım: vergi dairesi seçimi */}
      {(asama === 'vergi-dairesi' || asama === 'borc' || asama === 'ozet') && (
        <section className="rounded-2xl border border-blue-700/30 bg-blue-900/30 p-4 sm:p-5">
          <h3 className="text-base font-semibold text-white">2. Adım · Borcun Bulunduğu Vergi Dairesi</h3>
          <p className="mt-1 text-xs text-blue-300">Her vergi dairesi için ayrı başvuru yapılır. DVS'deki açılır listeden seçin.</p>
          {mukellefTipi && (
            <div className="mt-2 text-[11px] text-blue-400">
              Mükellef tipi: {mukellefTipi === 'BELEDIYE' ? 'Belediye / kamu' : 'Diğer'} · Defter türü: {DEFTER_ETIKET[defterTuru] || defterTuru || '—'}
            </div>
          )}
          <div className="mt-4 max-w-xl">
            <label className="block text-sm text-blue-200">
              <span className="mb-1 block text-xs text-blue-300">Vergi Dairesi</span>
              <select value={secilenVd} disabled={islemde || asama === 'ozet'}
                onChange={e => vdSec(e.target.value)}
                className="w-full rounded-lg border border-blue-700/40 bg-blue-950/60 px-3 py-2 text-white disabled:opacity-70">
                <option value="">Seçiniz</option>
                {vdList.map(v => <option key={v.vdKodu} value={v.vdKodu}>{v.vdAdi}</option>)}
              </select>
            </label>
          </div>
          {islemde && asama !== 'ozet' && (
            <div className="mt-3 flex items-center gap-2">
              <button type="button" onClick={islemiDurdur} disabled={durduruluyor}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-500/60 bg-rose-600/20 px-3 py-2 text-sm font-semibold text-rose-100 hover:bg-rose-600/40 disabled:opacity-60">
                <Square className="h-4 w-4" /> {durduruluyor ? 'Durduruluyor…' : 'Durdur'}
              </button>
            </div>
          )}
        </section>
      )}

      {/* 3. Adım: borç ve taksitler */}
      {(asama === 'borc' || asama === 'ozet') && borc && (
        <section className="rounded-2xl border border-blue-700/30 bg-blue-900/30 p-4 sm:p-5">
          <h3 className="text-base font-semibold text-white">3. Adım · Toplam Borç ve Taksit Seçimi</h3>
          <p className="mt-1 text-xs text-blue-300">{secilenVdAdi} · Toplam borç: <strong className="text-white">{para(toplamBorc)} TL</strong></p>
          <div className="mt-4 space-y-3">
            {kdvBorc > 0 && (
              <TaksitSatiri etiket="Toplam Borç Tutarı (KDV / BSMV)" tutar={kdvBorc}
                secili={taksitler.kdv} secenekler={taksitAraligi(36)}
                onChange={v => setTaksitler(t => ({ ...t, kdv: v }))} disabled={asama === 'ozet'} />
            )}
            {digerBorc > 0 && (
              <TaksitSatiri etiket="Toplam Borç Tutarı (Diğer)" tutar={digerBorc}
                secili={taksitler.diger} secenekler={taksitAraligi(72)}
                onChange={v => setTaksitler(t => ({ ...t, diger: v }))} disabled={asama === 'ozet'} />
            )}
            {plakaBorc > 0 && (
              <TaksitSatiri etiket="Toplam Borç Tutarı (Plaka)" tutar={plakaBorc}
                secili={taksitler.plaka} secenekler={taksitAraligi(72)}
                onChange={v => setTaksitler(t => ({ ...t, plaka: v }))} disabled={asama === 'ozet'} />
            )}
          </div>
          {ekBelgeGerekebilir && (Number(taksitler.diger) > 36 || Number(taksitler.plaka) > 36) && asama !== 'ozet' && (
            <div className="mt-4 rounded-xl border border-amber-600/40 bg-amber-500/10 p-3">
              <p className="text-xs text-amber-200">36 ay üzeri taksit için {defterTuru === 'IHO' ? 'işletme hesap' : 'bilanço'} bilgisi belgesi zorunludur.</p>
              <input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={e => dosyaSec(e.target.files?.[0])}
                className="mt-2 block w-full text-xs text-amber-100" />
              {ekDosya && <p className="mt-1 text-[11px] text-emerald-300">Yüklendi: {ekDosya.ad}</p>}
            </div>
          )}

          {plan && (
            <OdemePlaniBolumu plan={plan} acik={planAcik} setAcik={setPlanAcik}
              pdfHazirlaniyor={pdfHazirlaniyor} onPdf={pdfIndir} />
          )}

          {asama === 'borc' && (
            <div className="mt-4">
              <button type="button" onClick={ozeteGec}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500">
                İleri · Özet
              </button>
            </div>
          )}
        </section>
      )}

      {/* 4. Adım: özet ve onay */}
      {asama === 'ozet' && borc && (
        <section className="rounded-2xl border border-blue-700/30 bg-blue-900/30 p-4 sm:p-5">
          <h3 className="text-base font-semibold text-white">4. Adım · Özet ve Onay</h3>
          <div className="mt-3 grid gap-2 text-sm text-blue-100 sm:grid-cols-2">
            <OzetSatir etiket="Mükellef" deger={musteriAdi(client)} />
            <OzetSatir etiket="VKN/TCKN" deger={kimlikNo(client)} />
            <OzetSatir etiket="Ev / İş Telefonu" deger={evIsTel || '—'} />
            <OzetSatir etiket="e-Posta" deger={ePosta || '—'} />
            <OzetSatir etiket="Vergi Dairesi" deger={secilenVdAdi} />
            <OzetSatir etiket="Toplam Borç" deger={`${para(toplamBorc)} TL`} />
          </div>
          <div className="mt-4 overflow-x-auto rounded-xl border border-blue-800/50">
            <table className="w-full min-w-max text-left text-sm">
              <thead className="bg-blue-950/70 text-xs uppercase tracking-wide text-blue-300">
                <tr><th className="px-3 py-2">Borç Türü</th><th className="px-3 py-2 text-right">Tutar</th><th className="px-3 py-2 text-right">Taksit</th><th className="px-3 py-2 text-right">Tahmini Taksit</th></tr>
              </thead>
              <tbody className="divide-y divide-blue-800/40 text-blue-100">
                {kdvBorc > 0 && <tr><td className="px-3 py-2">KDV / BSMV</td><td className="px-3 py-2 text-right">{para(kdvBorc)}</td><td className="px-3 py-2 text-right">{taksitler.kdv}</td><td className="px-3 py-2 text-right">{plan?.kalemler.find(k => k.anahtar === 'kdv') ? para(plan.kalemler.find(k => k.anahtar === 'kdv').esitTaksit) + ' TL' : '—'}</td></tr>}
                {digerBorc > 0 && <tr><td className="px-3 py-2">Diğer</td><td className="px-3 py-2 text-right">{para(digerBorc)}</td><td className="px-3 py-2 text-right">{taksitler.diger}</td><td className="px-3 py-2 text-right">{plan?.kalemler.find(k => k.anahtar === 'diger') ? para(plan.kalemler.find(k => k.anahtar === 'diger').esitTaksit) + ' TL' : '—'}</td></tr>}
                {plakaBorc > 0 && <tr><td className="px-3 py-2">Plaka</td><td className="px-3 py-2 text-right">{para(plakaBorc)}</td><td className="px-3 py-2 text-right">{taksitler.plaka}</td><td className="px-3 py-2 text-right">{plan?.kalemler.find(k => k.anahtar === 'plaka') ? para(plan.kalemler.find(k => k.anahtar === 'plaka').esitTaksit) + ' TL' : '—'}</td></tr>}
              </tbody>
            </table>
          </div>

          {plan && (
            <>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <OzetSatir etiket="Toplam Anapara" deger={`${para(plan.anapara)} TL`} />
                <OzetSatir etiket="Tahmini Tecil Faizi" deger={`${para(plan.toplamFaiz)} TL`} />
                <OzetSatir etiket="Genel Toplam" deger={`${para(plan.toplamTutar)} TL`} />
              </div>
              <OdemePlaniBolumu plan={plan} acik={planAcik} setAcik={setPlanAcik}
                pdfHazirlaniyor={pdfHazirlaniyor} onPdf={pdfIndir} />
            </>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setAsama('borc')} disabled={islemde}
              className="inline-flex items-center gap-2 rounded-lg border border-blue-600/50 px-4 py-2 text-sm text-blue-100 hover:bg-blue-800/40 disabled:opacity-60">
              <ChevronLeft className="h-4 w-4" /> Geri
            </button>
            <button type="button" onClick={onayla} disabled={islemde}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60">
              {islemde ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Onayla
            </button>
            {islemde && !musteriModu && (
              <button type="button" onClick={islemiDurdur} disabled={durduruluyor}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-500/60 bg-rose-600/20 px-4 py-2 text-sm font-semibold text-rose-100 hover:bg-rose-600/40 disabled:opacity-60">
                <Square className="h-4 w-4" /> {durduruluyor ? 'Durduruluyor…' : 'Durdur'}
              </button>
            )}
          </div>
        </section>
      )}

      {/* Başarı */}
      {asama === 'basarili' && sonuc && (
        <section className="rounded-2xl border border-emerald-700/40 bg-emerald-500/10 p-5 text-sm text-emerald-100">
          <div className="flex items-center gap-2 text-base font-semibold text-emerald-200">
            <CheckCircle2 className="h-5 w-5" /> Başvuru alındı
          </div>
          <p className="mt-2">{sonuc.mesaj || 'Tecil dilekçeniz başarıyla alınmıştır.'}</p>
          <ul className="mt-3 space-y-1 text-emerald-100/90">
            <li>Vergi dairesi: <strong>{secilenVdAdi}</strong></li>
            <li>Toplam borç: <strong>{para(sonuc.toplamBorc)} TL</strong></li>
            {sonuc.telefon && <li>SMS gönderilen telefon: <strong>{sonuc.telefon}</strong></li>}
          </ul>
          <p className="mt-3 text-xs text-emerald-200/80">Diğer vergi dairelerine olan borçlar için başvuruyu tekrarlamanız gerekir.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {plan && (
              <button type="button" onClick={pdfIndir} disabled={pdfHazirlaniyor}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60">
                {pdfHazirlaniyor ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Ödeme Planı PDF
              </button>
            )}
            <button type="button" onClick={yenidenBaslat}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500">
              Yeni Başvuru
            </button>
          </div>
        </section>
      )}

      {/* SMS kodu */}
      {sms.acik && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <section role="dialog" aria-modal="true" aria-label="SMS doğrulama"
            className="w-full max-w-md rounded-2xl border border-blue-700/50 bg-blue-950 p-5 text-white shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-lg font-semibold">SMS Doğrulama</h3>
              <button type="button" onClick={smsIptal} aria-label="Kapat" className="rounded-lg p-1 text-blue-300 hover:bg-white/10"><X className="h-5 w-5" /></button>
            </div>
            <p className="mt-3 text-sm text-blue-200">
              Başvuruyu tamamlamak için <strong>{sms.telefon || 'kayıtlı'}</strong> numarasına gelen 6 haneli kodu girin.
            </p>
            <input value={smsKod} onChange={e => setSmsKod(e.target.value)} inputMode="numeric" maxLength={6} autoFocus
              placeholder="______"
              className="mt-4 w-full rounded-lg border border-blue-700/50 bg-blue-900/60 px-3 py-3 text-center text-2xl tracking-[0.5em] text-white" />
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={smsIptal}
                className="rounded-lg border border-blue-600/50 px-4 py-2 text-sm text-blue-100 hover:bg-blue-800/40">İptal</button>
              <button type="button" onClick={smsOnayla} disabled={String(smsKod).replace(/\D/g, '').length !== 6}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60">
                <CheckCircle2 className="h-4 w-4" /> Onayla
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

function TaksitSatiri({ etiket, tutar, secili, secenekler, onChange, disabled }) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-blue-800/50 bg-blue-950/40 p-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <div className="text-sm text-blue-100">{etiket}</div>
        <div className="text-xs text-blue-300">{para(tutar)} TL</div>
      </div>
      <label className="flex items-center gap-2 text-sm text-blue-200">
        <span className="text-xs text-blue-300">Taksit</span>
        <select value={secili} onChange={e => onChange(e.target.value)} disabled={disabled}
          className="rounded-lg border border-blue-700/40 bg-blue-950/60 px-3 py-1.5 text-white disabled:opacity-70">
          <option value="">Seçiniz</option>
          {secenekler.map(n => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
    </div>
  )
}

function OzetSatir({ etiket, deger }) {
  return (
    <div className="rounded-lg border border-blue-800/50 bg-blue-950/40 px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-blue-400">{etiket}</div>
      <div className="text-sm text-blue-100">{deger || '—'}</div>
    </div>
  )
}

// Seçilen taksit sayılarına göre hesaplanan tahmini ödeme planı.
function OdemePlaniBolumu({ plan, acik, setAcik, pdfHazirlaniyor, onPdf }) {
  const [tumu, setTumu] = useState(false)
  if (!plan) return null
  const tekKalem = plan.kalemler.length === 1
  const tablo = plan.kalemler.length > 1 ? plan.aylik : plan.kalemler[0].satirlar
  const gosterilecek = tumu ? tablo : tablo.slice(0, 12)
  return (
    <div className="mt-4 rounded-xl border border-blue-800/50 bg-blue-950/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-white">Ödenecek Taksitler (Tahmini)</div>
          <div className="text-[11px] text-blue-400">
            Yıllık %18 tecil faizi · İlk taksit Şubat 2027, taksitler ayın son günü
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setAcik(a => !a)}
            className="rounded-lg border border-blue-600/50 px-3 py-1.5 text-xs text-blue-100 hover:bg-blue-800/40">
            {acik ? 'Tabloyu Gizle' : 'Taksit Tablosu'}
          </button>
          <button type="button" onClick={onPdf} disabled={pdfHazirlaniyor}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-60">
            {pdfHazirlaniyor ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} PDF Döküm
          </button>
        </div>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {plan.kalemler.map(k => (
          <div key={k.anahtar} className="rounded-lg border border-blue-800/50 bg-blue-900/30 px-3 py-2">
            <div className="text-[11px] uppercase tracking-wide text-blue-400">{k.etiket}</div>
            <div className="text-sm text-blue-100">{k.taksit} taksit · {para(k.esitTaksit)} TL/ay</div>
            <div className="text-[11px] text-blue-400">Faiz: {para(k.toplamFaiz)} TL</div>
          </div>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-blue-300">
        <span>Toplam anapara: <strong className="text-blue-100">{para(plan.anapara)} TL</strong></span>
        <span>Toplam faiz: <strong className="text-blue-100">{para(plan.toplamFaiz)} TL</strong></span>
        <span>Genel toplam: <strong className="text-emerald-200">{para(plan.toplamTutar)} TL</strong></span>
      </div>

      {acik && (
        <div className="mt-3">
          {!tekKalem && <div className="mb-1 text-[11px] text-blue-400">Aylık birleşik ödeme (tüm borç türleri)</div>}
          <div className="max-h-80 overflow-y-auto rounded-lg border border-blue-800/50">
            <table className="w-full min-w-max text-left text-xs">
              <thead className="sticky top-0 bg-blue-950/95 text-[11px] uppercase tracking-wide text-blue-300">
                <tr>
                  <th className="px-2 py-1.5">No</th>
                  <th className="px-2 py-1.5 text-right">Vade</th>
                  <th className="px-2 py-1.5 text-right">Taksit</th>
                  <th className="px-2 py-1.5 text-right">Faiz</th>
                  <th className="px-2 py-1.5 text-right">Anapara</th>
                  {tekKalem && <th className="px-2 py-1.5 text-right">Kalan</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-blue-800/40 text-blue-100">
                {gosterilecek.map(s => (
                  <tr key={s.no}>
                    <td className="px-2 py-1">{s.no}</td>
                    <td className="px-2 py-1 text-right">{s.vadeYazi}</td>
                    <td className="px-2 py-1 text-right font-medium">{para(s.tutar)}</td>
                    <td className="px-2 py-1 text-right text-blue-300">{para(s.faiz)}</td>
                    <td className="px-2 py-1 text-right text-blue-300">{para(s.anapara)}</td>
                    {tekKalem && <td className="px-2 py-1 text-right text-blue-400">{para(s.kalan)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {tablo.length > 12 && (
            <button type="button" onClick={() => setTumu(t => !t)}
              className="mt-2 text-xs text-blue-300 underline hover:text-blue-100">
              {tumu ? 'Daha az göster' : `Tüm ${tablo.length} taksiti göster`}
            </button>
          )}
        </div>
      )}

      <p className="mt-2 text-[11px] text-blue-400">
        Bu plan tahminidir; kesin ödeme planını DVS, tecil dosyanız oluştuktan sonra üretir.
      </p>
    </div>
  )
}

const ADIM_ETIKET = {
  'dvs-girisi': 'Dijital Vergi Dairesi girişi yapılıyor…',
  'luca-girisi': 'Giriş yapılıyor…',
  'tedbir-onkontrol': 'Ön kontrol yapılıyor…',
  'on-kontrol-okunuyor': 'Ön kontrol okunuyor…',
  'on-kontrol': 'Ön kontrol okunuyor…',
  'vergi-daireleri-okunuyor': 'Vergi daireleri alınıyor…',
  'vergi-daireleri': 'Vergi daireleri alınıyor…',
  'borc-sorgulaniyor': 'Borç sorgulanıyor…',
  'borc-sorgulama': 'Borç sorgulanıyor…',
  'sms-gonderiliyor': 'SMS gönderiliyor…',
  'sms-kodu-bekliyor': 'SMS kodu bekleniyor…',
  'dilekce-kaydediliyor': 'Dilekçe kaydediliyor…',
  'tamamlandi': 'Tamamlandı',
}
function adimEtiket(adim) {
  if (!adim) return ''
  return ADIM_ETIKET[adim] || adim
}
