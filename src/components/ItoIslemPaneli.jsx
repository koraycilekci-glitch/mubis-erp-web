import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, CreditCard, ExternalLink, Loader2, Search, ShieldCheck, Square } from 'lucide-react'
import {
  ITO_BELGE_DILLERI, ITO_EPOSTA_SAGLAYICILARI, ITO_KULLANIM_AMACLARI,
  getItoMukerrerNo, itoIsiDurdur, itoOdemeyeGec, itoSorgula, setItoMukerrerNo,
} from '../services/itoService'

const para = n => (Number(n) || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const musteriAdi = c => c?.company || c?.name || c?.shortName || 'Müşteri'
const kimlikNo = c => c?.vkn || c?.taxNo || c?.tc || ''

// İTO (İstanbul Ticaret Odası) faaliyet belgesi ve aidat sorgulama/ödeme.
// Sorgulama ve ödeme adımları yerel yardımcı programda yürütülür; son adımda
// banka ödeme penceresi açık bırakılır, kart bilgisi kullanıcı tarafından
// girilir (Mubis'e girilmez/saklanmaz).
export default function ItoIslemPaneli({ clientId, client, musteriModu = false }) {
  const [tur, setTur] = useState('faaliyet')
  const [sicilNo, setSicilNo] = useState(client?.ticaretSicilNo || client?.ticaret_sicil_no || '')
  const [mukerrerNo, setMukerrerNo] = useState('')
  const [dil, setDil] = useState(ITO_BELGE_DILLERI[0])
  const [amac, setAmac] = useState(ITO_KULLANIM_AMACLARI[0])
  const [adSoyad, setAdSoyad] = useState(musteriAdi(client))
  const [telefon, setTelefon] = useState(client?.phone || client?.telefon || client?.whatsapp || '')
  const [epostaKullanici, setEpostaKullanici] = useState('')
  const [epostaSaglayici, setEpostaSaglayici] = useState(ITO_EPOSTA_SAGLAYICILARI[0])
  const [epostaDomain, setEpostaDomain] = useState('')
  const [kosullar, setKosullar] = useState(false)
  const [asama, setAsama] = useState('giris') // giris | sonuc | odeme-hazir
  const [sorgu, setSorgu] = useState(null)
  const [secilenUnvan, setSecilenUnvan] = useState('')
  const [islemde, setIslemde] = useState(false)
  const [durduruluyor, setDurduruluyor] = useState(false)
  const [hata, setHata] = useState('')
  const [bilgi, setBilgi] = useState('')
  const [bankaUrl, setBankaUrl] = useState('')

  useEffect(() => {
    if (!clientId) return
    let iptal = false
    getItoMukerrerNo(clientId).then(v => { if (!iptal) setMukerrerNo(v || '') }).catch(() => {})
    return () => { iptal = true }
  }, [clientId])

  useEffect(() => {
    const t = String(client?.email || '').trim()
    const m = /^([^@\s]+)@([^@\s]+)$/.exec(t)
    if (m) {
      setEpostaKullanici(m[1])
      if (ITO_EPOSTA_SAGLAYICILARI.includes(m[2].toLowerCase())) setEpostaSaglayici(m[2].toLowerCase())
      else { setEpostaSaglayici('Diğer'); setEpostaDomain(m[2]) }
    }
  }, [client?.email])

  const eposta = useMemo(() => {
    const k = String(epostaKullanici || '').trim()
    if (!k) return ''
    const d = epostaSaglayici === 'Diğer' ? String(epostaDomain || '').trim() : epostaSaglayici
    return d ? `${k}@${d}` : ''
  }, [epostaKullanici, epostaSaglayici, epostaDomain])

  const temizle = () => { setHata(''); setBilgi(''); setBankaUrl('') }

  const durdur = async () => {
    setDurduruluyor(true)
    await itoIsiDurdur()
    setBilgi('Durdurma isteği gönderildi…')
  }

  const sorgula = async () => {
    if (!sicilNo.trim()) { setHata('Ticaret sicil numarası gerekli.'); return }
    temizle(); setIslemde(true)
    try {
      if (mukerrerNo.trim()) await setItoMukerrerNo(clientId, mukerrerNo.trim()).catch(() => {})
      const r = await itoSorgula({
        tur, ticaretSicilNo: sicilNo, mukerrerNo,
        musteriAdi: musteriAdi(client), dil,
        amac: amac === 'Seçiniz' ? '' : amac,
      })
      setSorgu(r)
      setSecilenUnvan('')
      setAsama('sonuc')
      if (r.ayniSayfada) setHata('Sorgu sonucu okunamadı. Sicil/mükerrer numarasını kontrol edin.')
    } catch (e) {
      setHata(e?.message || 'Sorgulama başarısız.')
    } finally { setIslemde(false) }
  }

  const odemeyeGec = async () => {
    if (!kosullar) { setHata('Genel kural ve koşulları onaylamanız gerekir.'); return }
    if (!eposta) { setHata('Geçerli bir e-posta adresi girin.'); return }
    if (!adSoyad.trim()) { setHata('Ad ve soyad / ünvan gerekli.'); return }
    if (!telefon.trim()) { setHata('Cep telefonu gerekli.'); return }
    temizle(); setIslemde(true)
    try {
      const r = await itoOdemeyeGec({
        tur, ticaretSicilNo: sicilNo, mukerrerNo,
        musteriAdi: musteriAdi(client), unvan: secilenUnvan || musteriAdi(client),
        dil, amac: amac === 'Seçiniz' ? '' : amac, adSoyad, telefon, eposta,
      })
      if (r?.ok === false && r?.asama === 'unvan-secimi') {
        setSorgu(s => ({ ...s, secenekler: { satirlar: r.secenekler || [], radyolar: [] } }))
        setHata('Birden fazla ünvan bulundu; doğru ünvanı seçip tekrar deneyin.')
        return
      }
      setBankaUrl(r?.bankaUrl || '')
      setAsama('odeme-hazir')
    } catch (e) {
      setHata(e?.message || 'Ödeme adımına geçilemedi.')
    } finally { setIslemde(false) }
  }

  const yeniden = () => { setAsama('giris'); setSorgu(null); setSecilenUnvan(''); setKosullar(false); temizle() }

  if (!clientId) return <div className="rounded-2xl border border-blue-700/30 bg-blue-900/30 p-6 text-sm text-blue-200">İşlem için önce bir müşteri seçin.</div>

  const unvanlar = sorgu?.secenekler?.satirlar?.length
    ? sorgu.secenekler.satirlar
    : (sorgu?.secenekler?.radyolar || []).map(r => r.etiket)
  const borclar = sorgu?.borclar || []
  const toplam = sorgu?.toplam || 0

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-blue-700/30 bg-blue-900/30 p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2 text-white">
          <ShieldCheck className="h-5 w-5 text-blue-300" />
          <span className="font-semibold">İTO İşlemleri</span>
          <span className="rounded-md border border-blue-600/40 bg-blue-950/50 px-2 py-0.5 text-[11px] text-blue-300">İstanbul Ticaret Odası</span>
        </div>
        <p className="mt-1 text-xs text-blue-300">Faaliyet belgesi (e-imzalı) ve aidat sorgulama/ödeme işlemleri.</p>
      </div>

      {hata && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-700/40 bg-rose-500/10 p-3 text-sm text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span className="flex-1">{hata}</span>
        </div>
      )}
      {bilgi && (
        <div role="status" className="flex items-start gap-2 rounded-xl border border-blue-600/40 bg-blue-500/10 p-3 text-sm text-blue-100">
          <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" /><span>{bilgi}</span>
        </div>
      )}

      {asama === 'giris' && (
        <section className="rounded-2xl border border-blue-700/30 bg-blue-900/30 p-4 sm:p-5">
          <div className="flex flex-wrap gap-2">
            {[{ id: 'faaliyet', ad: 'Faaliyet Belgesi' }, { id: 'aidat', ad: 'Aidat Sorgulama / Ödeme' }].map(t => (
              <button key={t.id} type="button" onClick={() => { setTur(t.id); temizle() }}
                className={`rounded-xl px-4 py-2 text-sm font-medium transition ${tur === t.id ? 'bg-blue-600 text-white' : 'border border-blue-700/40 bg-blue-950/40 text-blue-200 hover:bg-blue-800/40'}`}>
                {t.ad}
              </button>
            ))}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="block text-sm text-blue-200">
              <span className="mb-1 block text-xs text-blue-300">Ticaret Sicil No *</span>
              <input value={sicilNo} onChange={e => setSicilNo(e.target.value)} placeholder="Örn: 222481"
                className="w-full rounded-lg border border-blue-700/40 bg-blue-950/60 px-3 py-2 text-white placeholder:text-blue-400/60" />
            </label>
            <label className="block text-sm text-blue-200">
              <span className="mb-1 block text-xs text-blue-300">Mükerrer No</span>
              <input value={mukerrerNo} onChange={e => setMukerrerNo(e.target.value)} placeholder="Boş bırakılabilir"
                className="w-full rounded-lg border border-blue-700/40 bg-blue-950/60 px-3 py-2 text-white placeholder:text-blue-400/60" />
            </label>
            {tur === 'faaliyet' && (
              <>
                <label className="block text-sm text-blue-200">
                  <span className="mb-1 block text-xs text-blue-300">Belge Dili</span>
                  <select value={dil} onChange={e => setDil(e.target.value)}
                    className="w-full rounded-lg border border-blue-700/40 bg-blue-950/60 px-3 py-2 text-white">
                    {ITO_BELGE_DILLERI.map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                </label>
                <label className="block text-sm text-blue-200">
                  <span className="mb-1 block text-xs text-blue-300">Nefes Kredisi için</span>
                  <select value={amac} onChange={e => setAmac(e.target.value)}
                    className="w-full rounded-lg border border-blue-700/40 bg-blue-950/60 px-3 py-2 text-white">
                    {ITO_KULLANIM_AMACLARI.map(a => <option key={a} value={a}>{a}</option>)}
                  </select>
                </label>
              </>
            )}
          </div>

          <div className="mt-3 rounded-xl border border-blue-800/50 bg-blue-950/40 p-3 text-sm text-blue-100">
            <div className="text-[11px] uppercase tracking-wide text-blue-400">Mükellef</div>
            <div>{musteriAdi(client)} {kimlikNo(client) && <span className="font-mono text-xs text-blue-300">· {kimlikNo(client)}</span>}</div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" onClick={sorgula} disabled={islemde}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60">
              {islemde ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Sorgula
            </button>
            {islemde && !musteriModu && (
              <button type="button" onClick={durdur} disabled={durduruluyor}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-500/60 bg-rose-600/20 px-4 py-2 text-sm font-semibold text-rose-100 hover:bg-rose-600/40 disabled:opacity-60">
                <Square className="h-4 w-4" /> {durduruluyor ? 'Durduruluyor…' : 'Durdur'}
              </button>
            )}
          </div>
          <p className="mt-3 text-[11px] text-blue-400">
            İşlem bu bilgisayardaki Mubis yardımcı programı üzerinden yürütülür. Ödeme adımında açılan banka penceresinde kart bilgilerini siz girersiniz.
          </p>
        </section>
      )}

      {asama === 'sonuc' && (
        <section className="rounded-2xl border border-blue-700/30 bg-blue-900/30 p-4 sm:p-5">
          <h3 className="text-base font-semibold text-white">Sorgu Sonucu</h3>

          {unvanlar.length > 1 && (
            <div className="mt-3">
              <div className="mb-1 text-xs text-blue-300">Birden fazla ünvan bulundu — işlem yapılacak ünvanı seçin:</div>
              <select value={secilenUnvan} onChange={e => setSecilenUnvan(e.target.value)}
                className="w-full rounded-lg border border-blue-700/40 bg-blue-950/60 px-3 py-2 text-white">
                <option value="">Seçiniz</option>
                {unvanlar.map((u, i) => <option key={i} value={u}>{u}</option>)}
              </select>
            </div>
          )}
          {unvanlar.length === 1 && (
            <div className="mt-2 text-sm text-blue-100">{unvanlar[0]}</div>
          )}

          {borclar.length > 0 && (
            <div className="mt-4 overflow-x-auto rounded-xl border border-blue-800/50">
              <table className="w-full min-w-max text-left text-sm">
                <thead className="bg-blue-950/70 text-xs uppercase tracking-wide text-blue-300">
                  <tr><th className="px-3 py-2">Kayıt</th><th className="px-3 py-2 text-right">Tutar</th></tr>
                </thead>
                <tbody className="divide-y divide-blue-800/40 text-blue-100">
                  {borclar.map((b, i) => (
                    <tr key={i}><td className="px-3 py-2">{b.metin}</td><td className="px-3 py-2 text-right">{b.tutar ? para(b.tutar) + ' TL' : '—'}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {toplam > 0 && <div className="mt-2 text-right text-sm text-white">Ödenecek toplam: <strong>{para(toplam)} TL</strong></div>}
          {!toplam && sorgu?.tutar > 0 && <div className="mt-2 text-right text-sm text-white">Belge/İşlem tutarı: <strong>{para(sorgu.tutar)} TL</strong></div>}
          {sorgu?.borcVar && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-600/40 bg-amber-500/10 p-3 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>İTO kayıtlarında firmanın borcu bulunmaktadır. Borç, belge ücretinden ayrıdır; aidat borcunu İTO "Aidat Sorgulama / Ödeme" ekranından kapatabilirsiniz.</span>
            </div>
          )}
          {!unvanlar.length && !borclar.length && !(sorgu?.tutar > 0) && (
            <p className="mt-2 text-sm text-amber-200">Sonuç bulunamadı. Sicil/mükerrer numarasını kontrol edin.</p>
          )}

          <div className="mt-5 rounded-xl border border-blue-800/50 bg-blue-950/40 p-3">
            <div className="text-sm font-semibold text-white">İletişim Bilgileri</div>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <label className="block text-sm text-blue-200">
                <span className="mb-1 block text-xs text-blue-300">Ad ve Soyad / Ünvan *</span>
                <input value={adSoyad} onChange={e => setAdSoyad(e.target.value)}
                  className="w-full rounded-lg border border-blue-700/40 bg-blue-950/60 px-3 py-2 text-white" />
              </label>
              <label className="block text-sm text-blue-200">
                <span className="mb-1 block text-xs text-blue-300">Cep Telefonu *</span>
                <input value={telefon} onChange={e => setTelefon(e.target.value)} placeholder="05xx xxx xx xx"
                  className="w-full rounded-lg border border-blue-700/40 bg-blue-950/60 px-3 py-2 text-white" />
              </label>
              <div className="block text-sm text-blue-200">
                <span className="mb-1 block text-xs text-blue-300">E-posta Adresi *</span>
                <div className="flex items-center gap-1">
                  <input value={epostaKullanici} onChange={e => setEpostaKullanici(e.target.value)} placeholder="Kullanıcı Adı"
                    className="min-w-0 flex-1 rounded-lg border border-blue-700/40 bg-blue-950/60 px-3 py-2 text-white" />
                  <span className="text-blue-300">@</span>
                  <select value={epostaSaglayici} onChange={e => setEpostaSaglayici(e.target.value)}
                    className="rounded-lg border border-blue-700/40 bg-blue-950/60 px-2 py-2 text-white">
                    {ITO_EPOSTA_SAGLAYICILARI.map(s => <option key={s} value={s}>{s}</option>)}
                    <option value="Diğer">Diğer</option>
                  </select>
                </div>
                {epostaSaglayici === 'Diğer' && (
                  <input value={epostaDomain} onChange={e => setEpostaDomain(e.target.value)} placeholder="Domain (ornek.com)"
                    className="mt-1 w-full rounded-lg border border-blue-700/40 bg-blue-950/60 px-3 py-2 text-white" />
                )}
              </div>
            </div>
            <label className="mt-3 flex items-start gap-2 text-xs text-blue-200">
              <input type="checkbox" checked={kosullar} onChange={e => setKosullar(e.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-500" />
              <span><strong className="text-blue-100">Genel Kurallar ve Koşullar</strong>'ın doğruluğunu onaylıyorum. (zorunlu)</span>
            </label>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" onClick={yeniden} disabled={islemde}
              className="rounded-lg border border-blue-600/50 px-4 py-2 text-sm text-blue-100 hover:bg-blue-800/40 disabled:opacity-60">Geri</button>
            <button type="button" onClick={odemeyeGec} disabled={islemde || !kosullar}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60">
              {islemde ? <Loader2 className="h-4 w-4 animate-spin" /> : <CreditCard className="h-4 w-4" />} İşleme Devam Et ve Öde
            </button>
            {islemde && !musteriModu && (
              <button type="button" onClick={durdur} disabled={durduruluyor}
                className="inline-flex items-center gap-2 rounded-lg border border-rose-500/60 bg-rose-600/20 px-4 py-2 text-sm font-semibold text-rose-100 hover:bg-rose-600/40 disabled:opacity-60">
                <Square className="h-4 w-4" /> {durduruluyor ? 'Durduruluyor…' : 'Durdur'}
              </button>
            )}
          </div>
        </section>
      )}

      {asama === 'odeme-hazir' && (
        <section className="rounded-2xl border border-emerald-700/40 bg-emerald-500/10 p-5 text-sm text-emerald-100">
          <div className="flex items-center gap-2 text-base font-semibold text-emerald-200">
            <CheckCircle2 className="h-5 w-5" /> Ödeme adımına geçildi
          </div>
          <p className="mt-2">{bankaUrl ? 'Banka ödeme penceresi açıldı.' : 'Ödeme penceresi açıldı.'} Açılan pencerede kart bilgilerinizi girip ödemeyi tamamlayın.</p>
          {bankaUrl && <p className="mt-1 break-all text-xs text-emerald-200/80">{bankaUrl}</p>}
          <p className="mt-3 text-xs text-emerald-200/80">Kart bilgileri Mubis'e girilmez ve kaydedilmez; doğrudan bankanın güvenli ödeme sayfasına yazılır.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {bankaUrl && (
              <a href={bankaUrl} target="_blank" rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500">
                <ExternalLink className="h-4 w-4" /> Ödeme Sayfasını Aç
              </a>
            )}
            <button type="button" onClick={yeniden}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500">
              Yeni İşlem
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
