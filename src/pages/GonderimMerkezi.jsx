import { useState, useEffect, useMemo, useCallback } from 'react'
import { useClients } from '../hooks/useClients'
import { supabase } from '../lib/supabase'
import {
  Send, MessageCircle, Mail, CheckSquare, Square,
  Search, Filter, Calendar, FileText, RefreshCw,
  CheckCircle, XCircle, Clock, Phone, AtSign, Trash2, AlertTriangle
} from 'lucide-react'
import { sendEmail, sendDocumentViaWhatsAppChannel } from '../services/whatsappService'
import { getSettings } from '../services/settingsService'
import { createNotification } from '../services/notificationService'
import { odemeGonderimAdresleri } from '../utils/odemeGonderimKuyrugu'
import { formatDateTimeTR } from '../utils/dateUtils'

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']

const BEYAN_TIPLERI = [
  { id: 'kdv', label: 'KDV' },
  { id: 'kdv2', label: 'KDV2' },
  { id: 'muhtasar', label: 'Muhtasar' },
  { id: 'sgk', label: 'SGK' },
  { id: 'gecici_vergi', label: 'Geçici Vergi' },
  { id: 'kurumlar_vergi', label: 'Kurumlar Vergisi' },
  { id: 'gelir_vergi', label: 'Gelir Vergisi' },
  { id: 'muhtasar_3aylik', label: 'Muhtasar (3 Aylık)' },
]

const DURUM_LABELS = {
  onaylandi: 'Onaylandı',
  tahakkuk_gonderildi: 'Tahakkuk Kesildi'
}

