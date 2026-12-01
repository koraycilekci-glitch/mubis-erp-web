import { useEffect, useMemo, useRef, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useClients } from '../hooks/useClients'
import { musteriGirisBilgileriGetir } from '../utils/gibOdemeHelper'
import { edefterSorgusuBaslat, edefterSorgusuBekle, edefterSorgusuDurdur } from '../services/edefterSorguService'
import { EDEFTER_AYLAR, edefterAktif, edefterAyAraligi, edefterDonemEtiketi, edefterPeriyot } from '../utils/edefterGonderim'

const sayfaYolu = '/admin/edefter-gonderim-listesi'
const musteriAdi = musteri => musteri.company || musteri.name || musteri.shortName || `Müşteri #${musteri.id}`
const musteriKisaAdi = musteri => {
  const ad = [...musteriAdi(musteri)]
  return ad.length > 20 ? `${ad.slice(0, 19).join('')}…` : ad.join('')
}
const sonucAnahtari = (musteriId, yil) => `${musteriId}:${yil}`
const adimEtiketi = {
  'dvs-girisi': 'Dijital Vergi Dairesi girişi yapılıyor',
  'profil-dogrulama': 'Gönderim tercihi doğrulanıyor',
  'paket-sorgusu': 'GİB paketleri sorgulanıyor',
  'baglanti-bekleniyor': 'VPS yanıtı bekleniyor',
  tamamlandi: 'Sorgu tamamlandı',
}

