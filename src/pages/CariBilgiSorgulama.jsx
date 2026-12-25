import { useState, useEffect } from 'react'
import {
  Search, Loader2, AlertCircle, CheckCircle2, Users, Copy, UserPlus, RefreshCw, Database, ListChecks
} from 'lucide-react'
import { useClients } from '../hooks/useClients'
import { addClient, updateClient } from '../services/clientService'
import { cariBilgiSorgula, cariBilgiTopluSorgula } from '../services/cariSorguService'
import { getSettings } from '../services/settingsService'

const sadeceRakam = (v) => String(v || '').replace(/\D/g, '')

export default function CariBilgiSorgulama() {
  const { clients, refresh } = useClients()
  const [mod, setMod] = useState('tek')
  const [numara, setNumara] = useState('')
  const [topluMetin, setTopluMetin] = useState('')
  const [yukleniyor, setYukleniyor] = useState(false)
  const [sonuclar, setSonuclar] = useState([]) // [{ numara, kayit, hata }]
  const [hata, setHata] = useState('')
  const [bilgi, setBilgi] = useState('')
  const [islemde, setIslemde] = useState('')
  const [saglayiciDurum, setSaglayiciDurum] = useState({ turmob: false, gib: false, adres: '' })

  useEffect(() => {
    (async () => {
      try {
        const s = await getSettings()
        setSaglayiciDurum({
          turmob: !!(s.turmob_api_key && (s.turmob_api_url || true)),
          gib: !!(s.admin_gib_kullanici_kodu && s.admin_gib_parola),
          adres: s.turmob_api_url || ''
        })
      } catch { /* yoksay */ }
    })()
  }, [])

  const tekSorgula = async (e) => {
    e?.preventDefault?.()
    setHata(''); setBilgi('')
    const no = sadeceRakam(numara)
    if (!/^\d{10,11}$/.test(no)) { setHata('VKN 10 hane, TCKN 11 hane olmalıdır.'); return }
    setYukleniyor(true)
    try {
      const kayit = await cariBilgiSorgula(no)
      setSonuclar(kayit ? [{ numara: no, kayit }] : [{ numara: no, hata: 'Kayıt bulunamadı' }])
    } catch (err) {
      setSonuclar([{ numara: no, hata: err?.message || 'Sorgu başarısız' }])
    } finally {
      setYukleniyor(false)
    }
  }

  const topluSorgula = async () => {
    setHata(''); setBilgi('')
    const liste = topluMetin.split(/[\s,;]+/).map(sadeceRakam).filter(Boolean)
    if (!liste.length) { setHata('Sorgulanacak numara girin.'); return }
    const tekil = [...new Set(liste)]
    if (tekil.length > 50) { setHata('Tek seferde en fazla 50 numara sorgulanabilir.'); return }
    const gecersiz = tekil.filter(n => !/^\d{10,11}$/.test(n))
    if (gecersiz.length) { setHata(`Geçersiz numara: ${gecersiz.slice(0, 8).join(', ')}`); return }
    setYukleniyor(true)
    try {
      const j = await cariBilgiTopluSorgula(tekil)
      const satirlar = tekil.map(no => ({ numara: no, kayit: j?.sonuclar?.[no] || null, hata: j?.hatalar?.[no] || (j?.sonuclar?.[no] ? '' : 'Kayıt bulunamadı') }))
      setSonuclar(satirlar)
      setBilgi(`${satirlar.filter(s => s.kayit).length} kayıt bulundu, ${satirlar.filter(s => !s.kayit).length} sonuç yok.`)
    } catch (err) {
      setHata(err?.message || 'Toplu sorgu başarısız')
    } finally {
      setYukleniyor(false)
    }
  }

  const eslesenMusteri = (no) => (clients || []).find(c =>
    (c.vkn && String(c.vkn) === String(no)) || (c.tc && String(c.tc) === String(no)))

  const musteriKartinaIsle = async (satir) => {
    const k = satir.kayit
    if (!k) return
    const no = satir.numara || k.vknTckn
    const sirket = no.length === 10
    const mevcut = eslesenMusteri(no)
    const onay = window.confirm(
      mevcut
        ? `${mevcut.name || no} müşteri kartı güncellenecek:\n\nUnvan: ${k.unvan || '-'}\nVergi Dairesi: ${k.vergiDairesi || '-'}\nAdres: ${k.adres || '-'}${k.il ? ', ' + k.il : ''}\n\nDevam edilsin mi?`
        : `Yeni müşteri kartı oluşturulacak:\n\n${k.unvan || no}\n${sirket ? 'VKN' : 'TCKN'}: ${no}\nVergi Dairesi: ${k.vergiDairesi || '-'}\nAdres: ${k.adres || '-'}${k.il ? ', ' + k.il : ''}\n\nDevam edilsin mi?`
    )
    if (!onay) return
    setIslemde(no)
    try {
      if (mevcut) {
        await updateClient(mevcut.id, {
          name: k.unvan || mevcut.name,
          taxOffice: k.vergiDairesi || mevcut.taxOffice || '',
          address: k.adres || mevcut.address || '',
          city: k.il || mevcut.city || ''
        })
        setBilgi(`${mevcut.name || no} müşteri kartı güncellendi.`)
      } else {
        await addClient({
          type: sirket ? 'company' : 'individual',
          name: k.unvan || no,
          company: sirket ? (k.unvan || '') : '',
          vkn: sirket ? no : '',
          tc: sirket ? '' : no,
          taxType: sirket ? 'Kurumlar Vergisi' : 'Gelir Vergisi',
          taxOffice: k.vergiDairesi || '',
          address: k.adres || '',
          city: k.il || ''
        })
        setBilgi(`${k.unvan || no} müşteri kartı oluşturuldu.`)
      }
      await refresh?.()
    } catch (err) {
      setHata(err?.message || 'Müşteri kartı kaydedilemedi')
    } finally {
      setIslemde('')
    }
  }

  const kopyala = async (satir) => {
    const k = satir.kayit
    const metin = [k.unvan, k.vergiDairesi, k.adres, k.il].filter(Boolean).join('\n')
    try { await navigator.clipboard.writeText(metin); setBilgi('Bilgiler panoya kopyalandı.') } catch { /* yoksay */ }
  }

  const kayitSayisi = sonuclar.filter(s => s.kayit).length

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 space-y-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-500/20 flex items-center justify-center">
            <Database className="w-5 h-5 text-blue-300" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">Cari Bilgi Sorgulama</h1>
            <p className="text-gray-400 text-sm">VKN / TCKN ile unvan, ad-soyad, adres ve vergi dairesi bilgilerini getirir.</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[11px]">
          <span className={`px-2 py-1 rounded-lg border ${saglayiciDurum.turmob ? 'bg-green-500/15 text-green-300 border-green-500/30' : 'bg-blue-900/40 text-gray-400 border-blue-700/40'}`}>
            TÜRMOB e-Birlik: {saglayiciDurum.turmob ? 'Bağlı' : 'Tanımlı değil'}
          </span>
          <span className={`px-2 py-1 rounded-lg border ${saglayiciDurum.gib ? 'bg-green-500/15 text-green-300 border-green-500/30' : 'bg-blue-900/40 text-gray-400 border-blue-700/40'}`}>
            GİB sicil: {saglayiciDurum.gib ? 'Bağlı' : 'Tanımlı değil'}
          </span>
        </div>
      </div>

      <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 p-5 space-y-4">
        <div className="flex gap-2">
          <button onClick={() => setMod('tek')} className={`px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-1.5 ${mod === 'tek' ? 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/30' : 'text-gray-400 hover:text-white border border-transparent'}`}>
            <Search className="w-4 h-4" /> Tekil Sorgu
          </button>
          <button onClick={() => setMod('toplu')} className={`px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-1.5 ${mod === 'toplu' ? 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/30' : 'text-gray-400 hover:text-white border border-transparent'}`}>
            <ListChecks className="w-4 h-4" /> Toplu Sorgu (en fazla 50)
          </button>
        </div>

        {mod === 'tek' ? (
          <form onSubmit={tekSorgula} className="flex flex-col sm:flex-row gap-3">
            <input
              value={numara}
              onChange={e => setNumara(sadeceRakam(e.target.value).slice(0, 11))}
              placeholder="VKN (10 hane) veya TCKN (11 hane)"
              inputMode="numeric"
              className="flex-1 bg-blue-900/40 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-400"
            />
            <button type="submit" disabled={yukleniyor} className="btn-gold px-6 py-2.5 flex items-center justify-center gap-2 disabled:opacity-50">
              {yukleniyor ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              Sorgula
            </button>
          </form>
        ) : (
          <div className="space-y-3">
            <textarea
              value={topluMetin}
              onChange={e => setTopluMetin(e.target.value)}
              rows={4}
              placeholder="VKN / TCKN numaralarını her satıra bir tane veya virgülle ayırarak yapıştırın"
              className="w-full bg-blue-900/40 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-400 text-sm"
            />
            <button onClick={topluSorgula} disabled={yukleniyor} className="btn-gold px-6 py-2.5 flex items-center gap-2 disabled:opacity-50">
              {yukleniyor ? <Loader2 className="w-4 h-4 animate-spin" /> : <ListChecks className="w-4 h-4" />}
              Toplu Sorgula
            </button>
          </div>
        )}

        {hata && (
          <div className="bg-red-500/15 border border-red-500/40 rounded-xl p-3 flex items-center gap-2 text-red-300 text-sm">
            <AlertCircle className="w-4 h-4 shrink-0" /> {hata}
          </div>
        )}
        {bilgi && (
          <div className="bg-green-500/15 border border-green-500/40 rounded-xl p-3 flex items-center gap-2 text-green-300 text-sm">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {bilgi}
          </div>
        )}
      </div>

      {sonuclar.length > 0 && (
        <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 overflow-hidden">
          <div className="px-4 py-3 border-b border-blue-700/30 flex items-center justify-between">
            <p className="text-white text-sm font-medium">Sonuçlar ({kayitSayisi}/{sonuclar.length})</p>
            <button onClick={() => { setSonuclar([]); setBilgi('') }} className="text-xs text-gray-400 hover:text-white">Temizle</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-blue-900/40 text-gray-300 text-xs">
                <tr>
                  <th className="text-left px-4 py-2.5">VKN / TCKN</th>
                  <th className="text-left px-4 py-2.5">Ünvan / Ad Soyad</th>
                  <th className="text-left px-4 py-2.5">Vergi Dairesi</th>
                  <th className="text-left px-4 py-2.5">Adres</th>
                  <th className="text-left px-4 py-2.5">Kaynak</th>
                  <th className="text-right px-4 py-2.5">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {sonuclar.map(s => {
                  const k = s.kayit
                  const mevcut = eslesenMusteri(s.numara)
                  return (
                    <tr key={s.numara} className="border-t border-blue-700/20 align-top">
                      <td className="px-4 py-3 text-white font-mono">{s.numara}</td>
                      {k ? (
                        <>
                          <td className="px-4 py-3 text-white">{k.unvan || [k.adi, k.soyadi].filter(Boolean).join(' ') || '-'}</td>
                          <td className="px-4 py-3 text-gray-300">{k.vergiDairesi || '-'}</td>
                          <td className="px-4 py-3 text-gray-300 max-w-md">{k.adres || '-'}{k.il ? `, ${k.il}` : ''}</td>
                          <td className="px-4 py-3">
                            <span className={`text-[10px] px-1.5 py-0.5 rounded ${k.kaynak === 'turmob' ? 'bg-purple-500/20 text-purple-300' : 'bg-blue-500/20 text-blue-300'}`}>
                              {k.kaynak === 'turmob' ? 'TÜRMOB' : 'GİB'}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              <button onClick={() => kopyala(s)} title="Kopyala" className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-blue-800/40">
                                <Copy className="w-4 h-4" />
                              </button>
                              <button onClick={() => musteriKartinaIsle(s)} disabled={islemde === s.numara} title={mevcut ? 'Müşteri kartını güncelle' : 'Müşteri kartı oluştur'} className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-yellow-500/20 text-yellow-300 hover:bg-yellow-500/30 flex items-center gap-1.5 disabled:opacity-50">
                                {islemde === s.numara ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : mevcut ? <Users className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                                {mevcut ? 'Kartı Güncelle' : 'Müşteri Oluştur'}
                              </button>
                            </div>
                          </td>
                        </>
                      ) : (
                        <td colSpan={5} className="px-4 py-3 text-red-300 text-xs">{s.hata || 'Kayıt bulunamadı'}</td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="bg-blue-900/30 border border-blue-700/30 rounded-xl p-4 text-xs text-gray-400 space-y-1">
        <p><span className="text-gray-300 font-medium">Kaynaklar:</span> Önce TÜRMOB e-Birlik entegrasyon anahtarı (Ayarlar → Cari Sorgulama) tanımlıysa kullanılır; yoksa veya sonuç gelmezse GİB e-Arşiv sicil servisi (Ayarlar → GİB Bağlantı Merkezi’ndeki yönetici hesabı) devreye girer.</p>
        <p>TCKN (11 hane) girildiğinde gerçek kişi, VKN (10 hane) girildiğinde şirket kabul edilir. “Müşteri Oluştur” yeni kart açar; mevcut kart varsa yalnızca ünvan, vergi dairesi, adres ve il güncellenir.</p>
      </div>
    </div>
  )
}
