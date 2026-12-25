import { useEffect, useMemo, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { Building2, Search, ShieldCheck } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useClients } from '../hooks/useClients'
import EHacizPaneli from '../components/EHacizPaneli'
import EHacizMukellefListesi from '../components/EHacizMukellefListesi'
import BorcuYokIcerik from '../components/BorcuYokIcerik'
import TecilDilekcesiPaneli from '../components/TecilDilekcesiPaneli'
import ItoIslemPaneli from '../components/ItoIslemPaneli'
import EYoklamaPaneli from '../components/EYoklamaPaneli'

const sayfaYolu = '/admin/sgk-vergi-sorgulamalar'
const musteriAdi = m => m?.company || m?.name || m?.shortName || `Müşteri #${m?.id}`
const kimlikNo = m => m?.vkn || m?.taxNo || m?.tc || ''

const BASLIKLAR = {
  ehaciz: { baslik: 'e-Haciz Sorgulama', alt: 'Seçilen mükellef için araç ve banka hacizleri GİB üzerinden görüntülenir.' },
  'borcu-yok': { baslik: 'Borcu Yok (SGK / Vergi)', alt: 'SGK e-Borcu Yoktur belgesi ve DVS borç durum yazısı talepleri.' },
  mukellefiyet: { baslik: 'Mükellefiyet Yazısı', alt: 'Dijital Vergi Dairesi üzerinden mükellefiyet yazısı talebi.' },
  tecil: { baslik: 'Taksitlendirme / Tecil Dilekçesi', alt: 'Seri:B Sıra No:21 Tahsilat Tebliği kapsamında DVS tecil dilekçesi başvurusu.' },
  ito: { baslik: 'İTO İşlemleri', alt: 'İstanbul Ticaret Odası faaliyet belgesi ve aidat sorgulama/ödeme.' },
  eyoklama: { baslik: 'e-Yoklama', alt: 'Dijital Vergi Dairesi (Bilgilerim > e-Yoklamalarım) üzerinden e-Yoklama ve e-Denetim tutanakları sorgulanır, görüntülenir ve indirilir.' },
}