export default function GonderimMerkezi() {
  const { clients: allClients, loading: clientsLoading, refresh } = useClients()
  const [logs, setLogs] = useState([])
  const [logsLoading, setLogsLoading] = useState(false)
  const [logChannel, setLogChannel] = useState('all') // all | email | whatsapp
  const [logSearch, setLogSearch] = useState('')
  const [selectedItems, setSelectedItems] = useState(new Set())
  const [sending, setSending] = useState(false)
  const [settings, setSettings] = useState(null)
  const [sendingMap, setSendingMap] = useState({})

  const [filters, setFilters] = useState({
    search: '',
    beyanType: 'all',
    year: new Date().getFullYear().toString(),
    month: 'all',
    status: 'all',
    sentFilter: 'unsent' // all | sent | unsent (varsayilan: bekleyenler)
  })

  useEffect(() => {
    getSettings().then(setSettings).catch(err => console.error('Ayarlar yuklenemedi:', err))
  }, [])

  // Onaylanmis / tahakkuk kesilmis beyanlari listele
  const pendingItems = useMemo(() => {
    const items = []
    allClients.forEach(client => {
      const durumlar = client.beyanDurumlari || {}
      Object.entries(durumlar).forEach(([key, value]) => {
        if (value !== 'onaylandi' && value !== 'tahakkuk_gonderildi') return
        const parts = key.split('_')
        if (parts.length < 3) return
        const year = parseInt(parts[0])
        const month = parseInt(parts[1])
        const beyanType = parts.slice(2).join('_')
        if (!year || isNaN(month) || !beyanType) return
        if (beyanType === 'edefter') return // e-Defter gonderim gerektirmez, sadece durum takibi

        // Gonderim bilgisi (eski + yeni format)
        const gonderildiEski = durumlar[`${key}_gonderildi`] === true || durumlar[`${key}_gonderildi`] === 'true'
        const kanal = durumlar[`${key}_gonderim_kanali`] || ''
        const gonderimTarihi = durumlar[`${key}_gonderim_tarihi`] || ''
        const beyanGonderildi = durumlar[`${key}_beyanname_gonderildi`] === true || durumlar[`${key}_beyanname_gonderildi`] === 'true'
        const beyanKanal = durumlar[`${key}_beyanname_gonderim_kanali`] || ''
        const beyanTarihi = durumlar[`${key}_beyanname_gonderim_tarihi`] || ''
        const tahakkukGonderildi = durumlar[`${key}_tahakkuk_gonderildi`] === true || durumlar[`${key}_tahakkuk_gonderildi`] === 'true'
        const tahakkukKanal = durumlar[`${key}_tahakkuk_gonderim_kanali`] || ''
        const tahakkukTarihi = durumlar[`${key}_tahakkuk_gonderim_tarihi`] || ''
        // Satirin tamami gonderilmis kabul edilirse her iki belge de gonderilmis olmali;
        // gonderilmisleri gizle/goster filtreleri icin bu kriter kullanilir.
        const gonderildi = gonderildiEski || (beyanGonderildi && tahakkukGonderildi)

        items.push({
          clientId: client.id,
          clientName: client.name,
          phone: client.whatsapp || client.phone || '',
          email: client.email || '',
          year,
          month,
          beyanType,
          beyanLabel: BEYAN_TIPLERI.find(b => b.id === beyanType)?.label || beyanType,
          status: value,
          durumKey: key,
          gonderildi,
          kanal,
          gonderimTarihi,
          beyanGonderildi,
          beyanKanal,
          beyanTarihi,
          tahakkukGonderildi,
          tahakkukKanal,
          tahakkukTarihi,
          beyanUrlKey: `${key}_beyan_url`,
          tahakkukUrlKey: `${key}_tahakkuk_url`,
          // Drive belge adresleri dogrudan beyan_durumlari'nda tutulur
          // (/api/drive-dosya?id=...). Eski Supabase Storage yolu uretimi
          // Drive belgelerinde "Dosya URL alinamadi" hatasi veriyordu.
          beyanUrl: durumlar[`${key}_beyan_url`] || '',
          tahakkukUrl: durumlar[`${key}_tahakkuk_url`] || '',
          hasBeyanUrl: !!durumlar[`${key}_beyan_url`],
          hasTahakkukUrl: !!durumlar[`${key}_tahakkuk_url`]
        })
      })
    })
    return items
  }, [allClients])

  const filteredItems = useMemo(() => {
    return pendingItems.filter(item => {
      if (filters.search && !item.clientName?.toLowerCase().includes(filters.search.toLowerCase())) return false
      if (filters.beyanType !== 'all' && item.beyanType !== filters.beyanType) return false
      if (filters.year && item.year !== parseInt(filters.year)) return false
      if (filters.month !== 'all' && item.month !== parseInt(filters.month)) return false
      if (filters.status !== 'all' && item.status !== filters.status) return false
      if (filters.sentFilter === 'sent' && !item.gonderildi) return false
      if (filters.sentFilter === 'unsent' && item.gonderildi) return false
      return true
    })
  }, [pendingItems, filters])

  const missingCount = useMemo(() => filteredItems.filter(i => !i.hasBeyanUrl && !i.hasTahakkukUrl).length, [filteredItems])

  const loadLogs = useCallback(async () => {
    setLogsLoading(true)
    try {
      const { data, error } = await supabase
        .from('whatsapp_logs')
        .select('*')
        .order('sent_at', { ascending: false })
        .limit(500)
      if (error) throw error
      setLogs(data || [])
    } catch (err) {
      console.error('Log yukleme hatasi:', err)
    }
    setLogsLoading(false)
  }, [])

  const musteriAdi = useCallback((id) => {
    if (!id) return '-'
    const c = allClients.find(x => String(x.id) === String(id))
    return c?.name || `#${id}`
  }, [allClients])

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLocaleLowerCase('tr')
    return logs.filter(l => {
      const kanal = String(l.channel || '')
      const mailMi = kanal === 'email'
      if (logChannel === 'email' && !mailMi) return false
      if (logChannel === 'whatsapp' && mailMi) return false
      if (!q) return true
      const ad = musteriAdi(l.client_id).toLocaleLowerCase('tr')
      const hedef = String(l.email || l.phone || '').toLocaleLowerCase('tr')
      const hata = String(l.error_message || '').toLocaleLowerCase('tr')
      return ad.includes(q) || hedef.includes(q) || hata.includes(q)
    })
  }, [logs, logChannel, logSearch, musteriAdi])

  useEffect(() => {
    loadLogs()
  }, [loadLogs])

  const toggleSelect = (item) => {
    const id = getItemId(item)
    const next = new Set(selectedItems)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelectedItems(next)
  }

  const toggleSelectAll = () => {
    if (selectedItems.size === filteredItems.length) {
      setSelectedItems(new Set())
    } else {
      setSelectedItems(new Set(filteredItems.map(getItemId)))
    }
  }

  const getItemId = (item) => `${item.clientId}_${item.durumKey}`

  const getSelectedObjects = () => {
    return filteredItems.filter(item => selectedItems.has(getItemId(item)))
  }

  const isAlreadySent = (item, documentType, channel) => {
    const key = `${item.durumKey}_gonderildi`
    const docKey = `${item.durumKey}_${documentType}_gonderildi`
    const docChannel = item.beyanDurumlari?.[`${item.durumKey}_${documentType}_gonderim_kanali`]
    if (item.beyanDurumlari?.[docKey]) return true
    // eski format tek gonderim bayragi varsa ve kanal eslesiyorsa da engelle
    if (item.beyanDurumlari?.[key]) {
      const storedChannel = item.beyanDurumlari?.[`${item.durumKey}_gonderim_kanali`]
      if (!storedChannel || storedChannel === channel) return true
    }
    return false
  }

  const markAsSent = async (item, channel, documentType) => {
    const client = allClients.find(c => c.id === item.clientId)
    if (!client) return
    const currentMap = client.beyanDurumlari || {}
    const updatedMap = {
      ...currentMap,
      [`${item.durumKey}_gonderildi`]: true,
      [`${item.durumKey}_${documentType}_gonderildi`]: true,
      [`${item.durumKey}_${documentType}_gonderim_kanali`]: channel,
      [`${item.durumKey}_${documentType}_gonderim_tarihi`]: new Date().toISOString(),
      [`${item.durumKey}_gonderim_kanali`]: channel,
      [`${item.durumKey}_gonderim_tarihi`]: new Date().toISOString()
    }
    await supabase.from('clients').update({ beyan_durumlari: updatedMap }).eq('id', item.clientId)
  }

  const sendWhatsApp = async (item, documentType) => {
    if (isAlreadySent(item, documentType, 'whatsapp')) {
      throw new Error('Bu belge daha once WhatsApp ile gonderilmis')
    }
    const client = allClients.find(c => c.id === item.clientId)
    if (!client) throw new Error('Musteri bulunamadi')
    // 2.8.434: ana numara + iletisim kartindaki TUM WhatsApp numaralari
    const numaralar = odemeGonderimAdresleri(client, 'whatsapp')
    if (!numaralar.length) throw new Error('Telefon numarasi yok')

    const hasUrl = documentType === 'tahakkuk' ? item.hasTahakkukUrl : item.hasBeyanUrl
    if (!hasUrl) throw new Error(`${documentType === 'tahakkuk' ? 'Tahakkuk' : 'Beyanname'} dosyasi yuklenmemis`)

    const docUrl = documentType === 'tahakkuk' ? item.tahakkukUrl : item.beyanUrl
    if (!docUrl) throw new Error('Dosya URL alinamadi')

    const label = `${item.year} ${MONTHS[item.month]} - ${item.beyanLabel} ${documentType === 'tahakkuk' ? 'Tahakkuk' : 'Beyanname'}`
    const caption = `Sayin ${client.name},\n${item.year} ${MONTHS[item.month]} donemine ait ${item.beyanLabel} ${documentType === 'tahakkuk' ? 'tahakkuk' : 'beyanname'} dosyaniz hazirdir.\n\nSaygilarimizla,\nMUBiS ERP`
    const documentName = `${item.beyanType}_${item.year}_${String(item.month).padStart(2, '0')}_${documentType}.pdf`

    let basarili = 0
    const hatalar = []
    for (const phone of numaralar) {
      try {
        const waSonuc = await sendDocumentViaWhatsAppChannel({
          phone,
          documentUrl: docUrl,
          documentName,
          caption,
          clientId: client.id,
          beyanType: item.beyanType,
          year: item.year,
          month: item.month,
          documentType,
          settings
        })
        if (waSonuc?.ok === false) {
          hatalar.push(`${phone}: ${waSonuc?.not || waSonuc?.reason || 'gonderilemedi'}`)
          continue
        }
        basarili++
      } catch (e) {
        hatalar.push(`${phone}: ${e?.message || 'gonderilemedi'}`)
      }
    }
    if (!basarili) throw new Error(hatalar[0] || 'WhatsApp gonderilemedi')

    await markAsSent(item, 'whatsapp', documentType)
    await createNotification({
      clientId: client.id,
      title: `${item.beyanLabel} ${documentType === 'tahakkuk' ? 'Tahakkuk' : 'Beyanname'} WhatsApp ile gonderildi`,
      message: `${item.year} ${MONTHS[item.month]} donemine ait ${item.beyanLabel} ${documentType === 'tahakkuk' ? 'tahakkuk' : 'beyanname'} dosyasi WhatsApp ile gonderildi.`,
      type: 'success'
    })
  }

  const sendMail = async (item, documentType) => {
    if (isAlreadySent(item, documentType, 'email')) {
      throw new Error('Bu belge daha once Mail ile gonderilmis')
    }
    const client = allClients.find(c => c.id === item.clientId)
    if (!client) throw new Error('Musteri bulunamadi')
    if (!client.email) throw new Error('Mail adresi yok')

    const hasUrl = documentType === 'tahakkuk' ? item.hasTahakkukUrl : item.hasBeyanUrl
    if (!hasUrl) throw new Error(`${documentType === 'tahakkuk' ? 'Tahakkuk' : 'Beyanname'} dosyasi yuklenmemis`)

    const docUrl = documentType === 'tahakkuk' ? item.tahakkukUrl : item.beyanUrl
    if (!docUrl) throw new Error('Dosya URL alinamadi')

    await sendEmail({
      toEmail: client.email,
      toName: client.name,
      subject: `${item.year} ${MONTHS[item.month]} - ${item.beyanLabel} ${documentType === 'tahakkuk' ? 'Tahakkuk' : 'Beyanname'}`,
      message: `Sayin ${client.name},\n\n${item.year} ${MONTHS[item.month]} donemine ait ${item.beyanLabel} ${documentType === 'tahakkuk' ? 'tahakkuk' : 'beyanname'} dosyaniz ektedir.\n\nSaygilarimizla,\nMUBiS ERP`,
      documentUrl: docUrl || '',
      clientId: client.id,
      beyanType: item.beyanType,
      year: item.year,
      month: item.month,
      documentType,
      // 2.8.434: müşteri kartındaki TÜM e-posta adreslerine gönderilir
      tumAdresler: true,
      settings
    })

    await markAsSent(item, 'email', documentType)
    await createNotification({
      clientId: client.id,
      title: `${item.beyanLabel} ${documentType === 'tahakkuk' ? 'Tahakkuk' : 'Beyanname'} gonderildi`,
      message: `${item.year} ${MONTHS[item.month]} donemine ait ${item.beyanLabel} ${documentType === 'tahakkuk' ? 'tahakkuk' : 'beyanname'} dosyaniz Mail ile gonderilmistir.`,
      type: 'success'
    })
  }

  const getSendingKey = (item, documentType, channel) => `${item.clientId}_${item.durumKey}_${documentType}_${channel}`

  const handleBulkSend = async (channel, documentType) => {
    const selected = getSelectedObjects()
    if (selected.length === 0) {
      alert('Lutfen en az bir kayit secin')
      return
    }
    setSending(true)
    let success = 0
    let failed = 0
    const errors = []

    for (const item of selected) {
      try {
        if (channel === 'whatsapp') await sendWhatsApp(item, documentType)
        else await sendMail(item, documentType)
        success++
      } catch (err) {
        failed++
        errors.push(`${item.clientName} - ${item.beyanLabel}: ${err.message}`)
      }
    }

    await refresh()
    await loadLogs()
    setSelectedItems(new Set())
    setSending(false)
    if (channel === 'whatsapp') {
      alert(`${success} adet WhatsApp mesaji gonderildi, ${failed} adet basarisiz.\n${errors.slice(0, 5).join('\n')}`)
    } else {
      alert(`${success} adet Mail gonderildi, ${failed} adet basarisiz.\n${errors.slice(0, 5).join('\n')}`)
    }
  }

  const handleBulkSendAll = async (channel) => {
    const selected = getSelectedObjects()
    if (selected.length === 0) {
      alert('Lutfen en az bir kayit secin')
      return
    }
    setSending(true)
    let success = 0
    let skipped = 0
    let opened = 0
    let failed = 0
    const errors = []

    for (const item of selected) {
      const docs = []
      if (item.hasBeyanUrl) docs.push('beyanname')
      if (item.hasTahakkukUrl) docs.push('tahakkuk')
      if (docs.length === 0) {
        skipped++
        continue
      }
      for (const docType of docs) {
        try {
          if (channel === 'whatsapp') await sendWhatsApp(item, docType)
          else await sendMail(item, docType)
          if (channel === 'whatsapp') opened++
          else success++
        } catch (err) {
          failed++
          errors.push(`${item.clientName} - ${item.beyanLabel} ${docType}: ${err.message}`)
        }
      }
    }

    await refresh()
    await loadLogs()
    setSelectedItems(new Set())
    setSending(false)
    if (channel === 'whatsapp') {
      alert(`${opened} adet WhatsApp mesaji gonderildi, ${failed} adet basarisiz, ${skipped} adet dosyasi eksik.\n${errors.slice(0, 5).join('\n')}`)
    } else {
      alert(`${success} adet Mail gonderildi, ${failed} adet basarisiz, ${skipped} adet dosyasi eksik.\n${errors.slice(0, 5).join('\n')}`)
    }
  }

  const handleSingleSend = async (item, channel, documentType) => {
    const key = getSendingKey(item, documentType, channel)
    setSendingMap(prev => ({ ...prev, [key]: true }))
    try {
      if (channel === 'whatsapp') await sendWhatsApp(item, documentType)
      else await sendMail(item, documentType)
      await refresh()
      await loadLogs()
      alert(channel === 'whatsapp' ? 'WhatsApp mesaji gonderildi.' : 'Gonderim tamamlandi')
    } catch (err) {
      alert('Gonderim hatasi: ' + err.message)
    }
    setSendingMap(prev => ({ ...prev, [key]: false }))
  }

  const clearSentFlag = async (item, documentType) => {
    const client = allClients.find(c => c.id === item.clientId)
    if (!client) return
    const currentMap = { ...client.beyanDurumlari }
    delete currentMap[`${item.durumKey}_${documentType}_gonderildi`]
    delete currentMap[`${item.durumKey}_${documentType}_gonderim_kanali`]
    delete currentMap[`${item.durumKey}_${documentType}_gonderim_tarihi`]
    // tum gonderimler silinirse genel bayrak da kaldir
    const hasAny = ['beyanname', 'tahakkuk'].some(dt => currentMap[`${item.durumKey}_${dt}_gonderildi`])
    if (!hasAny) {
      delete currentMap[`${item.durumKey}_gonderildi`]
      delete currentMap[`${item.durumKey}_gonderim_kanali`]
      delete currentMap[`${item.durumKey}_gonderim_tarihi`]
    }
    await supabase.from('clients').update({ beyan_durumlari: currentMap }).eq('id', item.clientId)
    await refresh()
  }

  const updateFilter = (key, value) => {
    setFilters(prev => ({ ...prev, [key]: value }))
    setSelectedItems(new Set())
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between mb-6">
        <div>
          <h1 className="text-3xl font-bold text-white flex items-center space-x-3">
            <Send className="w-8 h-8 text-yellow-400" />
            <span>Gonderim Merkezi</span>
          </h1>
          <p className="text-gray-400 mt-1">
            Onaylanmis ve tahakkuk kesilmis beyannameleri toplu veya tek tek WhatsApp / Mail ile gonderin
          </p>
        </div>
        <div className="flex flex-wrap gap-2 mt-4 md:mt-0">
          <button
            onClick={() => handleBulkSend('whatsapp', 'beyanname')}
            disabled={sending || selectedItems.size === 0}
            className="bg-green-500/20 text-green-400 hover:bg-green-500/30 disabled:opacity-50 px-3 py-2 rounded-lg text-xs font-semibold flex items-center space-x-1 transition-all"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>WA Beyanname ({selectedItems.size})</span>
          </button>
          <button
            onClick={() => handleBulkSend('whatsapp', 'tahakkuk')}
            disabled={sending || selectedItems.size === 0}
            className="bg-green-500/20 text-green-400 hover:bg-green-500/30 disabled:opacity-50 px-3 py-2 rounded-lg text-xs font-semibold flex items-center space-x-1 transition-all"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>WA Tahakkuk ({selectedItems.size})</span>
          </button>
          <button
            onClick={() => handleBulkSend('email', 'beyanname')}
            disabled={sending || selectedItems.size === 0}
            className="bg-blue-500/20 text-blue-400 hover:bg-blue-500/30 disabled:opacity-50 px-3 py-2 rounded-lg text-xs font-semibold flex items-center space-x-1 transition-all"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Mail Beyanname ({selectedItems.size})</span>
          </button>
          <button
            onClick={() => handleBulkSend('email', 'tahakkuk')}
            disabled={sending || selectedItems.size === 0}
            className="bg-blue-500/20 text-blue-400 hover:bg-blue-500/30 disabled:opacity-50 px-3 py-2 rounded-lg text-xs font-semibold flex items-center space-x-1 transition-all"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Mail Tahakkuk ({selectedItems.size})</span>
          </button>
          <button
            onClick={() => handleBulkSendAll('whatsapp')}
            disabled={sending || selectedItems.size === 0}
            className="bg-green-600/20 text-green-400 hover:bg-green-600/30 disabled:opacity-50 px-3 py-2 rounded-lg text-xs font-semibold flex items-center space-x-1 transition-all"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>WA Hepsi ({selectedItems.size})</span>
          </button>
          <button
            onClick={() => handleBulkSendAll('email')}
            disabled={sending || selectedItems.size === 0}
            className="bg-blue-600/20 text-blue-400 hover:bg-blue-600/30 disabled:opacity-50 px-3 py-2 rounded-lg text-xs font-semibold flex items-center space-x-1 transition-all"
          >
            <Mail className="w-3.5 h-3.5" />
            <span>Mail Hepsi ({selectedItems.size})</span>
          </button>
        </div>
      </div>

      {/* Filtreler */}
      <div className="bg-blue-800/20 rounded-xl p-4 border border-blue-700/30 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
            <input
              type="text"
              placeholder="Musteri ara..."
              value={filters.search}
              onChange={(e) => updateFilter('search', e.target.value)}
              className="w-full bg-blue-900/30 border border-blue-700/50 rounded-lg py-2 pl-10 pr-4 text-white text-sm focus:outline-none focus:border-yellow-400"
            />
          </div>
          <select
            value={filters.beyanType}
            onChange={(e) => updateFilter('beyanType', e.target.value)}
            className="bg-blue-900/30 border border-blue-700/50 rounded-lg py-2 px-3 text-white text-sm focus:outline-none focus:border-yellow-400"
          >
            <option value="all">Tum Beyan Turleri</option>
            {BEYAN_TIPLERI.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
          </select>
          <select
            value={filters.year}
            onChange={(e) => updateFilter('year', e.target.value)}
            className="bg-blue-900/30 border border-blue-700/50 rounded-lg py-2 px-3 text-white text-sm focus:outline-none focus:border-yellow-400"
          >
            {[2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <select
            value={filters.month}
            onChange={(e) => updateFilter('month', e.target.value)}
            className="bg-blue-900/30 border border-blue-700/50 rounded-lg py-2 px-3 text-white text-sm focus:outline-none focus:border-yellow-400"
          >
            <option value="all">Tum Aylar</option>
            {MONTHS.map((m, i) => <option key={i} value={i}>{m}</option>)}
          </select>
          <select
            value={filters.status}
            onChange={(e) => updateFilter('status', e.target.value)}
            className="bg-blue-900/30 border border-blue-700/50 rounded-lg py-2 px-3 text-white text-sm focus:outline-none focus:border-yellow-400"
          >
            <option value="all">Tum Durumlar</option>
            <option value="onaylandi">Onaylandi</option>
            <option value="tahakkuk_gonderildi">Tahakkuk Kesildi</option>
          </select>
          <select
            value={filters.sentFilter}
            onChange={(e) => updateFilter('sentFilter', e.target.value)}
            className="bg-blue-900/30 border border-blue-700/50 rounded-lg py-2 px-3 text-white text-sm focus:outline-none focus:border-yellow-400"
          >
            <option value="all">Tum Gonderimler</option>
            <option value="unsent">Gonderilmemisleri Goster (Gonderilmisleri Gizle)</option>
            <option value="sent">Sadece Gonderilmisler</option>
          </select>
        </div>
      </div>

      {missingCount > 0 && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-3 mb-4 text-red-400 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" />
          <span>{missingCount} adet kayitta gonderilecek beyanname/tahakkuk dosyasi eksik.</span>
        </div>
      )}

      {/* Liste */}
      <div className="bg-blue-800/20 rounded-xl border border-blue-700/30 overflow-hidden mb-8">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-blue-900/30">
              <tr className="text-left text-gray-400 text-xs">
                <th className="px-4 py-3">
                  <button onClick={toggleSelectAll} className="flex items-center space-x-1 hover:text-white">
                    {selectedItems.size === filteredItems.length && filteredItems.length > 0 ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
                  </button>
                </th>
                <th className="px-4 py-3">Musteri</th>
                <th className="px-4 py-3">Beyan Turu</th>
                <th className="px-4 py-3">Donem</th>
                <th className="px-4 py-3">Durum</th>
                <th className="px-4 py-3">Dosyalar</th>
                <th className="px-4 py-3">Iletisim</th>
                <th className="px-4 py-3">Gonderim</th>
                <th className="px-4 py-3">Islem</th>
              </tr>
            </thead>
            <tbody>
              {clientsLoading ? (
                <tr><td colSpan="9" className="text-center py-8 text-gray-400">Yukleniyor...</td></tr>
              ) : filteredItems.length === 0 ? (
                <tr><td colSpan="9" className="text-center py-8 text-gray-400">Filtrelere uygun kayit bulunamadi</td></tr>
              ) : (
                filteredItems.map((item) => {
                  const itemId = getItemId(item)
                  const selected = selectedItems.has(itemId)
                  return (
                    <tr key={itemId} className={`border-t border-blue-700/30 hover:bg-blue-800/20 transition-colors ${selected ? 'bg-blue-700/20' : ''}`}>
                      <td className="px-4 py-3">
                        <button onClick={() => toggleSelect(item)} className="text-gray-400 hover:text-white">
                          {selected ? <CheckSquare className="w-4 h-4 text-yellow-400" /> : <Square className="w-4 h-4" />}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-white text-sm font-medium">{item.clientName}</td>
                      <td className="px-4 py-3 text-gray-300 text-sm">{item.beyanLabel}</td>
                      <td className="px-4 py-3 text-gray-300 text-sm">{item.year} {MONTHS[item.month]}</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-1 rounded-lg text-xs font-medium ${item.status === 'onaylandi' ? 'bg-green-500/20 text-green-400' : 'bg-purple-500/20 text-purple-400'}`}>
                          {DURUM_LABELS[item.status]}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex space-x-2 text-xs">
                          {item.hasBeyanUrl ? (
                            <span className="text-blue-400 flex items-center gap-1"><FileText className="w-3 h-3" /> Beyanname</span>
                          ) : (
                            <span className="text-red-400 flex items-center gap-1"><XCircle className="w-3 h-3" /> Beyanname</span>
                          )}
                          {item.status === 'tahakkuk_gonderildi' && (
                            item.hasTahakkukUrl ? (
                              <span className="text-purple-400 flex items-center gap-1"><FileText className="w-3 h-3" /> Tahakkuk</span>
                            ) : (
                              <span className="text-red-400 flex items-center gap-1"><XCircle className="w-3 h-3" /> Tahakkuk</span>
                            )
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col text-xs text-gray-400">
                          {item.phone ? <span className="flex items-center gap-1"><Phone className="w-3 h-3" /> {item.phone}</span> : <span className="text-red-400">Tel yok</span>}
                          {item.email ? <span className="flex items-center gap-1"><AtSign className="w-3 h-3" /> {item.email}</span> : <span className="text-red-400">Mail yok</span>}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-1 text-xs">
                          {item.beyanGonderildi ? (
                            <span className={`flex items-center gap-1 ${item.beyanKanal === 'whatsapp' ? 'text-green-400' : 'text-blue-400'}`}>
                              <CheckCircle className="w-3 h-3" />
                              Beyanname: {item.beyanKanal === 'whatsapp' ? 'WhatsApp' : 'Mail'}
                            </span>
                          ) : (
                            <span className="text-gray-500 flex items-center gap-1"><Clock className="w-3 h-3" /> Beyanname: Bekliyor</span>
                          )}
                          {item.tahakkukGonderildi ? (
                            <span className={`flex items-center gap-1 ${item.tahakkukKanal === 'whatsapp' ? 'text-green-400' : 'text-blue-400'}`}>
                              <CheckCircle className="w-3 h-3" />
                              Tahakkuk: {item.tahakkukKanal === 'whatsapp' ? 'WhatsApp' : 'Mail'}
                            </span>
                          ) : (
                            <span className="text-gray-500 flex items-center gap-1"><Clock className="w-3 h-3" /> Tahakkuk: Bekliyor</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-2">
                          {item.hasBeyanUrl && (
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] text-gray-500 w-16">Beyanname:</span>
                              <button
                                onClick={() => handleSingleSend(item, 'whatsapp', 'beyanname')}
                                disabled={sendingMap[getSendingKey(item, 'beyanname', 'whatsapp')] || !item.phone || item.beyanGonderildi}
                                className="p-1 rounded-lg text-green-400 hover:bg-green-500/20 disabled:opacity-40"
                                title="WhatsApp'tan beyanname gonder"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleSingleSend(item, 'email', 'beyanname')}
                                disabled={sendingMap[getSendingKey(item, 'beyanname', 'email')] || !item.email || item.beyanGonderildi}
                                className="p-1 rounded-lg text-blue-400 hover:bg-blue-500/20 disabled:opacity-40"
                                title="Mailden beyanname gonder"
                              >
                                <Mail className="w-3.5 h-3.5" />
                              </button>
                              {item.beyanGonderildi && (
                                <button
                                  onClick={() => clearSentFlag(item, 'beyanname')}
                                  className="p-1 rounded-lg text-red-400 hover:bg-red-500/20"
                                  title="Beyanname gonderilmemis olarak isaretle"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                          {item.hasTahakkukUrl && (
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] text-gray-500 w-16">Tahakkuk:</span>
                              <button
                                onClick={() => handleSingleSend(item, 'whatsapp', 'tahakkuk')}
                                disabled={sendingMap[getSendingKey(item, 'tahakkuk', 'whatsapp')] || !item.phone || item.tahakkukGonderildi}
                                className="p-1 rounded-lg text-green-400 hover:bg-green-500/20 disabled:opacity-40"
                                title="WhatsApp'tan tahakkuk gonder"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleSingleSend(item, 'email', 'tahakkuk')}
                                disabled={sendingMap[getSendingKey(item, 'tahakkuk', 'email')] || !item.email || item.tahakkukGonderildi}
                                className="p-1 rounded-lg text-blue-400 hover:bg-blue-500/20 disabled:opacity-40"
                                title="Mailden tahakkuk gonder"
                              >
                                <Mail className="w-3.5 h-3.5" />
                              </button>
                              {item.tahakkukGonderildi && (
                                <button
                                  onClick={() => clearSentFlag(item, 'tahakkuk')}
                                  className="p-1 rounded-lg text-red-400 hover:bg-red-500/20"
                                  title="Tahakkuk gonderilmemis olarak isaretle"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                          {!item.hasBeyanUrl && !item.hasTahakkukUrl && (
                            <span className="text-[10px] text-red-400">Dosya yuklenmemis</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Gonderim Loglari */}
      <div className="bg-blue-800/20 rounded-xl border border-blue-700/30 overflow-hidden">
        <div className="px-6 py-4 border-b border-blue-700/30 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <Filter className="w-5 h-5 text-yellow-400" />
            Son Gonderimler
            <span className="text-xs font-normal text-gray-400">(Mail / WhatsApp — kim, ne zaman, hangi belge, basarili mi)</span>
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <select value={logChannel} onChange={e => setLogChannel(e.target.value)}
              className="bg-blue-900/40 border border-blue-700/50 rounded-lg py-1.5 px-2 text-white text-xs focus:outline-none">
              <option value="all">Tum Kanallar</option>
              <option value="email">Sadece Mail</option>
              <option value="whatsapp">Sadece WhatsApp</option>
            </select>
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-500" />
              <input type="text" value={logSearch} onChange={e => setLogSearch(e.target.value)}
                placeholder="Musteri / adres / hata ara..."
                className="bg-blue-900/40 border border-blue-700/50 rounded-lg py-1.5 pl-7 pr-2 text-white text-xs w-56 focus:outline-none" />
            </div>
            <button onClick={loadLogs} className="text-gray-400 hover:text-white" title="Yenile"><RefreshCw className="w-4 h-4" /></button>
          </div>
        </div>
        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full">
            <thead className="bg-blue-900/30 sticky top-0">
              <tr className="text-left text-gray-400 text-xs">
                <th className="px-4 py-3">Tarih</th>
                <th className="px-4 py-3">Musteri</th>
                <th className="px-4 py-3">Beyan</th>
                <th className="px-4 py-3">Donem</th>
                <th className="px-4 py-3">Kanal</th>
                <th className="px-4 py-3">Hedef</th>
                <th className="px-4 py-3">Durum</th>
                <th className="px-4 py-3">Hata / Kayit No</th>
              </tr>
            </thead>
            <tbody>
              {logsLoading ? (
                <tr><td colSpan="8" className="text-center py-4 text-gray-400">Yukleniyor...</td></tr>
              ) : filteredLogs.length === 0 ? (
                <tr><td colSpan="8" className="text-center py-4 text-gray-400">{logs.length === 0 ? 'Log kaydi bulunamadi' : 'Bu filtreye uygun log bulunamadi'}</td></tr>
              ) : (
                filteredLogs.map(log => {
                  const kanal = String(log.channel || '')
                  const waMi = kanal.startsWith('whatsapp')
                  return (
                    <tr key={log.id} className="border-t border-blue-700/30 hover:bg-blue-800/20">
                      <td className="px-4 py-3 text-gray-300 text-xs whitespace-nowrap">{formatDateTimeTR(log.sent_at)}</td>
                      <td className="px-4 py-3 text-gray-300 text-xs">{musteriAdi(log.client_id)}</td>
                      <td className="px-4 py-3 text-gray-300 text-xs">{BEYAN_TIPLERI.find(b => b.id === log.beyan_type)?.label || log.beyan_type} ({log.document_type})</td>
                      <td className="px-4 py-3 text-gray-300 text-xs">{log.year && log.month !== null && log.month !== undefined ? `${log.year} ${MONTHS[log.month] || log.month}` : (log.year || '-')}</td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        {waMi ? (
                          <span className="text-green-400 flex items-center gap-1"><MessageCircle className="w-3 h-3" /> WhatsApp{kanal === 'whatsapp_web' ? ' Web' : ''}</span>
                        ) : kanal === 'email' ? (
                          <span className="text-blue-400 flex items-center gap-1"><Mail className="w-3 h-3" /> Mail</span>
                        ) : (
                          <span className="text-gray-400">{kanal || '-'}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-gray-300 text-xs">{log.phone || log.email || '-'}</td>
                      <td className="px-4 py-3 text-xs">
                        {log.status === 'sent' ? (
                          <span className="text-green-400 flex items-center gap-1"><CheckCircle className="w-3 h-3" /> Basarili</span>
                        ) : log.status === 'pending' ? (
                          <span className="text-yellow-400 flex items-center gap-1" title={log.error_message}><Clock className="w-3 h-3" /> Bekliyor</span>
                        ) : (
                          <span className="text-red-400 flex items-center gap-1" title={log.error_message}><XCircle className="w-3 h-3" /> Basarisiz</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-gray-400 max-w-[240px] break-words" title={log.error_message || log.message_id || ''}>
                        {log.error_message ? <span className="text-red-400">{log.error_message}</span> : (log.message_id ? <span className="text-gray-500">{String(log.message_id).slice(0, 40)}</span> : '-')}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
        <p className="text-gray-500 text-xs px-4 py-2 border-t border-blue-700/30">
          Son 500 gonderim. Mail kaydinda SMTP sunucusunun verdigi Message-ID (Kayit No) tutulur; "Basarili" = mail sunucuya teslim edildi, "Basarisiz" = gonderilemedi/hata satirinda nedeni yazili. Ekleme bu ekranda gorunmezse buyuk bir olasilikla ek indirilememis ve mail hic gonderilmemistir.
        </p>
      </div>
    </div>
  )
}
