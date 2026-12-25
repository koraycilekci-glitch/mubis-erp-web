import { useEffect, useState } from 'react'
import { Loader2, RefreshCw, Eye, Download, X, FileText, ShieldCheck, AlertTriangle, CheckCircle2, Info } from 'lucide-react'
import { supabase } from '../lib/supabase'

// e-Yoklama ve e-Denetim tutanaklari (Dijital Vergi Dairesi > Bilgilerim >
// e-Yoklamalarim). "e-Yoklama Sorgulama" / "e-Denetim Tutanaklari" dugmeleri
// VPS uzerinde DVS'ye baglanip listeyi ve tutanak PDF'lerini indirir
// (Cloudflare /api/eyoklama-sorgula -> VPS eyoklama-sorgula isi -> sonuc burada).
const TURLER = {
  yoklama: { etiket: 'e-Yoklama', dbTur: 'eyoklama', baslik: 'e-Yoklama Tutanakları' },
  denetim: { etiket: 'e-Denetim', dbTur: 'edenetim', baslik: 'e-Denetim Tutanakları' },
}

const bosVeri = () => ({ yoklamalar: [], denetimler: [], sonSorgu: {}, yukleniyor: true, hata: false })

const tarihYaz = (deger) => {
  if (!deger) return ''
  try {
    const d = new Date(deger)
    if (Number.isNaN(d.getTime())) return String(deger)
    return d.toLocaleString('tr-TR')
  } catch { return String(deger) }
}