export default function EDefterGonderimListesi() {
  const { user, office } = useAuth()
  if (!user) return <Navigate to="/giris" replace />
  const yetkiler = office?.personel_yetkileri
  const yetkiKayitli = yetkiler && Object.keys(yetkiler).length > 0
  const yetkili = ['admin', 'super_admin'].includes(user.role) ||
    (user.role === 'personel' && (!yetkiKayitli || yetkiler['beyan-takip'] || yetkiler[sayfaYolu]))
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
  const [sonuclar, setSonuclar] = useState({})
  const [calisiyor, setCalisiyor] = useState(false)
  const [ilerleme, setIlerleme] = useState('')
  const [sorguHatasi, setSorguHatasi] = useState('')
  const [ozet, setOzet] = useState('')
  const iptalRef = useRef(false)
  const mountedRef = useRef(true)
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

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      iptalRef.current = true
    }
  }, [])

  const secimiDegistir = (musteriler, secili) => setSecim(onceki => {
    const yeni = new Set(onceki)
    for (const musteri of musteriler) {
      if (secili) yeni.add(musteri.id)
      else yeni.delete(musteri.id)
    }
    return yeni
  })

  const sonucuKaydet = (musteriId, sorguYili, sonuc) => {
    if (!mountedRef.current) return
    setSonuclar(onceki => ({ ...onceki, [sonucAnahtari(musteriId, sorguYili)]: sonuc }))
  }

  const sorgula = async () => {
    const secilenler = liste.filter(musteri => secim.has(musteri.id))
    if (!secilenler.length || !ayAraligi.length || calisiyor) return
    const sorguYili = yil
    const sorguAylari = [...ayAraligi]
    iptalRef.current = false
    setCalisiyor(true)
    setSorguHatasi('')
    setOzet('')
    let tamamlanan = 0
    let hatali = 0
    for (let indeks = 0; indeks < secilenler.length; indeks++) {
      if (iptalRef.current || !mountedRef.current) break
      const musteri = secilenler[indeks]
      const guvenliMusteri = {
        id: musteri.id,
        vkn: musteri.vkn || musteri.taxNo || '',
        taxNo: musteri.taxNo || '',
        tc: musteri.tc || '',
      }
      setIlerleme(`${indeks + 1}/${secilenler.length} · ${musteriKisaAdi(musteri)} · Dijital Vergi Dairesi girişi hazırlanıyor`)
      try {
        const giris = await musteriGirisBilgileriGetir(musteri.id)
        if (!giris?.kullaniciKodu || !giris?.parola) throw new Error('Dijital Vergi Dairesi kullanıcı adı veya parolası kayıtlı değil.')
        const isId = await edefterSorgusuBaslat({
          musteri: guvenliMusteri,
          musteriler: [guvenliMusteri],
          yil: sorguYili,
          aylar: sorguAylari,
          kullaniciKodu: giris.kullaniciKodu,
          parola: giris.parola,
        })
        const sonuc = await edefterSorgusuBekle(isId, {
          iptalKontrol: () => iptalRef.current,
          ilerleme: durum => {
            if (!mountedRef.current) return
            const adim = adimEtiketi[durum.adim] || 'Sorgu çalışıyor'
            setIlerleme(`${indeks + 1}/${secilenler.length} · ${musteriKisaAdi(musteri)} · ${adim}${Number.isFinite(durum.yuzde) ? ` (%${durum.yuzde})` : ''}`)
          },
        })
        if (sonuc.musteriId == null || !Array.isArray(sonuc.sonuclar)) throw new Error('VPS doğrulanmış bir paket sonucu döndürmedi.')
        sonucuKaydet(musteri.id, sorguYili, sonuc)
        tamamlanan += 1
        if (sonuc.durduruldu) break
      } catch (hata) {
        hatali += 1
        sonucuKaydet(musteri.id, sorguYili, { musteriId: musteri.id, yil: sorguYili, hata: hata.message || 'Sorgu tamamlanamadı.', sonuclar: [] })
        if (iptalRef.current) break
      }
    }
    if (mountedRef.current) {
      setCalisiyor(false)
      setIlerleme('')
      setOzet(iptalRef.current ? `Sorgu durduruldu. ${tamamlanan} mükellef tamamlandı${hatali ? `, ${hatali} mükellef tamamlanamadı` : ''}.` : `${tamamlanan} mükellef sorgulandı${hatali ? `, ${hatali} mükellef tamamlanamadı` : ''}.`)
    }
  }

  const durdur = async () => {
    iptalRef.current = true
    setIlerleme('Sorgu durduruluyor…')
    try { await edefterSorgusuDurdur() } catch (hata) { setSorguHatasi(hata.message || 'Durdurma isteği gönderilemedi.') }
  }

  return (
    <section className="mx-auto max-w-[110rem] p-4 text-white sm:p-6">
      <h1 className="text-2xl font-bold">e-Defter Kontrol</h1>
      <p className="mt-2 text-sm text-blue-100/80">Müşteri kartında e-Defter aktif olan mükellefler, kayıtlı aylık veya 3 aylık periyotlarıyla listelenir.</p>
      <div role="status" className="mt-4 rounded-lg border border-blue-400/30 bg-blue-500/10 p-3 text-sm text-blue-100">
        Sorgulama VPS üzerinde müşterinin Dijital Vergi Dairesi oturumuyla yapılır. “Kontrol edilmedi” gönderilmedi anlamına gelmez; paket listelenmesi de dönemin tüm defter ve beratlarının eksiksiz olduğunu tek başına kanıtlamaz.
        {' '}<a href="https://edefter.gib.gov.tr/" target="_blank" rel="noreferrer" className="underline">GİB e-Defter uygulamasını aç</a>
      </div>
      <div className="my-4 flex flex-wrap items-end gap-3">
        <label className="text-sm">Defter yılı
          <select value={yil} disabled={calisiyor} onChange={olay => setYil(Number(olay.target.value))} className="mt-1 block rounded bg-slate-800 p-2 disabled:opacity-50">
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
        <button type="button" onClick={refresh} disabled={calisiyor} className="rounded bg-slate-700 px-3 py-2 text-sm disabled:opacity-50">Müşterileri yenile</button>
        <button type="button" disabled={!gorunenler.length || calisiyor} onClick={() => secimiDegistir(gorunenler, !gorunenlerSecili)} className="rounded bg-slate-700 px-3 py-2 text-sm disabled:opacity-50">{gorunenlerSecili ? 'Görünen seçimi kaldır' : 'Görünenleri seç'}</button>
        <button type="button" disabled={!seciliSayisi || calisiyor} onClick={() => setSecim(new Set())} className="rounded bg-slate-700 px-3 py-2 text-sm disabled:opacity-50">Seçimi temizle</button>
      </div>
      <fieldset disabled={calisiyor} className="rounded-lg border border-white/10 p-3 disabled:opacity-60">
        <legend className="px-1 text-sm">İşlenecek aylar — ilk ve son seçilen ay arasındaki tüm aylar dahil</legend>
        <div className="flex flex-wrap gap-3">
          {EDEFTER_AYLAR.map((ay, indeks) => <label key={ay} className="flex items-center gap-1 text-sm"><input type="checkbox" checked={aylar.includes(indeks + 1)} onChange={olay => setAylar(onceki => olay.target.checked ? [...onceki, indeks + 1] : onceki.filter(deger => deger !== indeks + 1))} />{ay}</label>)}
        </div>
        <p className="mt-2 text-xs text-blue-100/70">{ayAraligi.length ? `${yil}: ${EDEFTER_AYLAR[ayAraligi[0] - 1]} – ${EDEFTER_AYLAR[ayAraligi[ayAraligi.length - 1] - 1]}` : 'Henüz ay seçilmedi.'}</p>
      </fieldset>
      <div className="my-4 flex flex-wrap items-center gap-3">
        <button type="button" disabled={!seciliSayisi || !ayAraligi.length || calisiyor} onClick={sorgula} className="rounded bg-blue-700 px-3 py-2 text-sm font-semibold disabled:opacity-50">Seçilenleri GİB’de sorgula</button>
        {calisiyor && <button type="button" onClick={durdur} className="rounded bg-rose-700 px-3 py-2 text-sm font-semibold">Sorguyu durdur</button>}
        <span role="status" className="text-sm text-blue-100/70">{ilerleme || `${seciliSayisi} mükellef seçili.`}</span>
      </div>
      {ozet && <p role="status" className="mb-3 rounded-lg border border-white/10 bg-slate-800 p-3 text-sm">{ozet}</p>}
      {sorguHatasi && <p role="alert" className="mb-3 text-rose-300">{sorguHatasi}</p>}
      {loading && <p role="status">Müşteriler yükleniyor…</p>}
      {error && <p role="alert" className="text-rose-300">{error}</p>}
      {!loading && !error && !gorunenler.length && <p role="status">e-Defter için uygun müşteri bulunamadı.</p>}
      {!!gorunenler.length && (
        <div className="overflow-x-auto rounded-lg border border-white/10">
          <table className="w-full min-w-max text-left text-sm">
            <thead className="bg-slate-800"><tr><th scope="col" className="p-3">Müşteri</th><th scope="col" className="p-3">Periyot</th>{EDEFTER_AYLAR.map(ay => <th scope="col" key={ay} className="p-3">{ay}</th>)}</tr></thead>
            <tbody>
              {gorunenler.map(musteri => {
                const sonuc = sonuclar[sonucAnahtari(musteri.id, yil)]
                const periyot = sonuc?.tercih || edefterPeriyot(musteri)
                return <tr key={musteri.id} className="border-t border-white/10 align-top">
                  <th scope="row" className="max-w-52 p-3 font-medium" title={musteriAdi(musteri)}><label className="flex items-center gap-2"><input type="checkbox" disabled={calisiyor} checked={secim.has(musteri.id)} onChange={olay => secimiDegistir([musteri], olay.target.checked)} /><span className="whitespace-nowrap">{musteriKisaAdi(musteri)}</span></label></th>
                  <td className="p-3">{periyot === '3aylik' ? '3 aylık' : periyot === 'aylik' ? 'Aylık' : 'Belirsiz'}</td>
                  {EDEFTER_AYLAR.map((ay, indeks) => {
                    const aySonucu = sonuc?.sonuclar?.find(deger => deger.ay === indeks + 1)
                    const durum = aySonucu?.durum
                    const etiket = sonuc?.hata ? 'Sorgu hatası' : durum === 'gonderilmedi' ? 'Gönderilmedi' : durum === 'paket-hatasi' ? 'Paket hatası' : durum === 'gonderildi' ? 'Gönderildi' : aySonucu?.paketSayisi > 0 ? `Paket listelendi (${aySonucu.paketSayisi})` : 'Kontrol edilmedi'
                    const renk = sonuc?.hata || durum === 'paket-hatasi' ? 'text-rose-300' : durum === 'gonderilmedi' ? 'text-amber-300' : durum === 'gonderildi' ? 'text-emerald-300' : aySonucu?.paketSayisi > 0 ? 'text-blue-300' : 'text-slate-300'
                    const detay = sonuc?.hata || aySonucu?.aciklama || ''
                    return <td key={ay} title={detay} className={`p-3 ${ayAraligi.includes(indeks + 1) ? 'bg-blue-500/10' : ''}`}><span className={`block ${renk}`}>{etiket}</span><span className="text-xs text-slate-400">{edefterDonemEtiketi(periyot, indeks + 1)}</span></td>
                  })}
                </tr>
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