export default function SgkVergiSorgulamalar({ mod = 'borcu-yok' }) {
  const { user, office } = useAuth()
  const { clients, loading } = useClients()
  const [arama, setArama] = useState('')
  // Bildirimden gelen bağlantı: ?clientId=1943&tur=arac ile doğrudan o müşteri açılır.
  const [aramaParams] = useSearchParams()
  const hedefId = Number(aramaParams.get('clientId') || 0)
  const [secilenId, setSecilenId] = useState(Number.isSafeInteger(hedefId) && hedefId > 0 ? hedefId : null)
  // Aynı sayfa açıkken başka bir bildirimden gelinirse seçimi güncelle.
  useEffect(() => {
    if (Number.isSafeInteger(hedefId) && hedefId > 0) setSecilenId(hedefId)
  }, [hedefId])

  const yetkiler = office?.personel_yetkileri
  const yetkiKayitli = !!(yetkiler && Object.keys(yetkiler).length)
  const yetkili = ['admin', 'super_admin'].includes(user?.role) ||
    (user?.role === 'personel' && (!yetkiKayitli || yetkiler?.[sayfaYolu] || yetkiler?.['/admin/musteri-borc-dokumu'] || yetkiler?.['beyan-takip']))
  const liste = useMemo(() => {
    const metin = arama.toLocaleLowerCase('tr').trim()
    return (clients || [])
      .filter(m => m.id != null)
      .filter(m => !metin || `${musteriAdi(m)} ${kimlikNo(m)}`.toLocaleLowerCase('tr').includes(metin))
      .sort((a, b) => musteriAdi(a).localeCompare(musteriAdi(b), 'tr'))
  }, [clients, arama])

  if (!yetkili) return <Navigate to="/admin" replace />

  const secilen = (clients || []).find(m => m.id === secilenId) || null
  const bilgi = BASLIKLAR[mod] || BASLIKLAR['borcu-yok']

  return (
    <div className="min-h-screen bg-[#0a1730] px-4 py-6 text-white sm:px-6">
      <div className="mx-auto max-w-7xl">
        <div className="flex items-center gap-3">
          <ShieldCheck className="h-7 w-7 text-blue-400" />
          <div>
            <h1 className="text-xl font-bold sm:text-2xl">{bilgi.baslik}</h1>
            <p className="text-sm text-blue-300">{bilgi.alt}</p>
          </div>
        </div>

        {mod === 'ehaciz' && (
          <div className="mt-4">
            <EHacizMukellefListesi clients={clients || []} onMusteriSec={id => setSecilenId(id)} />
          </div>
        )}

        <div className="mt-5 grid gap-4 lg:grid-cols-[320px_1fr]">
          <aside className="self-start rounded-2xl border border-blue-700/30 bg-blue-900/30 p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-blue-400" />
              <input
                value={arama}
                onChange={e => setArama(e.target.value)}
                placeholder="Müşteri ara (ad / VKN)"
                className="w-full rounded-lg border border-blue-700/40 bg-blue-950/60 py-2 pl-8 pr-3 text-sm text-white placeholder:text-blue-400/70"
              />
            </div>
            <div className="mt-2 max-h-[60vh] space-y-1 overflow-y-auto pr-1">
              {loading && <p className="px-1 py-3 text-xs text-blue-300">Müşteriler yükleniyor…</p>}
              {!loading && !liste.length && <p className="px-1 py-3 text-xs text-blue-300">Müşteri bulunamadı.</p>}
              {liste.map(m => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSecilenId(m.id)}
                  className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition ${
                    secilenId === m.id ? 'bg-blue-600 text-white' : 'text-blue-100 hover:bg-blue-800/40'
                  }`}
                >
                  <Building2 className="mt-0.5 h-4 w-4 shrink-0 opacity-70" />
                  <span className="min-w-0">
                    <span className="block truncate">{musteriAdi(m)}</span>
                    {kimlikNo(m) && <span className="block font-mono text-[11px] opacity-70">{kimlikNo(m)}</span>}
                  </span>
                </button>
              ))}
            </div>
          </aside>

          <main>
            {!secilen ? (
              <div className="rounded-2xl border border-blue-700/30 bg-blue-900/30 p-10 text-center text-sm text-blue-300">
                Başlamak için soldan bir müşteri seçin.
              </div>
            ) : mod === 'ehaciz' ? (
              <div>
                <div className="mb-3 rounded-2xl border border-blue-700/30 bg-blue-900/30 px-4 py-3">
                  <div className="flex items-center gap-2 text-white">
                    <Building2 className="h-5 w-5 text-blue-300" />
                    <span className="font-semibold">{musteriAdi(secilen)}</span>
                    {kimlikNo(secilen) && <span className="font-mono text-xs text-blue-300">{kimlikNo(secilen)}</span>}
                  </div>
                </div>
                <EHacizPaneli key={secilen.id} clientId={secilen.id} />
              </div>
            ) : mod === 'tecil' ? (
              <div>
                <div className="mb-3 rounded-2xl border border-blue-700/30 bg-blue-900/30 px-4 py-3">
                  <div className="flex items-center gap-2 text-white">
                    <Building2 className="h-5 w-5 text-blue-300" />
                    <span className="font-semibold">{musteriAdi(secilen)}</span>
                    {kimlikNo(secilen) && <span className="font-mono text-xs text-blue-300">{kimlikNo(secilen)}</span>}
                  </div>
                </div>
                <TecilDilekcesiPaneli key={secilen.id} clientId={secilen.id} client={secilen} />
              </div>
            ) : mod === 'ito' ? (
              <div>
                <div className="mb-3 rounded-2xl border border-blue-700/30 bg-blue-900/30 px-4 py-3">
                  <div className="flex items-center gap-2 text-white">
                    <Building2 className="h-5 w-5 text-blue-300" />
                    <span className="font-semibold">{musteriAdi(secilen)}</span>
                    {kimlikNo(secilen) && <span className="font-mono text-xs text-blue-300">{kimlikNo(secilen)}</span>}
                  </div>
                </div>
                <ItoIslemPaneli key={secilen.id} clientId={secilen.id} client={secilen} />
              </div>
            ) : mod === 'eyoklama' ? (
              <div>
                <div className="mb-3 rounded-2xl border border-blue-700/30 bg-blue-900/30 px-4 py-3">
                  <div className="flex items-center gap-2 text-white">
                    <Building2 className="h-5 w-5 text-blue-300" />
                    <span className="font-semibold">{musteriAdi(secilen)}</span>
                    {kimlikNo(secilen) && <span className="font-mono text-xs text-blue-300">{kimlikNo(secilen)}</span>}
                  </div>
                </div>
                <EYoklamaPaneli key={secilen.id} clientId={secilen.id} />
              </div>
            ) : (
              <BorcuYokIcerik
                key={secilen.id}
                clientId={secilen.id}
                client={secilen}
                baslangicSekme={mod === 'mukellefiyet' ? 'mukellefiyet' : 'sgk'}
                sadeceSekme={mod === 'mukellefiyet' ? 'mukellefiyet' : null}
              />
            )}
          </main>
        </div>
      </div>
    </div>
  )
}
