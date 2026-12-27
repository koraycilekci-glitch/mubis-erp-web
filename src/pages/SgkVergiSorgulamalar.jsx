import { useEffect, useMemo, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { Briefcase, Building2, KeyRound, Landmark, Search, ShieldCheck, UserPlus } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useClients } from '../hooks/useClients'
import EHacizPaneli from '../components/EHacizPaneli'
import EHacizMukellefListesi from '../components/EHacizMukellefListesi'
import BorcuYokIcerik from '../components/BorcuYokIcerik'
import TecilDilekcesiPaneli from '../components/TecilDilekcesiPaneli'
import ItoIslemPaneli from '../components/ItoIslemPaneli'
import EYoklamaPaneli from '../components/EYoklamaPaneli'
import CanliTarayiciPaneli from '../components/CanliTarayiciPaneli'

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
  'vergi-sgk': { baslik: 'Vergi / SGK Girişleri', alt: 'Seçilen müşterinin Dijital Vergi Dairesi, e-Bildirge, e-BildirgeV2, 4/A İşe Giriş/Çıkış ve SGK İşveren Sistemi sayfaları açılır; bilgisayarda normal Chrome, telefon/tablette MUBİS içi canlı panel kullanılır.' },
}

// 2.8.484: Vergi / SGK girisleri — MUBiS icindeki canli tarayici paneli.
// Once bilgisayardaki yerel yardimci, olmazsa Istanbul sunucusu (VPS) kullanilir.
const VERGI_SGK_PORTALLERI = [
  {
    portal: 'dvs',
    baslik: 'Dijital Vergi Dairesi',
    aciklama: 'Kullanıcı kodu ve parola otomatik doldurulur; güvenlik kodu çözülüp DVS sayfası açılır.',
    Ikon: Landmark,
    kart: 'from-blue-500/20 to-blue-600/5 border-blue-500/30',
    buton: 'bg-blue-600 hover:bg-blue-500'
  },
  {
    portal: 'ebildirge',
    baslik: 'e-Bildirge',
    aciklama: 'SGK e-Bildirge (WPEB) girişi: kullanıcı adı, işyeri kodu ve şifreler doldurulup giriş yapılır.',
    Ikon: KeyRound,
    kart: 'from-emerald-500/20 to-emerald-600/5 border-emerald-500/30',
    buton: 'bg-emerald-600 hover:bg-emerald-500'
  },
  {
    portal: 'ebildirgev2',
    baslik: 'e-BildirgeV2',
    aciklama: 'SGK e-BildirgeV2 girişi: kullanıcı bilgileri doldurulup güvenlik kodu çözülerek giriş yapılır.',
    Ikon: ShieldCheck,
    kart: 'from-violet-500/20 to-violet-600/5 border-violet-500/30',
    buton: 'bg-violet-600 hover:bg-violet-500'
  },
  {
    portal: 'sgk-tescil',
    baslik: '4/A İşe Giriş/Çıkış',
    aciklama: 'SGK Sigortalı İşe Giriş ve İşten Ayrılış (SigortaliTescil) girişi: kullanıcı bilgileri doldurulup güvenlik kodu çözülerek giriş yapılır.',
    Ikon: UserPlus,
    kart: 'from-teal-500/20 to-teal-600/5 border-teal-500/30',
    buton: 'bg-teal-600 hover:bg-teal-500'
  },
  {
    portal: 'sgk-isveren',
    baslik: 'SGK İşveren Sistemi',
    aciklama: 'SGK İşveren Sistemi (uyg.sgk.gov.tr/IsverenSistemi) girişi: kullanıcı bilgileri doldurulup güvenlik kodu çözülerek giriş yapılır.',
    Ikon: Briefcase,
    kart: 'from-amber-500/20 to-amber-600/5 border-amber-500/30',
    buton: 'bg-amber-600 hover:bg-amber-500'
  },
]

function VergiSgkPaneli({ client }) {
  const [portal, setPortal] = useState(null)
  return (
    <div>
      <div className="mb-3 rounded-2xl border border-blue-700/30 bg-blue-900/30 px-4 py-3">
        <div className="flex items-center gap-2 text-white">
          <Building2 className="h-5 w-5 text-blue-300" />
          <span className="font-semibold">{musteriAdi(client)}</span>
          {kimlikNo(client) && <span className="font-mono text-xs text-blue-300">{kimlikNo(client)}</span>}
        </div>
      </div>

      <div className="rounded-2xl border border-blue-700/30 bg-blue-900/30 p-4 sm:p-5">
        <div className="grid gap-3 md:grid-cols-3">
          {VERGI_SGK_PORTALLERI.map(({ portal: p, baslik, aciklama, Ikon, kart, buton }) => (
            <div key={p} className={`flex flex-col gap-3 rounded-2xl border bg-gradient-to-br p-4 ${kart}`}>
              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-blue-950/50 p-2 text-blue-200"><Ikon className="h-5 w-5" /></span>
                <h2 className="font-semibold text-white">{baslik}</h2>
              </div>
              <p className="flex-1 text-xs leading-relaxed text-blue-200/80">{aciklama}</p>
              <button
                type="button"
                onClick={() => setPortal(p)}
                className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition ${buton}`}
              >
                <KeyRound className="h-4 w-4" /> {baslik} Girişi
              </button>
            </div>
          ))}
        </div>
        <p className="mt-4 text-xs text-blue-300/70">
          Bu bilgisayarda MUBİS yardımcı programı yüklü ve güncelse giriş normal Chrome penceresinde açılır. Yardımcı yoksa (telefon/tablet dahil) giriş MUBİS içindeki canlı tarayıcı panelinde açılır.
        </p>
      </div>

      {portal && (
        <CanliTarayiciPaneli
          key={`${client.id}-${portal}`}
          clientId={client.id}
          client={client}
          portal={portal}
          onKapat={() => setPortal(null)}
        />
      )}
    </div>
  )
}

export default function SgkVergiSorgulamalar({ mod = 'borcu-yok' }) {
  const { user, office } = useAuth()
  const { clients, loading } = useClients()
  const [arama, setArama] = useState('')
  // Bildirimden gelen bağlantı: ?clientId=1943&tur=arac ile doğrudan o müşteri açılır.
  const [aramaParams] = useSearchParams()
  const hedefId = Number(aramaParams.get('clientId') || 0)
  const [secilenId, setSecilenId] = useState(Number.isSafeInteger(hedefId) && hedefId > 0 ? hedefId : null)
  // 2.8.484: Musteri kartindan ?sekme=vergi|mukellefiyet|sgk ile dogrudan sekme acilir
  const sekmeHam = String(aramaParams.get('sekme') || '').toLowerCase()
  const hedefSekme = ['sgk', 'vergi', 'mukellefiyet'].includes(sekmeHam) ? sekmeHam : null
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
            ) : mod === 'vergi-sgk' ? (
              <VergiSgkPaneli key={secilen.id} client={secilen} />
            ) : (
              <BorcuYokIcerik
                key={secilen.id}
                clientId={secilen.id}
                client={secilen}
                baslangicSekme={mod === 'mukellefiyet' ? 'mukellefiyet' : (hedefSekme || 'sgk')}
                sadeceSekme={mod === 'mukellefiyet' ? 'mukellefiyet' : null}
              />
            )}
          </main>
        </div>
      </div>
    </div>
  )
}