export default function EYoklamaPaneli({ clientId }) {
  const [veri, setVeri] = useState(bosVeri)
  const [islem, setIslem] = useState(null) // { tur, ilerleme }
  const [mesaj, setMesaj] = useState(null) // { tip: 'ok' | 'bilgi' | 'hata', metin }
  const [izleyici, setIzleyici] = useState(null) // { file_url, dosyaAdi }

  const yukle = async () => {
    const id = Number(clientId)
    if (!Number.isSafeInteger(id) || id <= 0) {
      setVeri({ ...bosVeri(), yukleniyor: false, hata: true })
      return
    }
    try {
      // 2.8.458: Sonuçlar ai_data tablosunda (data_type=eyoklama|edenetim) tutulur.
      // Bu tablo RLS nedeniyle istemciden okunamayabilir; API üzerinden okunur.
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) throw new Error('Oturum doğrulanamadı.')
      const yetki = session.access_token
      const [yoklamaRes, denetimRes] = await Promise.all([
        fetch(`/api/eyoklama-sorgula?clientId=${id}&tur=yoklama`, { headers: { Authorization: `Bearer ${yetki}` }, cache: 'no-store' }),
        fetch(`/api/eyoklama-sorgula?clientId=${id}&tur=denetim`, { headers: { Authorization: `Bearer ${yetki}` }, cache: 'no-store' }),
      ])
      const yj = await yoklamaRes.json().catch(() => ({}))
      const dj = await denetimRes.json().catch(() => ({}))
      if (!yoklamaRes.ok || !denetimRes.ok) throw new Error(yj.error || dj.error || 'e-Yoklama sonuçları alınamadı.')
      setVeri({
        yoklamalar: Array.isArray(yj.kayitlar) ? yj.kayitlar : [],
        denetimler: Array.isArray(dj.kayitlar) ? dj.kayitlar : [],
        sonSorgu: { yoklama: yj.son_basarili_sorgu || '', denetim: dj.son_basarili_sorgu || '' },
        yukleniyor: false,
        hata: false,
      })
    } catch {
      setVeri({ ...bosVeri(), yukleniyor: false, hata: true })
    }
  }

  useEffect(() => {
    setVeri(bosVeri())
    setMesaj(null)
    setIslem(null)
    setIzleyici(null)
    void yukle()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId])

  const sorgula = async (tur) => {
    if (islem) return
    const id = Number(clientId)
    const etiket = TURLER[tur].etiket
    setIslem({ tur, ilerleme: 'Sorgu başlatılıyor…' })
    setMesaj(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session?.access_token) throw new Error('Oturum doğrulanamadı.')
      const yetki = session.access_token
      const baslat = await fetch('/api/eyoklama-sorgula', {
        method: 'POST',
        headers: { Authorization: `Bearer ${yetki}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: id, tur }),
      })
      const baslatVeri = await baslat.json().catch(() => ({}))
      if (!baslat.ok || !baslatVeri.isId) throw new Error(baslatVeri.error || 'Sorgu başlatılamadı.')

      const isId = baslatVeri.isId
      const baslangic = Date.now()
      let bitti = false
      while (Date.now() - baslangic < 8 * 60 * 1000) {
        await new Promise(r => setTimeout(r, 3000))
        const r = await fetch(`/api/eyoklama-sorgula?id=${encodeURIComponent(isId)}&clientId=${id}&tur=${tur}`, {
          headers: { Authorization: `Bearer ${yetki}` },
        })
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'Sorgu durumu alınamadı.')
        if (j.durum === 'calisiyor') {
          setIslem({ tur, ilerleme: j.adim ? `${j.adim}${j.yuzde != null ? ` (%${j.yuzde})` : ''}…` : 'Sorgu sürüyor…' })
          continue
        }
        if (j.durum === 'bitti') {
          await yukle()
          const sayi = Number(j.kayitSayisi) || 0
          const hatalar = Array.isArray(j.hatalar) ? j.hatalar : []
          if (hatalar.length) {
            setMesaj({ tip: sayi ? 'bilgi' : 'hata', metin: `${etiket}: ${sayi} tutanak kaydedildi. ${hatalar.join(' ')}` })
          } else if (sayi) {
            setMesaj({ tip: 'ok', metin: `${etiket}: ${sayi} tutanak indirildi.` })
          } else {
            setMesaj({ tip: 'bilgi', metin: `${etiket}: bu mükellef için tutanak bulunamadı.` })
          }
          bitti = true
          break
        }
        throw new Error(j.error || 'Sorgu tamamlanamadı.')
      }
      if (!bitti) throw new Error('Sorgu zaman aşımına uğradı. Biraz sonra tekrar deneyin.')
    } catch (e) {
      setMesaj({ tip: 'hata', metin: e.message || 'Sorgu tamamlanamadı.' })
    } finally {
      setIslem(null)
    }
  }

  const sonSorguMetni = (tur) => {
    const t = veri.sonSorgu?.[tur]
    return t ? `Son sorgu: ${tarihYaz(t)}` : 'Henüz sorgu yapılmadı.'
  }

  const belgeHucre = (r) => (
    r.file_url ? (
      <span className="inline-flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setIzleyici({ file_url: r.file_url, dosyaAdi: r.dosyaAdi || 'tutanak.pdf' })}
          title="Görüntüle"
          aria-label="Görüntüle"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-blue-600/50 bg-blue-800/50 text-blue-100 hover:bg-blue-600 hover:text-white"
        >
          <Eye className="h-4 w-4" />
        </button>
        <a
          href={r.file_url}
          download={r.dosyaAdi || 'tutanak.pdf'}
          target="_blank"
          rel="noreferrer"
          title="İndir"
          aria-label="İndir"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-blue-600/50 bg-blue-800/50 text-blue-100 hover:bg-blue-600 hover:text-white"
        >
          <Download className="h-4 w-4" />
        </a>
      </span>
    ) : (
      <span className="text-[11px] text-amber-300">Belge indirilemedi</span>
    )
  )

  const yoklamaTablosu = (
    <div className="overflow-x-auto rounded-xl border border-blue-700/40">
      <table className="w-full min-w-[720px] text-left text-xs">
        <thead className="bg-blue-950/70 text-[11px] uppercase tracking-wide text-blue-300">
          <tr>
            <th className="px-3 py-2 font-semibold">Vergi Dairesi</th>
            <th className="px-3 py-2 font-semibold">Yoklama Kodu</th>
            <th className="px-3 py-2 font-semibold">Yoklama Türü</th>
            <th className="px-3 py-2 font-semibold">Yoklama Tarihi</th>
            <th className="px-3 py-2 font-semibold">Belge</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-blue-800/40">
          {veri.yoklamalar.map((r, i) => (
            <tr key={r.ykodu || i} className="text-blue-100 hover:bg-blue-800/20">
              <td className="px-3 py-2">{r.vdKoduText || r.vdkodu || '-'}</td>
              <td className="px-3 py-2 font-mono text-[11px]">{r.ykodu || '-'}</td>
              <td className="px-3 py-2">{r.yoklamaTuruText || '-'}</td>
              <td className="whitespace-nowrap px-3 py-2">{r.tarih || '-'}</td>
              <td className="px-3 py-2">{belgeHucre(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )

  const denetimTablosu = (
    <div className="overflow-x-auto rounded-xl border border-blue-700/40">
      <table className="w-full min-w-[760px] text-left text-xs">
        <thead className="bg-blue-950/70 text-[11px] uppercase tracking-wide text-blue-300">
          <tr>
            <th className="px-3 py-2 font-semibold">Denetim Belge Kodu</th>
            <th className="px-3 py-2 font-semibold">Denetim Adı</th>
            <th className="px-3 py-2 font-semibold">Denetim Türü</th>
            <th className="px-3 py-2 font-semibold">Denetim Tarihi</th>
            <th className="px-3 py-2 font-semibold">Belge</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-blue-800/40">
          {veri.denetimler.map((r, i) => (
            <tr key={r.bkodu || i} className="text-blue-100 hover:bg-blue-800/20">
              <td className="px-3 py-2 font-mono text-[11px]">{r.bkodu || '-'}</td>
              <td className="px-3 py-2">{r.dadi || '-'}</td>
              <td className="px-3 py-2">{r.dturuText || '-'}</td>
              <td className="whitespace-nowrap px-3 py-2">{r.dtarih || '-'}</td>
              <td className="px-3 py-2">{belgeHucre(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )

  return (
    <div>
      <div className="mb-3 grid gap-2 sm:grid-cols-2">
        <div className="rounded-xl border border-blue-700/30 bg-blue-900/30 px-3 py-2 text-xs text-blue-300">
          <span className="font-semibold text-blue-100">e-Yoklama Tutanakları</span>
          <span className="ml-2">{sonSorguMetni('yoklama')}</span>
        </div>
        <div className="rounded-xl border border-blue-700/30 bg-blue-900/30 px-3 py-2 text-xs text-blue-300">
          <span className="font-semibold text-blue-100">e-Denetim Tutanakları</span>
          <span className="ml-2">{sonSorguMetni('denetim')}</span>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => sorgula('yoklama')}
          disabled={!!islem}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
        >
          {islem?.tur === 'yoklama' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          {islem?.tur === 'yoklama' ? 'e-Yoklama Sorgulanıyor…' : 'e-Yoklama Sorgulama'}
        </button>
        <button
          type="button"
          onClick={() => sorgula('denetim')}
          disabled={!!islem}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
        >
          {islem?.tur === 'denetim' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
          {islem?.tur === 'denetim' ? 'e-Denetim Sorgulanıyor…' : 'e-Denetim Tutanakları'}
        </button>
      </div>

      {islem?.ilerleme && (
        <p className="mb-2 flex items-center gap-2 text-xs text-blue-200" role="status">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {TURLER[islem.tur].etiket}: {islem.ilerleme}
        </p>
      )}
      {mesaj && (
        <p
          role={mesaj.tip === 'hata' ? 'alert' : 'status'}
          className={`mb-2 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
            mesaj.tip === 'hata'
              ? 'border-rose-500/40 bg-rose-900/30 text-rose-200'
              : mesaj.tip === 'ok'
                ? 'border-emerald-500/40 bg-emerald-900/30 text-emerald-200'
                : 'border-amber-500/40 bg-amber-900/30 text-amber-200'
          }`}
        >
          {mesaj.tip === 'hata' ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            : mesaj.tip === 'ok' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              : <Info className="mt-0.5 h-4 w-4 shrink-0" />}
          <span>{mesaj.metin}</span>
        </p>
      )}

      <section className="mt-4 rounded-2xl border border-blue-700/30 bg-blue-900/30 p-4">
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
          <FileText className="h-4 w-4 text-blue-300" />
          e-Yoklama Tutanakları
          <span className="rounded-full bg-blue-800/60 px-2 py-0.5 text-[11px] font-medium text-blue-200">{veri.yoklamalar.length}</span>
        </div>
        {veri.yoklamalar.length ? yoklamaTablosu : (
          <p className="text-xs text-blue-300">
            {veri.yukleniyor ? 'Yükleniyor…' : 'Bu müşteri için kayıtlı e-Yoklama tutanağı yok. “e-Yoklama Sorgulama” ile GİB’den sorgulayabilirsiniz.'}
          </p>
        )}
      </section>

      <section className="mt-4 rounded-2xl border border-blue-700/30 bg-blue-900/30 p-4">
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
          <ShieldCheck className="h-4 w-4 text-indigo-300" />
          e-Denetim Tutanakları
          <span className="rounded-full bg-blue-800/60 px-2 py-0.5 text-[11px] font-medium text-blue-200">{veri.denetimler.length}</span>
        </div>
        {veri.denetimler.length ? denetimTablosu : (
          <p className="text-xs text-blue-300">
            {veri.yukleniyor ? 'Yükleniyor…' : 'Bu müşteri için kayıtlı e-Denetim tutanağı yok. “e-Denetim Tutanakları” ile GİB’den sorgulayabilirsiniz.'}
          </p>
        )}
      </section>

      {veri.hata && (
        <p className="mt-2 px-1 text-xs text-amber-300" role="status">e-Yoklama sonuçlarına ulaşılamadı; durum doğrulanamadı.</p>
      )}

      {izleyici && <BelgeGoruntule belge={izleyici} onKapat={() => setIzleyici(null)} />}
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={onKapat}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Tutanak görüntüle"
        className="flex h-[90vh] w-full max-w-4xl flex-col rounded-2xl border border-blue-700/50 bg-blue-950 shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-blue-800/60 p-3">
          <div className="flex min-w-0 items-center gap-2 text-white">
            <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-400" />
            <span className="truncate text-sm font-medium">{belge.dosyaAdi || 'Tutanak'}</span>
          </div>
          <div className="flex shrink-0 gap-2">
            <a
              href={belge.file_url}
              target="_blank"
              rel="noreferrer"
              download={belge.dosyaAdi || 'tutanak.pdf'}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-500"
            >
              <Download className="h-4 w-4" /> İndir
            </a>
            <button type="button" onClick={onKapat} aria-label="Kapat" className="rounded-lg p-1.5 text-blue-200 hover:bg-white/10">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        <iframe title="Tutanak" src={belge.file_url} className="h-full w-full flex-1 rounded-b-2xl bg-white" />
      </section>
    </div>
  )
}
