import { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useClients } from '../hooks/useClients'
import { supabase } from '../lib/supabase'
import { ArrowLeft, ListChecks, CheckCircle, XCircle, Plus, Trash2 } from 'lucide-react'
import { sgkBeyanTipleri, sgkHesaplariniKaydet, sgkIsyerleriniGetir, sgkProfiliniNormalizeEt, yeniSgkIsyeri } from '../utils/sgkIsyerleri'

const UC_AYLIK_DONEM_AYLARI = [2, 5, 8, 11]
const HIZLI_BEYAN_SECENEKLERI = [
  { id: 'kdv2', label: 'KDV2', options: [{ value: 'aylik', label: 'Var' }, { value: 'yok', label: 'Yok' }] },
  { id: 'muhtasar', label: 'Muhtasar', options: [{ value: 'aylik', label: 'Aylık' }, { value: '3aylik', label: '3 Aylık' }, { value: 'ikisi', label: 'İkisi (Aylık + 3 Aylık)' }, { value: 'yok', label: 'Yok' }] },
  { id: 'sgk', label: 'SGK', options: [{ value: 'aylik', label: 'Var' }, { value: 'yok', label: 'Yok' }] },
  { id: 'poset', label: 'Poşet / GEKAP (3 Aylık)', options: [{ value: '3aylik', label: '3 Aylık' }, { value: 'yok', label: 'Yok' }] },
]

export function beyanSatiriOlustur(period) {
  const satir = {}
  for (let month = 0; month < 12; month++) {
    if (period === 'ikisi') {
      // Her ay hem aylik hem 3 aylik muhtasar beyani var
      satir[month] = { period: 'ikisi', active: true }
      continue
    }
    const active = period === 'aylik' || (period === '3aylik' && UC_AYLIK_DONEM_AYLARI.includes(month))
    satir[month] = { period: active ? period : 'yok', active }
  }
  return satir
}

export function beyanTopluSecim(satir) {
  const aylar = Array.from({ length: 12 }, (_, month) => satir?.[month])
  if (aylar.every(data => data?.active && data.period === 'aylik')) return 'aylik'
  if (aylar.every(data => data?.active && data.period === 'ikisi')) return 'ikisi'
  if (aylar.every((data, month) => {
    const ucAylikAy = UC_AYLIK_DONEM_AYLARI.includes(month)
    return ucAylikAy ? data?.active && data.period === '3aylik' : data && !data.active && data.period === 'yok'
  })) return '3aylik'
  if (aylar.every(data => data && !data.active)) return 'yok'
  return ''
}

