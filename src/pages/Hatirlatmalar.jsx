// MUBIS - HATIRLATMALAR sayfasi (admin + personel)
// Musteri + tarih + baslik + not ile manuel hatirlatma kaydedilir; sol menu ve
// ana ekrandaki Hatirlatmalar karti buraya baglidir. Ana ekran, tarihinde kayitli
// hatirlatmalari uyari bandi olarak gosterir.
// Kayit yeri: app_settings.hatirlatmalar_v1 (ofis bazli JSON) — bkz. hatirlatmaService.js
import { useState, useEffect, useMemo, useRef } from 'react'
import { useAuth } from '../context/AuthContext'
import { useClients } from '../hooks/useClients'
import { clientDisplayName, sortClients } from '../utils/clientDisplay'
import {
  hatirlatmalariGetir, hatirlatmalariKaydet, hatirlatmaBugun,
  hatirlatmaTarihTR, hatirlatmaTarihNormalize
} from '../services/hatirlatmaService'
import { Bell, Pencil, Trash2, Save, X, CheckCircle2, CalendarDays } from 'lucide-react'

export default function Hatirlatmalar() {
  const { user } = useAuth()
  const { clients } = useClients()
  const formRef = useRef(null)

  const [liste, setListe] = useState([])
  const [yukleniyor, setYukleniyor] = useState(true)
  const [kaydediliyor, setKaydediliyor] = useState(false)
  const [mesaj, setMesaj] = useState(null) // { ok, t }
  const [filtreMusteri, setFiltreMusteri] = useState('') // '' = tumu | 'genel' | musteriId
  const [form, setForm] = useState({ id: null, musteriId: '', tarih: hatirlatmaBugun(), baslik: '', not: '' })

  const bugun = useMemo(() => hatirlatmaBugun(), [])

  const yukle = async () => {
    setYukleniyor(true)
    setListe(await hatirlatmalariGetir())
    setYukleniyor(false)
  }
  useEffect(() => { yukle() }, [])

  const gorunenListe = useMemo(() => {
    let l = liste
    if (filtreMusteri === 'genel') l = l.filter(h => !h.musteriId)
    else if (filtreMusteri) l = l.filter(h => String(h.musteriId) === String(filtreMusteri))
    // Tarihi en yakin olan en ustte; tarih yoksa en altta
    return [...l].sort((a, b) => {
      const at = a.tarih || '9999-12-31', bt = b.tarih || '9999-12-31'
      return at === bt ? String(a.olusturmaTs || '').localeCompare(String(b.olusturmaTs || '')) : at.localeCompare(bt)
    })
  }, [liste, filtreMusteri])

  const duzenleModu = Boolean(form.id)

  const formSifirla = () => setForm({ id: null, musteriId: '', tarih: hatirlatmaBugun(), baslik: '', not: '' })

  const kaydet = async () => {
    const baslik = String(form.baslik || '').trim()
    const tarih = hatirlatmaTarihNormalize(form.tarih)
    if (!baslik) { setMesaj({ ok: false, t: 'Başlık boş olamaz.' }); return }
    if (!tarih) { setMesaj({ ok: false, t: 'Geçerli bir tarih seçin.' }); return }
    setKaydediliyor(true)
    setMesaj(null)
    try {
      const mevcut = await hatirlatmalariGetir()
      const musteriId = form.musteriId ? Number(form.musteriId) : null
      const cl = musteriId ? clients.find(c => String(c.id) === String(musteriId)) : null
      let yeni
      if (duzenleModu) {
        yeni = mevcut.map(h => h.id === form.id
          ? { ...h, musteriId, musteriAd: cl ? clientDisplayName(cl) : '', baslik, not: String(form.not || '').trim(), tarih }
          : h)
      } else {
        yeni = [...mevcut, {
          id: `h${Date.now()}${Math.random().toString(36).slice(2, 7)}`,
          musteriId, musteriAd: cl ? clientDisplayName(cl) : '',
          baslik, not: String(form.not || '').trim(), tarih,
          olusturan: user?.id || null, olusturanAd: user?.name || user?.username || '',
          olusturmaTs: new Date().toISOString()
        }]
      }
      await hatirlatmalariKaydet(yeni)
      setListe(yeni)
      setMesaj({ ok: true, t: duzenleModu ? 'Hatırlatma güncellendi.' : 'Hatırlatma kaydedildi. Kaydedilen tarihte ana ekranda uyarı olarak görünecek.' })
      formSifirla()
    } catch (e) {
      setMesaj({ ok: false, t: e?.message || 'Kaydedilemedi.' })
    } finally { setKaydediliyor(false) }
  }

  const duzenle = (h) => {
    setForm({ id: h.id, musteriId: h.musteriId ? String(h.musteriId) : '', tarih: h.tarih || hatirlatmaBugun(), baslik: h.baslik || '', not: h.not || '' })
    setMesaj(null)
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const sil = async (h) => {
    if (!window.confirm(`"${h.baslik}" hatırlatması silinecek. Emin misiniz?`)) return
    try {
      const yeni = (await hatirlatmalariGetir()).filter(x => x.id !== h.id)
      await hatirlatmalariKaydet(yeni)
      setListe(yeni)
      if (form.id === h.id) formSifirla()
      setMesaj({ ok: true, t: 'Hatırlatma silindi.' })
    } catch (e) {
      setMesaj({ ok: false, t: e?.message || 'Silinemedi.' })
    }
  }

  const inputSinif = 'w-full bg-blue-900/30 border border-blue-700/40 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-cyan-400 placeholder-gray-500'
  const etiketSinif = 'block text-[11px] uppercase tracking-wide text-gray-500 mb-1.5'

  return (
    <div className="space-y-6 pt-9">
      {/* Baslik */}
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 bg-violet-500/20 border border-violet-500/30 rounded-xl flex items-center justify-center">
          <Bell className="w-5 h-5 text-violet-400" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-white">Hatırlatmalar</h1>
          <p className="text-gray-400 text-sm">Müşteri bazlı veya genel hatırlatma kaydedin; kaydedilen tarihte ana ekranda uyarı olarak görünür.</p>
        </div>
      </div>

      {mesaj && (
        <div className={`rounded-xl px-4 py-3 text-sm ${mesaj.ok ? 'bg-green-600/15 text-green-300 border border-green-600/30' : 'bg-red-600/15 text-red-300 border border-red-600/30'}`}>
          {mesaj.t}
        </div>
      )}

      {/* YENI / DUZENLE FORMU */}
      <div ref={formRef} className="bg-blue-950/40 border border-blue-800/30 rounded-2xl p-4 md:p-6">
        <h2 className="text-white font-semibold text-sm mb-4 flex items-center gap-2">
          {duzenleModu ? <Pencil className="w-4 h-4 text-cyan-300" /> : <CheckCircle2 className="w-4 h-4 text-cyan-300" />}
          {duzenleModu ? 'Hatırlatmayı Düzenle' : 'Yeni Hatırlatma'}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className={etiketSinif}>Müşteri</label>
            <select value={form.musteriId} onChange={e => setForm(f => ({ ...f, musteriId: e.target.value }))} className={inputSinif}>
              <option value="">Genel (müşteri yok)</option>
              {sortClients(clients).map(c => (
                <option key={c.id} value={c.id}>{clientDisplayName(c)}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={etiketSinif}>Tarih</label>
            <input type="date" value={form.tarih} onChange={e => setForm(f => ({ ...f, tarih: e.target.value }))} className={inputSinif} />
          </div>
          <div>
            <label className={etiketSinif}>Başlık</label>
            <input
              value={form.baslik}
              onChange={e => setForm(f => ({ ...f, baslik: e.target.value }))}
              onKeyDown={e => { if (e.key === 'Enter') kaydet() }}
              placeholder="Örn: Dosyayı notere teslim et"
              className={inputSinif}
            />
          </div>
        </div>
        <div className="mt-3">
          <label className={etiketSinif}>Not (isteğe bağlı)</label>
          <textarea
            value={form.not}
            onChange={e => setForm(f => ({ ...f, not: e.target.value }))}
            rows={2}
            placeholder="Hatırlatmanın ayrıntısı…"
            className={`${inputSinif} resize-y`}
          />
        </div>
        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            onClick={kaydet}
            disabled={kaydediliyor}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-medium disabled:opacity-50"
          >
            <Save className="w-4 h-4" /> {kaydediliyor ? 'Kaydediliyor…' : (duzenleModu ? 'Güncelle' : 'Kaydet')}
          </button>
          {duzenleModu && (
            <button
              type="button"
              onClick={formSifirla}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-900/60 border border-blue-700/50 text-gray-300 hover:text-white text-sm"
            >
              <X className="w-4 h-4" /> Vazgeç
            </button>
          )}
        </div>
      </div>

      {/* LISTE */}
      <div className="bg-blue-950/40 border border-blue-800/30 rounded-2xl p-4 md:p-6">
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <h2 className="text-white font-semibold text-sm flex items-center gap-2"><CalendarDays className="w-4 h-4 text-violet-400" /> Kayıtlı Hatırlatmalar</h2>
          <div className="flex-1" />
          <select value={filtreMusteri} onChange={e => setFiltreMusteri(e.target.value)} className="bg-blue-900/30 border border-blue-700/40 rounded-lg px-3 py-1.5 text-white text-sm focus:outline-none">
            <option value="">Tüm müşteriler ({liste.length})</option>
            <option value="genel">Genel ({liste.filter(h => !h.musteriId).length})</option>
            {sortClients(clients)
              .filter(c => liste.some(h => String(h.musteriId) === String(c.id)))
              .map(c => (
                <option key={c.id} value={c.id}>{clientDisplayName(c)} ({liste.filter(h => String(h.musteriId) === String(c.id)).length})</option>
              ))}
          </select>
        </div>

        {yukleniyor ? (
          <p className="text-xs text-gray-500">Yükleniyor…</p>
        ) : gorunenListe.length === 0 ? (
          <p className="text-sm text-gray-500 py-6 text-center">
            {liste.length ? 'Bu filtreyle eşleşen hatırlatma yok.' : 'Henüz hatırlatma yok. Yukarıdaki formdan ekleyin.'}
          </p>
        ) : (
          <div className="space-y-2">
            {gorunenListe.map(h => {
              const gecti = h.tarih && h.tarih < bugun
              const bugunMu = h.tarih === bugun
              const cl = h.musteriId ? clients.find(c => String(c.id) === String(h.musteriId)) : null
              const ad = cl ? clientDisplayName(cl) : (h.musteriAd || (h.musteriId ? `#${h.musteriId}` : 'Genel'))
              return (
                <div key={h.id} className={`rounded-xl border px-4 py-3 flex items-start gap-3.5 ${bugunMu ? 'border-amber-500/50 bg-amber-500/10' : gecti ? 'border-red-500/30 bg-red-500/5' : 'border-blue-800/40 bg-blue-900/20'}`}>
                  <div className={`shrink-0 rounded-lg px-2.5 py-1.5 text-center min-w-[92px] ${bugunMu ? 'bg-amber-500/20 text-amber-200' : gecti ? 'bg-red-500/15 text-red-300' : 'bg-blue-800/40 text-blue-200'}`}>
                    <div className="text-[11px] font-semibold leading-tight">{hatirlatmaTarihTR(h.tarih, true)}</div>
                    {bugunMu && <div className="text-[9px] font-bold mt-0.5">BUGÜN</div>}
                    {gecti && <div className="text-[9px] font-bold mt-0.5">GEÇTİ</div>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-white text-sm font-medium break-words">{h.baslik}</span>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full border ${h.musteriId ? 'border-cyan-500/40 text-cyan-300 bg-cyan-500/10' : 'border-gray-500/40 text-gray-300 bg-gray-500/10'}`}>{ad}</span>
                    </div>
                    {h.not && <p className="text-gray-400 text-xs mt-1 whitespace-pre-wrap break-words">{h.not}</p>}
                    {h.olusturanAd && <p className="text-gray-600 text-[10px] mt-1">{h.olusturanAd}</p>}
                  </div>
                  <div className="shrink-0 flex items-center gap-1.5">
                    <button type="button" onClick={() => duzenle(h)} title="Düzenle" className="p-1.5 rounded-lg bg-blue-800/40 text-blue-300 hover:text-white hover:bg-blue-700/50">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => sil(h)} title="Sil" className="p-1.5 rounded-lg bg-red-500/10 text-red-400 hover:text-red-200 hover:bg-red-500/20">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
