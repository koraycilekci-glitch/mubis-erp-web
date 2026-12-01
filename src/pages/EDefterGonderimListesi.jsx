import { useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useClients } from '../hooks/useClients'
import { EDEFTER_AYLAR, edefterAktif, edefterAyAraligi, edefterDonemEtiketi, edefterPeriyot } from '../utils/edefterGonderim'

const sayfaYolu = '/admin/edefter-gonderim-listesi'
const musteriAdi = musteri => musteri.company || musteri.name || musteri.shortName || `Müşteri #${musteri.id}`

export default function EDefterGonderimListesi() {
  const { user, office } = useAuth()
  if (!user) return <Navigate to="/giris" replace />
  const yetkiler = office?.personel_yetkileri
  const yetkiKayitli = yetkiler && Object.keys(yetkiler).length > 0
  const yetkili = ['admin', 'super_admin'].includes(user.role) ||
    (user.role === 'personel' && (!yetkiKayitli || (yetkiler['beyan-takip'] && yetkiler[sayfaYolu])))
  return yetkili ? <GonderimTablosu key={`${user.authUserId}:${office?.id ?? ''}`} /> : <Navigate to="/admin" replace />
}

function GonderimTablosu() {
  const { clients, loading, error, refresh } = useClients()
  const simdikiYil = new Date().getFullYear()
  const [yil, setYil] = useState(simdikiYil)
  const [arama, setArama] = useState('')
  const [periyotFiltresi, setPeriyotFiltresi] = useState('tum')
  const [secim, setSecim] = useState(new Set())
  const [aylar, setAylar] = useState([])
  const ayAraligi = useMemo(() => edefterAyAraligi(aylar), [aylar])
  const liste = useMemo(() => (clients || [])
    .filter(musteri => musteri.id != null && edefterAktif(musteri))
    .sort((sol, sag) => musteriAdi(sol).localeCompare(musteriAdi(sag), 'tr')), [clients])
  const gorunenler = liste.filter(musteri => {
    const metin = `${musteriAdi(musteri)} ${musteri.vkn || ''} ${musteri.tc || ''}`.toLocaleLowerCase('tr')
    return metin.includes(arama.trim().toLocaleLowerCase('tr')) && (periyotFiltresi === 'tum' || edefterPeriyot(musteri) === periyotFiltresi)
  })
  const gorunenlerSecili = gorunenler.length > 0 && gorunenler.every(musteri => secim.has(musteri.id))
  const seciliSayisi = liste.filter(musteri => secim.has(musteri.id)).length

  const secimiDegistir = (musteriler, secili) => setSecim(onceki => {
    const yeni = new Set(onceki)
    for (const musteri of musteriler) {
      if (secili) yeni.add(musteri.id)
      else yeni.delete(musteri.id)
    }
    return yeni
  })

  return (
    <section className="mx-auto max-w-[110rem] p-4 text-white sm:p-6">
      <h1 className="text-2xl font-bold">e-Defter Gönderim Listesi</h1>
      <p className="mt-2 text-sm text-blue-100/80">Müşteri kartında e-Defter aktif olan mükellefler, kayıtlı aylık veya 3 aylık periyotlarıyla listelenir.</p>
      <div role="status" className="mt-4 rounded-lg border border-amber-400/40 bg-amber-500/10 p-3 text-sm text-amber-100">
        Sorgulama için DVS üzerinden e-Defter’e geçiş hazırlanıyor; mali mühür veya e-imza gerekmiyor. MUBİS’te bağlantı ve paket sorgusu henüz doğrulanmadığı için gönderim durumu gösterilemez; “Kontrol edilmedi” gönderilmedi anlamına gelmez.
        {' '}<a href="https://edefter.gib.gov.tr/" target="_blank" rel="noreferrer" className="underline">GİB e-Defter uygulamasını aç</a>
      </div>
      <div className="my-4 flex flex-wrap items-end gap-3">
        <label className="text-sm">Defter yılı
          <select value={yil} onChange={olay => setYil(Number(olay.target.value))} className="mt-1 block rounded bg-slate-800 p-2">
            {Array.from({ length: 11 }, (_, sira) => simdikiYil + 1 - sira).map(tekYil => <option key={tekYil}>{tekYil}</option>)}
          </select>
        </label>
        <label className="text-sm">Müşteri veya vergi numarası ara
          <input value={arama} onChange={olay => setArama(olay.target.value)} className="mt-1 block rounded bg-slate-800 p-2" />
        </label>
        <label className="text-sm">e-Defter periyodu
          <select value={periyotFiltresi} onChange={olay => setPeriyotFiltresi(olay.target.value)} className="mt-1 block rounded bg-slate-800 p-2">
            <option value="tum">Tümü</option><option value="aylik">Aylık</option><option value="3aylik">3 aylık</option><option value="belirsiz">Belirsiz</option>
          </select>
        </label>
        <button type="button" onClick={refresh} className="rounded bg-slate-700 px-3 py-2 text-sm">Müşterileri yenile</button>
        <button type="button" disabled={!gorunenler.length} onClick={() => secimiDegistir(gorunenler, !gorunenlerSecili)} className="rounded bg-slate-700 px-3 py-2 text-sm disabled:opacity-50">{gorunenlerSecili ? 'Görünen seçimi kaldır' : 'Görünenleri seç'}</button>
        <button type="button" disabled={!seciliSayisi} onClick={() => setSecim(new Set())} className="rounded bg-slate-700 px-3 py-2 text-sm disabled:opacity-50">Seçimi temizle</button>
      </div>
      <fieldset className="rounded-lg border border-white/10 p-3">
        <legend className="px-1 text-sm">İşlenecek aylar — ilk ve son seçilen ay arasındaki tüm aylar dahil</legend>
        <div className="flex flex-wrap gap-3">
          {EDEFTER_AYLAR.map((ay, indeks) => <label key={ay} className="flex items-center gap-1 text-sm"><input type="checkbox" checked={aylar.includes(indeks + 1)} onChange={olay => setAylar(onceki => olay.target.checked ? [...onceki, indeks + 1] : onceki.filter(deger => deger !== indeks + 1))} />{ay}</label>)}
        </div>
        <p className="mt-2 text-xs text-blue-100/70">{ayAraligi.length ? `${yil}: ${EDEFTER_AYLAR[ayAraligi[0] - 1]} – ${EDEFTER_AYLAR[ayAraligi[ayAraligi.length - 1] - 1]}` : 'Henüz ay seçilmedi.'}</p>
      </fieldset>
      <div className="my-4 flex flex-wrap items-center gap-3">
        <button type="button" disabled className="rounded bg-blue-700 px-3 py-2 text-sm font-semibold opacity-50" title="GİB sorgu yöntemi henüz doğrulanmadı">Seçilenleri GİB’de sorgula</button>
        <span className="text-sm text-blue-100/70">{seciliSayisi} mükellef seçili. Sorgulama henüz etkin değil.</span>
      </div>
      {loading && <p role="status">Müşteriler yükleniyor…</p>}
      {error && <p role="alert" className="text-rose-300">{error}</p>}
      {!loading && !error && !gorunenler.length && <p role="status">e-Defter için uygun müşteri bulunamadı.</p>}
      {!!gorunenler.length && (
        <div className="overflow-x-auto rounded-lg border border-white/10">
          <table className="w-full min-w-max text-left text-sm">
            <thead className="bg-slate-800"><tr><th scope="col" className="p-3">Müşteri</th><th scope="col" className="p-3">Periyot</th>{EDEFTER_AYLAR.map(ay => <th scope="col" key={ay} className="p-3">{ay}</th>)}</tr></thead>
            <tbody>
              {gorunenler.map(musteri => {
                const periyot = edefterPeriyot(musteri)
                return <tr key={musteri.id} className="border-t border-white/10 align-top">
                  <th scope="row" className="p-3 font-medium"><label className="flex items-center gap-2"><input type="checkbox" checked={secim.has(musteri.id)} onChange={olay => secimiDegistir([musteri], olay.target.checked)} />{musteriAdi(musteri)}</label></th>
                  <td className="p-3">{periyot === '3aylik' ? '3 aylık' : periyot === 'aylik' ? 'Aylık' : 'Belirsiz'}</td>
                  {EDEFTER_AYLAR.map((ay, indeks) => <td key={ay} className={`p-3 ${ayAraligi.includes(indeks + 1) ? 'bg-blue-500/10' : ''}`}><span className="block text-slate-300">Kontrol edilmedi</span><span className="text-xs text-slate-400">{edefterDonemEtiketi(periyot, indeks + 1)}</span></td>)}
                </tr>
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