export default function ClientBeyanProfile() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { updateClient } = useAuth()
  const { clients, refresh: refreshClients } = useClients()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [client, setClient] = useState(null)
  const [beyanProfile, setBeyanProfile] = useState({})
  const [sgkIsyerleri, setSgkIsyerleri] = useState([])

  const months = [
    'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
    'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'
  ]

  // Temel beyan tipleri
  // tumBeyanTipleri listesi generateDefaultProfile icinde tanimlandi; bu sabit artik kullanilmiyor
  const temelBeyanTipleri = [
    { id: 'kdv', label: 'KDV', icon: '📄' },
    { id: 'kdv2', label: 'KDV2', icon: '📄' },
    { id: 'muhtasar', label: 'Muhtasar', icon: '📄' },
    { id: 'sgk', label: 'SGK', icon: '🏥' },
  ]

  const getBeyanTipleri = useCallback((clientData, kayitliIsyerleri) => {
    // Artik tum beyan tipleri listede gorunecek (varsayilan profil kapalilari pasif yapar)
    const tipler = [
      { id: 'kdv', label: 'KDV', icon: '📄' },
      { id: 'kdv2', label: 'KDV2', icon: '📄' },
      { id: 'muhtasar', label: 'Muhtasar', icon: '📄' },
      ...sgkBeyanTipleri(clientData || {}, kayitliIsyerleri),
      { id: 'gecici_vergi', label: 'Geçici Vergi', icon: '📊' },
      { id: 'poset', label: 'Poşet / GEKAP (3 Aylık)', icon: '🛍️' },
      { id: 'kurumlar_vergi', label: 'Kurumlar Vergisi', icon: '🏢' },
      { id: 'gelir_vergi', label: 'Gelir Vergisi', icon: '👤' },
    ]
    if (clientData?.edefter === true) {
      tipler.push({ id: 'edefter', label: 'e-Defter', icon: '📓' })
    }
    return tipler
  }, [])

  const generateDefaultProfile = useCallback((clientData) => {
    const profile = {}
    const type = clientData?.type
    const isPartner = !!clientData?.parentClientId

    // Tum beyan tipleri listesi (kullanici isterse kapalilari da acabilir)
    const tumBeyanTipleri = [
      { id: 'kdv', label: 'KDV', icon: '📄' },
      { id: 'kdv2', label: 'KDV2', icon: '📄' },
      { id: 'muhtasar', label: 'Muhtasar', icon: '📄' },
      ...sgkBeyanTipleri(clientData || {}),
      { id: 'gecici_vergi', label: 'Geçici Vergi', icon: '📊' },
      { id: 'poset', label: 'Poşet / GEKAP (3 Aylık)', icon: '🛍️' },
      { id: 'kurumlar_vergi', label: 'Kurumlar Vergisi', icon: '🏢' },
      { id: 'gelir_vergi', label: 'Gelir Vergisi', icon: '👤' },
    ]
    if (clientData?.edefter === true) {
      tumBeyanTipleri.push({ id: 'edefter', label: 'e-Defter', icon: '📓' })
    }

    // Musteri turune gore varsayilan olarak ACIK olacak beyanlar
    let varsayilanAcik = []
    if (type === 'dernek') {
      varsayilanAcik = ['kdv', 'muhtasar']
    } else if (type === 'apartman_yonetimi') {
      varsayilanAcik = []
    } else if (type === 'adi_ortaklik') {
      varsayilanAcik = ['kdv', 'muhtasar']
    } else if (isPartner) {
      varsayilanAcik = ['gelir_vergi', 'gecici_vergi']
    } else {
      // Standart sirket/gercek kisi
      varsayilanAcik = ['kdv', 'muhtasar', 'gecici_vergi']
      const taxType = clientData?.taxType || ''
      if (taxType === 'Kurumlar Vergisi' || type === 'company') {
        varsayilanAcik.push('kurumlar_vergi')
      }
      if (taxType === 'Gelir Vergisi' || type === 'individual') {
        varsayilanAcik.push('gelir_vergi')
      }
    }

    tumBeyanTipleri.forEach(beyan => {
      const varsayilanAcikMi = varsayilanAcik.includes(beyan.id)
      profile[beyan.id] = {}

      if (beyan.id === 'gecici_vergi') {
        for (let month = 0; month < 12; month++) {
          if (varsayilanAcikMi && [2, 5, 8, 11].includes(month)) {
            profile[beyan.id][month] = { period: '3aylik', active: true }
          } else {
            profile[beyan.id][month] = { period: 'yok', active: false }
          }
        }
      } else if (beyan.id === 'kurumlar_vergi') {
        for (let month = 0; month < 12; month++) {
          if (varsayilanAcikMi && month === 3) {
            profile[beyan.id][month] = { period: 'yillik', active: true }
          } else {
            profile[beyan.id][month] = { period: 'yok', active: false }
          }
        }
      } else if (beyan.id === 'gelir_vergi') {
        for (let month = 0; month < 12; month++) {
          if (varsayilanAcikMi && month === 2) {
            profile[beyan.id][month] = { period: 'yillik', active: true }
          } else {
            profile[beyan.id][month] = { period: 'yok', active: false }
          }
        }
      } else if (beyan.id === 'edefter') {
        const period = clientData?.edefterPeriod || 'aylik'
        for (let month = 0; month < 12; month++) {
          if (!varsayilanAcikMi) {
            profile[beyan.id][month] = { period: 'yok', active: false }
          } else if (period === '3aylik' && ![2, 5, 8, 11].includes(month)) {
            profile[beyan.id][month] = { period: 'yok', active: false }
          } else {
            profile[beyan.id][month] = { period: period, active: true }
          }
        }
      } else if (beyan.id === 'muhtasar') {
        profile[beyan.id] = beyanSatiriOlustur(varsayilanAcikMi ? '3aylik' : 'yok')
      } else if (beyan.id === 'poset') {
        // GEKAP poşet beyanı çeyreklik ve opt-in: varsayılan kapalı,
        // açıldığında yalnızca çeyrek SON ayı (Mart/Haziran/Eylül/Aralık) işaretlenir.
        profile[beyan.id] = beyanSatiriOlustur('yok')
      } else if (beyan.id === 'kdv2' || beyan.id === 'sgk') {
        profile[beyan.id] = beyanSatiriOlustur(varsayilanAcikMi ? 'aylik' : 'yok')
      } else {
        for (let month = 0; month < 12; month++) {
          profile[beyan.id][month] = { period: 'aylik', active: varsayilanAcikMi }
        }
      }
    })
    return sgkProfiliniNormalizeEt(profile, clientData)
  }, [])

  useEffect(() => {
    const loadClient = async () => {
      setLoading(true)
      let found = clients.find(c => c.id === parseInt(id))
      
      // Supabase'den guncel veriyi cek
      try {
        const { data, error } = await supabase
          .from('clients')
          .select('id, name, type, company, vkn, tc, tax_type, edefter, edefter_period, parent_client_id, beyan_profile, luca_bilgileri, sgk_user, sgk_isyeri_kodu, sgk_sistem_sifre, sgk_isyeri_sifre')
          .eq('id', parseInt(id))
          .single()
        if (!error && data) {
          found = data
        }
      } catch (e) {
        console.error('Client cekme hatasi:', e)
      }

      if (found) {
        // Normalize: snake_case field'lari da camelCase'e cek
        const normalized = {
          ...found,
          taxType: found.taxType || found.tax_type || '',
          edefterPeriod: found.edefterPeriod || found.edefter_period || 'aylik',
          parentClientId: found.parentClientId || found.parent_client_id || null,
          lucaBilgileri: found.lucaBilgileri || found.luca_bilgileri || {},
          sgkUser: found.sgkUser || found.sgk_user || '',
          sgkIsyeriKodu: found.sgkIsyeriKodu || found.sgk_isyeri_kodu || '',
          sgkSistemSifre: found.sgkSistemSifre || found.sgk_sistem_sifre || '',
          sgkIsyeriSifre: found.sgkIsyeriSifre || found.sgk_isyeri_sifre || '',
        }
        setClient(normalized)
        setSgkIsyerleri(sgkIsyerleriniGetir(normalized))
        const kayitliProfil = found.beyan_profile || found.beyanProfile
        const hasProfile = kayitliProfil && Object.keys(kayitliProfil).length > 0
        let profile = hasProfile ? kayitliProfil : generateDefaultProfile(normalized)

        // e-Defter periyodunu musteri kartindaki secimle senkronla
        // (musteri kartinda 3 aylik secildiyse profilde de 3 aylik gorunmeli)
        if (normalized.edefter) {
          const period = String(normalized.edefterPeriod || 'aylik')
            .toLowerCase().replace(/[\s_-]/g, '') === '3aylik' ? '3aylik' : 'aylik'
          const edefterSatiri = {}
          for (let month = 0; month < 12; month++) {
            const aktifMi = period === '3aylik' ? [2, 5, 8, 11].includes(month) : true
            edefterSatiri[month] = aktifMi
              ? { period, active: true }
              : { period: 'yok', active: false }
          }
          profile = { ...profile, edefter: edefterSatiri }
        }

        setBeyanProfile(sgkProfiliniNormalizeEt(profile, normalized))
      }
      setLoading(false)
    }
    loadClient()
  }, [id, clients, generateDefaultProfile])

  // ✅ Aktif/Pasif değiştirme fonksiyonu
  const toggleActive = (beyanId, month) => {
    if (beyanId === 'poset' && !UC_AYLIK_DONEM_AYLARI.includes(month)) return
    setBeyanProfile(prev => {
      const newProfile = { ...prev, [beyanId]: { ...(prev[beyanId] || {}) } }
      const current = newProfile[beyanId][month] || { period: 'aylik', active: true }
      const yeniAktif = !current.active
      let period = current.period || 'aylik'
      if (beyanId === 'poset') {
        // 3 aylık GEKAP: çeyrek sonu ayında açılır, kapanınca 'yok' olur
        period = yeniAktif ? '3aylik' : 'yok'
      } else if (yeniAktif && period === 'yok') {
        period = 'aylik'
      }
      newProfile[beyanId][month] = {
        ...current,
        period,
        active: yeniAktif
      }
      return newProfile
    })
  }

  const handleBulkPeriodChange = (beyanId, period) => {
    setBeyanProfile(prev => {
      const yeni = { ...prev }
      const idler = beyanId === 'sgk' ? sgkBeyanTipleri(client, sgkIsyerleri).map(isyeri => isyeri.id) : [beyanId]
      idler.forEach(id => { yeni[id] = beyanSatiriOlustur(period) })
      return yeni
    })
  }

  // ✅ Periyot değiştirme fonksiyonu
  const handlePeriodChange = (beyanId, month, period) => {
    if (beyanId === 'poset' && !UC_AYLIK_DONEM_AYLARI.includes(month)) return
    setBeyanProfile(prev => {
      const newProfile = { ...prev, [beyanId]: { ...(prev[beyanId] || {}) } }
      newProfile[beyanId][month] = {
        ...newProfile[beyanId][month],
        period: period,
        active: period !== 'yok'
      }
      return newProfile
    })
  }

  const sgkIsyeriAdiniDegistir = (isyeriId, kisaAd) => {
    setSgkIsyerleri(onceki => onceki.map(isyeri => isyeri.id === isyeriId ? { ...isyeri, kisaAd } : isyeri))
  }

  const sgkListeyeDahilEtmeDegistir = (isyeriId, listeyeDahilEtme) => {
    setSgkIsyerleri(onceki => onceki.map(isyeri => isyeri.id === isyeriId ? { ...isyeri, listeyeDahilEtme } : isyeri))
  }

  const sgkIsyeriEkle = () => {
    const yeni = yeniSgkIsyeri(sgkIsyerleri)
    setSgkIsyerleri(onceki => [...onceki, yeni])
    setBeyanProfile(onceki => ({
      ...onceki,
      [yeni.id]: beyanSatiriOlustur(beyanTopluSecim(onceki.sgk) === 'yok' ? 'yok' : 'aylik'),
    }))
  }

  const sgkIsyeriSil = isyeriId => {
    if (isyeriId === 'sgk' || !window.confirm('Bu SGK işyeri listeden kaldırılsın mı? Daha önce yüklenen evraklar silinmez.')) return
    setSgkIsyerleri(onceki => onceki.filter(isyeri => isyeri.id !== isyeriId))
    setBeyanProfile(onceki => {
      const yeni = { ...onceki }
      delete yeni[isyeriId]
      return yeni
    })
  }

  const handleSave = async () => {
    const adlar = sgkIsyerleri.map(isyeri => isyeri.kisaAd.trim().toLocaleLowerCase('tr'))
    if (adlar.some(ad => !ad) || new Set(adlar).size !== adlar.length) {
      alert('Her SGK işyeri için farklı bir kısa ad girin.')
      return
    }
    setSaving(true)
    try {
      const cleanProfile = {}
      Object.entries(beyanProfile).forEach(([beyanId, months]) => {
        cleanProfile[beyanId] = {}
        Object.entries(months).forEach(([month, data]) => {
          if (data && data.period) {
            cleanProfile[beyanId][month] = {
              period: data.period,
              active: !!data.active
            }
          }
        })
      })

      console.log('Gonderilen profil:', cleanProfile)

      const guncelSgkHesaplar = sgkHesaplariniKaydet(sgkIsyerleri)
      const guncelLucaBilgileri = { ...(client.lucaBilgileri || {}), sgkHesaplar: guncelSgkHesaplar }

      // 2.8.442: AuthContext.updateClient uzerinden kaydet — dogrudan
      // supabase.update() clients:raw onbellegini temizlemiyordu; sayfaya
      // donuldugunde eski profil gorunup "kaydedilmedi" izlenimi veriyordu.
      const sonuc = await updateClient(parseInt(id), {
        beyanProfile: cleanProfile,
        lucaBilgileri: guncelLucaBilgileri
      })

      setSaving(false)

      if (!sonuc?.success) {
        console.error('Kaydetme hatasi:', sonuc?.error)
        alert('Kaydetme sirasinda hata olustu: ' + (sonuc?.error || 'bilinmeyen hata'))
      } else {
        // Client state'ini de guncelle ki yeniden yuklemede kaybolmasin
        setClient(prev => prev ? { ...prev, beyanProfile: cleanProfile, beyan_profile: cleanProfile, lucaBilgileri: guncelLucaBilgileri, luca_bilgileri: guncelLucaBilgileri } : prev)
        // Cache'i yenile ve musteri detay sayfasina don
        await refreshClients()
        alert('Beyan profili basariyla kaydedildi!')
        navigate(`/admin/client/${id}`)
      }
    } catch (err) {
      setSaving(false)
      console.error('Kaydetme exception:', err)
      alert('Kaydetme sirasinda hata olustu: ' + err.message)
    }
  }

  const getPeriodColor = (period) => {
    const colors = {
      'aylik': 'bg-blue-500/20 text-blue-400 border-blue-500/30',
      '3aylik': 'bg-purple-500/20 text-purple-400 border-purple-500/30',
      'ikisi': 'bg-amber-500/20 text-amber-300 border-amber-500/30',
      'yillik': 'bg-green-500/20 text-green-400 border-green-500/30',
      'yok': 'bg-gray-500/20 text-gray-400 border-gray-500/30'
    }
    return colors[period] || 'bg-gray-500/20 text-gray-400 border-gray-500/30'
  }

  const getPeriodOptions = (beyanId) => {
    if (beyanId === 'muhtasar') {
      return [
        { value: 'aylik', label: 'Aylık' },
        { value: '3aylik', label: '3 Aylık' },
        { value: 'ikisi', label: 'İkisi' },
        { value: 'yok', label: 'Yok' }
      ]
    }
    const options = [
      { value: 'aylik', label: 'Aylık' },
      { value: 'yok', label: 'Yok' }
    ]
    if (beyanId === 'poset') {
      // GEKAP poşet: yalnızca 3 aylık (çeyrek sonu ayı) veya yok
      return [
        { value: '3aylik', label: '3 Aylık' },
        { value: 'yok', label: 'Yok' }
      ]
    }
    if (beyanId === 'gecici_vergi' || beyanId === 'edefter') {
      options.push({ value: '3aylik', label: '3 Aylık' })
    }
    if (beyanId === 'kurumlar_vergi' || beyanId === 'gelir_vergi') {
      options.push({ value: 'yillik', label: 'Yıllık' })
    }
    return options
  }

  const getBeyanSummary = (beyanId) => {
    const data = beyanProfile[beyanId] || {}
    let activeCount = 0
    for (let month = 0; month < 12; month++) {
      if (data[month]?.active) activeCount++
    }
    return { total: 12, active: activeCount }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-yellow-400"></div>
      </div>
    )
  }

  if (!client) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-8">
        <div className="text-center py-12">
          <h2 className="text-2xl font-bold text-white">Müşteri bulunamadı</h2>
          <button onClick={() => navigate('/admin')} className="bg-blue-600 text-white px-4 py-2 rounded-lg mt-4">
            Geri Dön
          </button>
        </div>
      </div>
    )
  }

  const beyanTipleri = getBeyanTipleri(client, sgkIsyerleri)

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between mb-8">
        <div className="flex items-center space-x-4">
          <button onClick={() => navigate(`/admin/client/${id}`)} className="text-gray-400 hover:text-white transition-colors" title="Müşteri detayına dön">
            <ArrowLeft className="w-6 h-6" />
          </button>
          <div>
            <h1 className="text-3xl font-bold text-white flex items-center space-x-3">
              <ListChecks className="w-8 h-8 text-yellow-400" />
              <span>Beyan Profili</span>
            </h1>
            <p className="text-gray-400 text-sm">
              {client.name} - {client.type === 'company' ? `🏢 Sirket · VKN: ${client.vkn}` : client.type === 'adi_ortaklik' ? `🤝 Adi Ortaklik · VKN: ${client.vkn}` : client.type === 'apartman_yonetimi' ? `🏢 Apartman Yonetimi · VKN: ${client.vkn}` : `👤 Bireysel · TC: ${client.tc}`}
            </p>
            {client.edefter && (
              <span className="text-xs bg-green-500/20 text-green-400 px-2 py-0.5 rounded-full ml-2">
                📓 e-Defter ({client.edefterPeriod === 'aylik' ? 'Aylık' : '3 Aylık'})
              </span>
            )}
          </div>
        </div>
        <button 
          onClick={handleSave} 
          disabled={saving}
          className="bg-gradient-to-r from-yellow-400 to-yellow-600 text-blue-950 px-6 py-2 rounded-lg font-semibold hover:shadow-lg hover:shadow-yellow-500/30 transition-all duration-300 disabled:opacity-50"
        >
          {saving ? 'Kaydediliyor...' : 'Profili Kaydet'}
        </button>
      </div>

      {/* SGK işyerleri */}
      <div className="mb-6 rounded-2xl border border-orange-500/30 bg-orange-500/5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-white">SGK İşyerleri</h2>
            <p className="mt-1 text-sm text-gray-400">Birden fazla SGK işyeri varsa her birine farklı bir kısa ad verin. Aylık beyan takibinde durum ve evrakları ayrı izlenir.</p>
          </div>
          <button type="button" onClick={sgkIsyeriEkle} className="flex items-center gap-2 rounded-lg bg-orange-500/20 px-4 py-2 text-sm font-medium text-orange-300 hover:bg-orange-500/30">
            <Plus className="h-4 w-4" /> SGK İşyeri Ekle
          </button>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sgkIsyerleri.map((isyeri, indeks) => (
            <div key={isyeri.id} className="flex items-end gap-2 rounded-xl border border-blue-700/30 bg-blue-900/30 p-3">
              <label className="min-w-0 flex-1 text-xs text-gray-400">
                SGK işyeri {indeks + 1} · Kısa ad
                <input
                  value={isyeri.kisaAd}
                  maxLength={40}
                  onChange={event => sgkIsyeriAdiniDegistir(isyeri.id, event.target.value)}
                  placeholder={indeks === 0 ? 'Merkez' : 'Örn. Depo, Şube'}
                  aria-label={`SGK işyeri ${indeks + 1} kısa adı`}
                  className="mt-1 w-full rounded-lg border border-blue-600/50 bg-blue-950/70 px-3 py-2 text-sm text-white focus:border-yellow-400 focus:outline-none"
                />
                {isyeri.isyeriKodu && <span className="mt-1 block truncate text-[11px] text-gray-500">İşyeri no: {isyeri.isyeriKodu}</span>}
              </label>
              <label className="flex max-w-28 cursor-pointer items-center gap-1.5 pb-2 text-[11px] leading-tight text-gray-300" title="İşaretlenirse beyan profili ve aylık beyan takip listelerinde gösterilmez">
                <input
                  type="checkbox"
                  checked={!!isyeri.listeyeDahilEtme}
                  onChange={event => sgkListeyeDahilEtmeDegistir(isyeri.id, event.target.checked)}
                  className="h-4 w-4 accent-orange-500"
                />
                Listeye dahil etme
              </label>
              {indeks > 0 && (
                <button type="button" onClick={() => sgkIsyeriSil(isyeri.id)} className="rounded-lg p-2 text-red-400 hover:bg-red-500/20" title="SGK işyerini listeden kaldır">
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Beyan Tablosu */}
      <div className="bg-blue-800/20 rounded-2xl border border-blue-700/30 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[800px]">
            <thead className="bg-blue-900/30">
              <tr>
                <th className="px-4 py-3 text-left text-gray-400 text-sm font-medium min-w-[120px]">Beyan Türü</th>
                {months.map((month, i) => (
                  <th key={i} className="px-2 py-3 text-center text-gray-400 text-xs font-medium">{month.substring(0, 3)}</th>
                ))}
                <th className="px-4 py-3 text-center text-gray-400 text-xs font-medium min-w-[80px]">Özet</th>
              </tr>
            </thead>
            <tbody>
              {beyanTipleri.map((beyan) => {
                const summary = getBeyanSummary(beyan.id)
                return (
                  <tr key={beyan.id} className="border-t border-blue-700/30 hover:bg-blue-800/20 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center space-x-2">
                        <span className="text-lg">{beyan.icon}</span>
                        <span className="text-white text-sm font-medium">{beyan.label}</span>
                        {beyan.id === 'edefter' && (
                          <span className="text-xs bg-green-500/20 text-green-400 px-1.5 py-0.5 rounded">
                            {client?.edefterPeriod === 'aylik' ? 'Aylık' : '3 Aylık'}
                          </span>
                        )}
                      </div>
                    </td>
                    {months.map((_, monthIndex) => {
                      const data = beyanProfile[beyan.id]?.[monthIndex]
                      const posetDisi = beyan.id === 'poset' && !UC_AYLIK_DONEM_AYLARI.includes(monthIndex)
                      const period = posetDisi ? 'yok' : (data?.period || (beyan.id === 'poset' ? '3aylik' : 'aylik'))
                      const active = posetDisi ? false : (data?.active ?? true)
                      
                      return (
                        <td key={monthIndex} className="px-2 py-2 text-center">
                          <div className="flex items-center justify-center space-x-1">
                            <select
                              value={period}
                              disabled={posetDisi}
                              onChange={(e) => handlePeriodChange(beyan.id, monthIndex, e.target.value)}
                              className={`text-xs rounded-lg px-1.5 py-1 border ${getPeriodColor(period)} focus:outline-none focus:border-yellow-400 transition-colors w-full max-w-[70px] ${posetDisi ? 'opacity-40 cursor-not-allowed' : ''}`}
                            >
                              {getPeriodOptions(beyan.id).map(opt => (
                                <option key={opt.value} value={opt.value} title={opt.label}>
                                  {opt.value === 'ikisi' ? 'İkisi' : opt.label.substring(0, 4)}
                                </option>
                              ))}
                            </select>
                            {/* ✅ Aktif/Pasif Butonu */}
                            <button
                              disabled={posetDisi}
                              onClick={() => toggleActive(beyan.id, monthIndex)}
                              className={`w-5 h-5 rounded-full transition-all flex items-center justify-center ${
                                active 
                                  ? 'bg-green-500 hover:bg-green-400 text-white' 
                                  : 'bg-gray-600 hover:bg-gray-500 text-gray-300'
                              } ${posetDisi ? 'opacity-30 cursor-not-allowed' : ''}`}
                              className={`w-5 h-5 rounded-full transition-all flex items-center justify-center ${
                                active 
                                  ? 'bg-green-500 hover:bg-green-400 text-white' 
                                  : 'bg-gray-600 hover:bg-gray-500 text-gray-300'
                              }`}
                              title={active ? 'Pasif Yap' : 'Aktif Yap'}
                            >
                              {active ? (
                                <CheckCircle className="w-3 h-3" />
                              ) : (
                                <XCircle className="w-3 h-3" />
                              )}
                            </button>
                          </div>
                        </td>
                      )
                    })}
                    <td className="px-4 py-3 text-center">
                      <div className="flex flex-col items-center">
                        <span className={`text-xs font-medium ${
                          summary.active === summary.total ? 'text-green-400' :
                          summary.active > 0 ? 'text-yellow-400' : 'text-gray-500'
                        }`}>
                          {summary.active}/{summary.total}
                        </span>
                        <div className="w-full h-1 bg-blue-900/50 rounded-full overflow-hidden max-w-[40px]">
                          <div 
                            className={`h-full rounded-full ${
                              summary.active === summary.total ? 'bg-green-400' :
                              summary.active > 0 ? 'bg-yellow-400' : 'bg-gray-500'
                            }`}
                            style={{ width: `${(summary.active / summary.total) * 100}%` }}
                          />
                        </div>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-6 rounded-2xl border border-blue-700/30 bg-blue-800/20 p-5">
        <h2 className="text-lg font-semibold text-white">Hızlı Beyan Ayarları</h2>
        <p className="mt-1 text-sm text-gray-400">Seçim ilgili satırın tüm aylarına uygulanır. Kalıcı olması için Profili Kaydet düğmesini kullanın.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {HIZLI_BEYAN_SECENEKLERI.map(secenek => {
            const sgkSecimleri = secenek.id === 'sgk' ? sgkBeyanTipleri(client, sgkIsyerleri).map(isyeri => beyanTopluSecim(beyanProfile[isyeri.id])) : []
            const deger = secenek.id === 'sgk'
              ? (sgkSecimleri.length > 0 && sgkSecimleri.every(secim => secim === sgkSecimleri[0]) ? sgkSecimleri[0] : '')
              : beyanTopluSecim(beyanProfile[secenek.id])
            return (
              <label key={secenek.id} className="flex flex-col gap-2 text-sm font-medium text-gray-300">
                {secenek.label}
                <select
                  aria-label={`${secenek.label} toplu seçim`}
                  value={deger}
                  onChange={(event) => handleBulkPeriodChange(secenek.id, event.target.value)}
                  className="rounded-lg border border-blue-600/50 bg-blue-950/70 px-3 py-2 text-white focus:border-yellow-400 focus:outline-none"
                >
                  {deger === '' && <option value="" disabled>Karışık</option>}
                  {secenek.options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
            )
          })}
        </div>
      </div>

      {/* Lejant */}
      <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="flex items-center space-x-2 p-3 bg-blue-800/20 rounded-lg border border-blue-700/30">
          <div className="w-3 h-3 rounded-full bg-green-500"></div>
          <span className="text-gray-300 text-xs">Aktif</span>
        </div>
        <div className="flex items-center space-x-2 p-3 bg-blue-800/20 rounded-lg border border-blue-700/30">
          <div className="w-3 h-3 rounded-full bg-gray-500"></div>
          <span className="text-gray-300 text-xs">Pasif</span>
        </div>
        <div className="flex items-center space-x-2 p-3 bg-blue-800/20 rounded-lg border border-blue-700/30">
          <span className="text-gray-300 text-xs">📌 Yeşil buton <span className="text-green-400">Aktif</span> / Gri buton <span className="text-gray-400">Pasif</span></span>
        </div>
        <div className="flex items-center space-x-2 p-3 bg-blue-800/20 rounded-lg border border-blue-700/30">
          <span className="text-gray-300 text-xs">🔄 Tıkla değiştir</span>
        </div>
      </div>

      {/* Kısayol Butonları */}
      <div className="mt-6 flex flex-wrap gap-3">
        <button 
          onClick={() => {
            const newProfile = generateDefaultProfile(client)
            setBeyanProfile(newProfile)
          }}
          className="bg-blue-500/20 text-blue-400 px-4 py-2 rounded-lg text-sm hover:bg-blue-500/30 transition-colors"
        >
          Varsayılan Profil
        </button>
        <button 
          onClick={() => {
            if (window.confirm('Tüm beyanları aktifleştirmek istediğinize emin misiniz?')) {
              const newProfile = {}
              beyanTipleri.forEach(beyan => {
                newProfile[beyan.id] = {}
                for (let month = 0; month < 12; month++) {
                  let period = 'aylik'
                  let active = true
                  if (beyan.id === 'edefter') {
                    period = client?.edefterPeriod || 'aylik'
                    if (period === '3aylik' && ![2, 5, 8, 11].includes(month)) {
                      period = 'yok'
                      active = false
                    }
                  } else if (beyan.id === 'poset') {
                    // GEKAP: yalnızca çeyrek sonu aylarında 3 aylık olarak açılır
                    active = UC_AYLIK_DONEM_AYLARI.includes(month)
                    period = active ? '3aylik' : 'yok'
                  }
                  newProfile[beyan.id][month] = { period, active }
                }
              })
              setBeyanProfile(newProfile)
            }
          }}
          className="bg-green-500/20 text-green-400 px-4 py-2 rounded-lg text-sm hover:bg-green-500/30 transition-colors"
        >
          Tümünü Aktifleştir
        </button>
        <button 
          onClick={() => {
            if (window.confirm('Tüm beyanları pasifleştirmek istediğinize emin misiniz?')) {
              const newProfile = {}
              beyanTipleri.forEach(beyan => {
                newProfile[beyan.id] = {}
                for (let month = 0; month < 12; month++) {
                  newProfile[beyan.id][month] = { 
                    period: 'yok', 
                    active: false 
                  }
                }
              })
              setBeyanProfile(newProfile)
            }
          }}
          className="bg-red-500/20 text-red-400 px-4 py-2 rounded-lg text-sm hover:bg-red-500/30 transition-colors"
        >
          Tümünü Pasifleştir
        </button>
      </div>
    </div>
  )
}