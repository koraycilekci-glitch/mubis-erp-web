import { useState, useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useClients } from '../hooks/useClients'
import OtomatikMesajSekmesi from '../components/OtomatikMesajSekmesi'
import {
  Megaphone, Send, MessageCircle, Mail, CheckSquare, Square,
  Search, RefreshCw, CheckCircle, XCircle, Clock, Trash2,
  ChevronDown, ChevronUp, Bell, FileText, AlertTriangle, X, Zap
} from 'lucide-react'
import {
  createAnnouncement, getAnnouncements, deleteAnnouncement,
  getRecipientsByAnnouncement, sendAnnouncementToRecipients,
  getAnnouncementTemplates, loadAnnouncementTemplates, addRecipients,
  addCustomTemplate, deleteCustomTemplate, updateAnnouncementTemplate
} from '../services/announcementService'
import { getSettings } from '../services/settingsService'
import { clientDisplayName, sortClients } from '../utils/clientDisplay'

export default function DuyuruMerkezi() {
  const { clients, loading: clientsLoading } = useClients()
  // Bildirimden gelindiginde (?sekme=otomatik) dogrudan Otomatik Mesaj sekmesi acilir
  const [aramaParams] = useSearchParams()
  const ilkSekme = ['yeni', 'gecmis', 'sablonlar', 'otomatik'].includes(aramaParams.get('sekme')) ? aramaParams.get('sekme') : 'yeni'
  const [activeTab, setActiveTab] = useState(ilkSekme)
  const [settings, setSettings] = useState(null)

  // Yeni duyuru formu
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [selectedChannels, setSelectedChannels] = useState(['whatsapp'])
  const [selectedClients, setSelectedClients] = useState(new Set())
  const [selectAll, setSelectAll] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [sending, setSending] = useState(false)
  const [sendResult, setSendResult] = useState(null)
  // 2.8.484: Canli gonderim takip ekrani (alici bazli durum + iptal).
  // gonderim: { announcementId, baslik, channels, liste:[{id, clientId, ad, kanal, hedef, durum, hata}],
  //             toplam, sent, failed, islenen, kalan, aktif, iptalEdiliyor, iptal, bitti, hata }
  const [gonderim, setGonderim] = useState(null)
  const gonderimRef = useRef(null)
  const iptalRef = useRef(false)

  // Gecmis
  const [announcements, setAnnouncements] = useState([])
  const [announcementsLoading, setAnnouncementsLoading] = useState(false)
  const [expandedId, setExpandedId] = useState(null)
  const [recipients, setRecipients] = useState({})

  // Sablonlar
  const [templates, setTemplates] = useState(getAnnouncementTemplates())
  const [showNewTemplate, setShowNewTemplate] = useState(false)
  const [newTemplateTitle, setNewTemplateTitle] = useState('')
  const [newTemplateMessage, setNewTemplateMessage] = useState('')
  const [editingTemplate, setEditingTemplate] = useState(null)
  const [copyStatus, setCopyStatus] = useState('')

  const copyClientPlaceholder = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Pano kullanılamıyor')
      await navigator.clipboard.writeText('{musteri_adi}')
      setCopyStatus('Kopyalandı')
    } catch {
      setCopyStatus('Kopyalanamadı; metni elle seçip kopyalayın.')
    }
  }

  const handleSaveTemplateEdit = async () => {
    if (!editingTemplate.title.trim() || !editingTemplate.message.trim()) {
      alert('Lütfen başlık ve mesaj girin')
      return
    }
    try {
      await updateAnnouncementTemplate(editingTemplate.id, editingTemplate)
      setEditingTemplate(null)
      await loadTemplates()
    } catch (error) {
      alert('Şablon kaydedilemedi: ' + error.message)
    }
  }

  useEffect(() => {
    loadSettings()
    loadAnnouncements()
    loadTemplates()
  }, [])

  useEffect(() => {
    if (activeTab === 'sablonlar') loadTemplates()
  }, [activeTab])

  const loadTemplates = async () => {
    setTemplates(getAnnouncementTemplates())
    try {
      setTemplates(await loadAnnouncementTemplates())
    } catch (e) {
      console.warn('Ortak sablonlar yuklenemedi:', e)
    }
  }

  const handleAddTemplate = async () => {
    if (!newTemplateTitle.trim() || !newTemplateMessage.trim()) {
      alert('Lutfen baslik ve mesaj girin')
      return
    }
    try {
      await addCustomTemplate({ title: newTemplateTitle, message: newTemplateMessage })
      setNewTemplateTitle('')
      setNewTemplateMessage('')
      setShowNewTemplate(false)
      await loadTemplates()
    } catch (error) {
      alert('Şablon kaydedilemedi: ' + error.message)
    }
  }

  const handleDeleteTemplate = async (templateId) => {
    if (!templateId.startsWith('custom_')) {
      alert('Varsayilan sablonlar silinemez')
      return
    }
    if (confirm('Bu sablonu silmek istiyor musunuz?')) {
      try {
        await deleteCustomTemplate(templateId)
        await loadTemplates()
      } catch (error) {
        alert('Şablon silinemedi: ' + error.message)
      }
    }
  }

  const loadSettings = async () => {
    try {
      const s = await getSettings()
      setSettings(s)
    } catch (e) {
      console.error('Ayarlar yuklenemedi:', e)
    }
  }

  const loadAnnouncements = async () => {
    setAnnouncementsLoading(true)
    try {
      const data = await getAnnouncements()
      setAnnouncements(data)
    } catch (e) {
      console.error('Duyurular yuklenemedi:', e)
    } finally {
      setAnnouncementsLoading(false)
    }
  }

  const filteredClients = sortClients(clients.filter(c => {
    if (!searchTerm) return true
    const s = searchTerm.toLocaleLowerCase('tr-TR')
    return clientDisplayName(c).toLocaleLowerCase('tr-TR').includes(s) ||
           (c.company || '').toLocaleLowerCase('tr-TR').includes(s) ||
           (c.phone || '').includes(s)
  }))

  const handleSelectAll = () => {
    if (selectAll) {
      setSelectedClients(new Set())
    } else {
      setSelectedClients(new Set(filteredClients.map(c => c.id)))
    }
    setSelectAll(!selectAll)
  }

  const toggleClient = (id) => {
    const next = new Set(selectedClients)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelectedClients(next)
    setSelectAll(next.size === filteredClients.length && filteredClients.length > 0)
  }

  const handleTemplateSelect = (template) => {
    setTitle(template.title)
    setMessage(template.message)
  }

  // ---- Gonderim takip ekrani yardimcilari (2.8.484) ----
  const gonderimGuncelle = (degistirici) => {
    setGonderim(prev => {
      if (!prev) return prev
      const yeni = typeof degistirici === 'function' ? degistirici(prev) : { ...prev, ...degistirici }
      gonderimRef.current = yeni
      return yeni
    })
  }

  const hedefBilgisi = (c, kanal) => {
    if (!c) return '-'
    if (kanal === 'whatsapp') {
      const numaralar = [
        c.phone,
        ...(Array.isArray(c.phoneNumbers) ? c.phoneNumbers.filter(pn => pn && pn.isWhatsapp !== false).map(pn => pn.phone) : [])
      ].filter(Boolean)
      const tekil = [...new Set(numaralar.map(n => String(n).replace(/\s+/g, ' ').trim()).filter(Boolean))]
      return tekil.length ? tekil.join(', ') : 'Telefon yok'
    }
    const postalar = [
      c.email,
      ...(Array.isArray(c.emails) ? c.emails.map(item => item.email) : [])
    ].map(e => String(e || '').trim()).filter(Boolean)
    const tekil = [...new Set(postalar)]
    return tekil.length ? tekil.join(', ') : 'E-posta yok'
  }

  const gonderimIlerleme = (olay) => {
    if (!olay) return
    if (olay.tip === 'alici-basladi') {
      gonderimGuncelle(prev => ({
        ...prev,
        aktif: true,
        hata: '',
        liste: prev.liste.map(s => s.id === olay.id ? { ...s, durum: 'gonderiliyor' } : s)
      }))
    } else if (olay.tip === 'alici-bitti') {
      gonderimGuncelle(prev => {
        const liste = prev.liste.map(s => s.id === olay.id ? { ...s, durum: olay.durum, hata: olay.hata || '' } : s)
        const sent = liste.filter(s => s.durum === 'gonderildi').length
        const failed = liste.filter(s => s.durum === 'basarisiz').length
        return { ...prev, liste, sent, failed, islenen: sent + failed }
      })
    } else if (olay.tip === 'bitti') {
      gonderimGuncelle(prev => {
        const liste = prev.liste.map(s => {
          if (s.durum === 'gonderiliyor') return { ...s, durum: 'basarisiz', hata: s.hata || 'Sonuç alınamadı' }
          if (s.durum === 'bekliyor') return olay.iptal ? { ...s, durum: 'iptal' } : s
          return s
        })
        const sent = liste.filter(s => s.durum === 'gonderildi').length
        const failed = liste.filter(s => s.durum === 'basarisiz').length
        return {
          ...prev,
          liste,
          aktif: false,
          bitti: true,
          iptal: !!olay.iptal,
          iptalEdiliyor: false,
          sent: olay.sent ?? sent,
          failed: olay.failed ?? failed,
          islenen: sent + failed,
          kalan: Math.max(0, liste.filter(s => s.durum === 'iptal' || s.durum === 'bekliyor').length),
          hata: ''
        }
      })
    } else if (olay.tip === 'hata') {
      gonderimGuncelle(prev => ({
        ...prev,
        aktif: false,
        bitti: true,
        iptalEdiliyor: false,
        hata: olay.hata || 'Gönderim sırasında hata oluştu',
        liste: prev.liste.map(s => s.durum === 'gonderiliyor' ? { ...s, durum: 'basarisiz', hata: s.hata || 'Sonuç alınamadı' } : (s.durum === 'bekliyor' ? { ...s, durum: 'iptal' } : s))
      }))
    }
  }

  // Ayni duyurunun bekleyen alicilarini gonderir (ilk gonderim ve "Kalanları Gönder").
  const gonderimiCalistir = async (announcementId) => {
    iptalRef.current = false
    gonderimGuncelle(prev => ({
      ...prev,
      aktif: true,
      bitti: false,
      iptal: false,
      iptalEdiliyor: false,
      hata: '',
      liste: prev.liste.map(s => (s.durum === 'iptal' || s.durum === 'bekliyor') ? { ...s, durum: 'bekliyor', hata: '' } : s)
    }))
    try {
      const result = await sendAnnouncementToRecipients(announcementId, settings, {
        onIlerleme: gonderimIlerleme,
        iptalKontrol: () => iptalRef.current
      })
      setSendResult(result)
      loadAnnouncements()
      return result
    } catch (err) {
      console.error('Gonderim hatasi:', err)
      gonderimGuncelle(prev => ({
        ...prev,
        aktif: false,
        bitti: true,
        iptalEdiliyor: false,
        hata: err?.message || 'Gönderim sırasında hata oluştu'
      }))
      loadAnnouncements()
      return null
    }
  }

  const gonderimiIptalEt = () => {
    iptalRef.current = true
    gonderimGuncelle(prev => ({ ...prev, iptalEdiliyor: true }))
  }

  const gonderimiKapat = () => {
    if (gonderimRef.current?.aktif) return
    gonderimRef.current = null
    setGonderim(null)
    loadAnnouncements()
  }

  const handleSend = async () => {
    if (!title.trim() || !message.trim()) {
      alert('Lutfen baslik ve mesaj girin')
      return
    }
    if (selectedClients.size === 0) {
      alert('Lutfen en az bir musteri secin')
      return
    }
    if (selectedChannels.length === 0) {
      alert('Lutfen en az bir kanal secin')
      return
    }
    if (gonderimRef.current?.aktif) return

    setSending(true)
    setSendResult(null)
    iptalRef.current = false

    try {
      // Duyuru olustur
      const announcement = await createAnnouncement({
        title,
        message,
        type: 'duyuru',
        channels: selectedChannels
      })

      // Alicilari ekle (her kanal icin) + takip listesi satirlarini olustur
      const clientIds = Array.from(selectedClients)
      const liste = []
      for (const channel of selectedChannels) {
        const eklenen = await addRecipients(announcement.id, clientIds, channel)
        for (const r of eklenen) {
          const c = (clients || []).find(x => x.id === r.client_id) || null
          liste.push({
            id: r.id,
            clientId: r.client_id,
            ad: c ? clientDisplayName(c) : `Müşteri #${r.client_id}`,
            kanal: channel,
            hedef: hedefBilgisi(c, channel),
            durum: 'bekliyor',
            hata: ''
          })
        }
      }

      // Takip ekrani hemen acilir; alici durumlari gonderim sirasinda canli guncellenir.
      const ilk = {
        announcementId: announcement.id,
        baslik: announcement.title,
        channels: selectedChannels,
        liste,
        toplam: liste.length,
        sent: 0,
        failed: 0,
        islenen: 0,
        kalan: liste.length,
        aktif: true,
        iptalEdiliyor: false,
        iptal: false,
        bitti: false,
        hata: ''
      }
      gonderimRef.current = ilk
      setGonderim(ilk)

      // Gonder (canli ilerleme + iptal destekli)
      const result = await gonderimiCalistir(announcement.id)

      // Tamamlandiysa formu temizle; iptal edildiyse metin kalsin (kullanici devam edebilsin)
      if (result && !result.iptal) {
        setTitle('')
        setMessage('')
        setSelectedClients(new Set())
        setSelectAll(false)
      }
    } catch (err) {
      console.error('Gonderim hatasi:', err)
      alert('Gonderim sirasinda hata: ' + err.message)
      gonderimGuncelle(prev => prev ? { ...prev, aktif: false, bitti: true, iptalEdiliyor: false, hata: err?.message || 'Gönderim başlatılamadı' } : prev)
    } finally {
      setSending(false)
    }
  }

  const loadRecipients = async (announcementId) => {
    if (recipients[announcementId]) return
    try {
      const data = await getRecipientsByAnnouncement(announcementId)
      setRecipients(prev => ({ ...prev, [announcementId]: data }))
    } catch (e) {
      console.error('Alicilar yuklenemedi:', e)
    }
  }

  const toggleExpand = (id) => {
    if (expandedId === id) {
      setExpandedId(null)
    } else {
      setExpandedId(id)
      loadRecipients(id)
    }
  }

  const getStatusIcon = (status) => {
    switch (status) {
      case 'gonderildi': return <CheckCircle className="w-4 h-4 text-green-400" />
      case 'basarisiz': return <XCircle className="w-4 h-4 text-red-400" />
      default: return <Clock className="w-4 h-4 text-yellow-400" />
    }
  }

  const getStatusText = (status) => {
    switch (status) {
      case 'gonderildi': return 'Gönderildi'
      case 'basarisiz': return 'Başarısız'
      case 'gonderiliyor': return 'Gönderiliyor'
      case 'iptal': return 'İptal edildi (gönderilmedi)'
      default: return 'Bekliyor'
    }
  }

  // Takip ekrani satir ikonu (canli gonderim + gecmis)
  const takipIkonu = (durum) => {
    if (durum === 'gonderildi') return <CheckCircle className="w-4 h-4 shrink-0 text-green-400" />
    if (durum === 'basarisiz') return <XCircle className="w-4 h-4 shrink-0 text-red-400" />
    if (durum === 'gonderiliyor') return <RefreshCw className="w-4 h-4 shrink-0 animate-spin text-blue-300" />
    if (durum === 'iptal') return <XCircle className="w-4 h-4 shrink-0 text-gray-500" />
    return <Clock className="w-4 h-4 shrink-0 text-yellow-400" />
  }
  const takipDurumSinifi = (durum) => {
    if (durum === 'gonderildi') return 'text-green-300'
    if (durum === 'basarisiz') return 'text-red-300'
    if (durum === 'gonderiliyor') return 'text-blue-200'
    if (durum === 'iptal') return 'text-gray-500'
    return 'text-yellow-300'
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      <div className="flex items-center gap-3 mb-8">
        <Megaphone className="w-8 h-8 text-yellow-400" />
        <div>
          <h1 className="text-2xl font-bold text-white">Duyuru Merkezi</h1>
          <p className="text-gray-400 text-sm">Musterilere toplu duyuru gonderin</p>
        </div>
      </div>

      {/* Sekmeler */}
      <div className="flex gap-2 mb-6 border-b border-blue-800/50">
        {[
          { id: 'yeni', label: 'Yeni Duyuru', icon: Bell },
          { id: 'gecmis', label: 'Duyuru Gecmisi', icon: FileText },
          { id: 'sablonlar', label: 'Sablonlar', icon: FileText },
          { id: 'otomatik', label: 'Otomatik Mesaj', icon: Zap }
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab.id
                ? 'border-yellow-400 text-yellow-400'
                : 'border-transparent text-gray-400 hover:text-white'
            }`}
          >
            <tab.icon className="w-4 h-4" />
            {tab.label}
          </button>
        ))}
      </div>

      {/* YENI DUYURU */}
      {activeTab === 'yeni' && (
        <div className="space-y-6">
          {/* Kanal Secimi */}
          <div className="bg-blue-900/20 rounded-xl p-4 border border-blue-800/30">
            <label className="text-sm font-medium text-white mb-3 block">Gonderim Kanali</label>
            <div className="flex gap-3">
              <button
                onClick={() => {
                  const next = selectedChannels.includes('whatsapp')
                    ? selectedChannels.filter(c => c !== 'whatsapp')
                    : [...selectedChannels, 'whatsapp']
                  setSelectedChannels(next)
                }}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg border transition-all ${
                  selectedChannels.includes('whatsapp')
                    ? 'bg-green-500/20 border-green-500/50 text-green-400'
                    : 'bg-blue-900/30 border-blue-700/30 text-gray-400'
                }`}
              >
                <MessageCircle className="w-4 h-4" /> WhatsApp
              </button>
              <button
                onClick={() => {
                  const next = selectedChannels.includes('email')
                    ? selectedChannels.filter(c => c !== 'email')
                    : [...selectedChannels, 'email']
                  setSelectedChannels(next)
                }}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg border transition-all ${
                  selectedChannels.includes('email')
                    ? 'bg-blue-500/20 border-blue-500/50 text-blue-400'
                    : 'bg-blue-900/30 border-blue-700/30 text-gray-400'
                }`}
              >
                <Mail className="w-4 h-4" /> E-Posta
              </button>
            </div>
          </div>

          {/* Duyuru Formu */}
          <div className="bg-blue-900/20 rounded-xl p-4 border border-blue-800/30 space-y-4">
            <div>
              <label className="text-sm font-medium text-white mb-1 block">Baslik</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Duyuru basligi..."
                className="w-full bg-blue-950/50 border border-blue-700/50 rounded-lg py-2 px-3 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-400"
              />
            </div>
            <div>
              <label className="text-sm font-medium text-white mb-1 block">Mesaj</label>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Duyuru mesajini yazin... {musteri_adi} ile musteri ismi ekleyebilirsiniz."
                rows={5}
                className="w-full bg-blue-950/50 border border-blue-700/50 rounded-lg py-2 px-3 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-400 resize-none"
              />
              <p className="text-xs text-gray-400 mt-1">
                İpucu: <button type="button" onClick={copyClientPlaceholder} className="text-yellow-400 underline hover:text-yellow-300" title="Kopyalamak için tıklayın">{'{musteri_adi}'}</button> yazarak müşteri ismini otomatik ekleyebilirsiniz. <span role="status">{copyStatus}</span>
              </p>
            </div>
          </div>

          {/* Musteri Secimi */}
          <div className="bg-blue-900/20 rounded-xl p-4 border border-blue-800/30">
            <div className="flex items-center justify-between mb-4">
              <label className="text-sm font-medium text-white">Musteri Secimi ({selectedClients.size} secili)</label>
              <div className="flex gap-2">
                <button
                  onClick={handleSelectAll}
                  className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1"
                >
                  {selectAll ? <CheckSquare className="w-3 h-3" /> : <Square className="w-3 h-3" />}
                  {selectAll ? 'Tumunu Kaldir' : 'Tumunu Sec'}
                </button>
              </div>
            </div>

            <div className="mb-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Musteri ara..."
                  className="w-full bg-blue-950/50 border border-blue-700/50 rounded-lg py-2 pl-9 pr-3 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-400"
                />
              </div>
            </div>

            <div className="max-h-64 overflow-y-auto space-y-1">
              {clientsLoading ? (
                <div className="text-center py-4 text-gray-400">Yukleniyor...</div>
              ) : filteredClients.length === 0 ? (
                <div className="text-center py-4 text-gray-400">Musteri bulunamadi</div>
              ) : (
                filteredClients.map(client => (
                  <div
                    key={client.id}
                    onClick={() => toggleClient(client.id)}
                    className={`flex items-center gap-3 p-2 rounded-lg cursor-pointer transition-colors ${
                      selectedClients.has(client.id)
                        ? 'bg-yellow-500/10 border border-yellow-500/30'
                        : 'bg-blue-950/30 border border-transparent hover:bg-blue-800/20'
                    }`}
                  >
                    {selectedClients.has(client.id) ? (
                      <CheckSquare className="w-4 h-4 text-yellow-400 shrink-0" />
                    ) : (
                      <Square className="w-4 h-4 text-gray-500 shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-white truncate">{clientDisplayName(client)}</div>
                      <div className="text-xs text-gray-500">
                        {client.phone || 'Telefon yok'} • {client.email || 'E-posta yok'}
                      </div>
                      {/* Birden fazla numara varsa goster */}
                      {client.phoneNumbers && client.phoneNumbers.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {client.phoneNumbers.map((pn, idx) => (
                            <span
                              key={idx}
                              className={`text-[10px] px-1.5 py-0.5 rounded ${
                                pn.isWhatsapp
                                  ? 'bg-green-500/20 text-green-400'
                                  : 'bg-blue-500/20 text-blue-400'
                              }`}
                            >
                              {pn.name || 'Kisi'}: {pn.phone} {pn.isWhatsapp && '(WA)'}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Gonderim Sonucu */}
          {sendResult && (
            <div className={`rounded-xl p-4 border ${
              sendResult.failed === 0
                ? 'bg-green-900/20 border-green-500/30'
                : 'bg-yellow-900/20 border-yellow-500/30'
            }`}>
              <div className="flex items-center gap-2 mb-2">
                {sendResult.failed === 0 ? (
                  <>
                    <CheckCircle className="w-5 h-5 text-green-400" />
                    <span className="text-green-400 font-medium">Gonderim Tamamlandi</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-5 h-5 text-yellow-400" />
                    <span className="text-yellow-400 font-medium">{sendResult.sent > 0 ? 'Gönderim Kısmen Tamamlandı' : 'Gönderim Başarısız'}</span>
                  </>
                )}
              </div>
              <div className="text-sm text-gray-300">
                Basarili: <span className="text-green-400 font-medium">{sendResult.sent}</span> |
                Basarisiz: <span className="text-red-400 font-medium">{sendResult.failed}</span> |
                Toplam: <span className="text-white font-medium">{sendResult.total}</span>
              </div>
              {sendResult.errors?.length > 0 && (
                <ul className="mt-3 space-y-1 text-sm text-red-300">
                  {sendResult.errors.map((error, index) => (
                    <li key={index}>{error.client} ({error.channel}): {error.message}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Gonder Butonu */}
          <button
            onClick={handleSend}
            disabled={sending || selectedClients.size === 0 || !title.trim() || !message.trim()}
            className="w-full btn-primary py-3 rounded-xl font-medium flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {sending ? (
              <>
                <RefreshCw className="w-5 h-5 animate-spin" />
                Gonderiliyor...
              </>
            ) : (
              <>
                <Send className="w-5 h-5" />
                {selectedClients.size} Musteriye Gonder
              </>
            )}
          </button>
        </div>
      )}

      {/* GECMIS */}
      {activeTab === 'gecmis' && (
        <div className="space-y-4">
          {announcementsLoading ? (
            <div className="text-center py-8 text-gray-400">Yukleniyor...</div>
          ) : announcements.length === 0 ? (
            <div className="text-center py-8 text-gray-400">Heniz duyuru gonderilmemis.</div>
          ) : (
            announcements.map(a => (
              <div key={a.id} className="bg-blue-900/20 rounded-xl border border-blue-800/30 overflow-hidden">
                <div
                  onClick={() => toggleExpand(a.id)}
                  className="p-4 cursor-pointer hover:bg-blue-800/20 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <Bell className="w-5 h-5 text-yellow-400" />
                      <div>
                        <div className="text-white font-medium">{a.title}</div>
                        <div className="text-xs text-gray-400">
                          {new Date(a.created_at).toLocaleString('tr-TR')} |
                          Kanal: {a.channels?.join(', ') || '-'} |
                          Basarili: {a.sent_count} |
                          Basarisiz: {a.failed_count}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          if (confirm('Bu duyuruyu silmek istiyor musunuz?')) {
                            deleteAnnouncement(a.id).then(loadAnnouncements)
                          }
                        }}
                        className="p-1.5 text-gray-400 hover:text-red-400 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                      {expandedId === a.id ? (
                        <ChevronUp className="w-4 h-4 text-gray-400" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-gray-400" />
                      )}
                    </div>
                  </div>
                </div>

                {expandedId === a.id && recipients[a.id] && (
                  <div className="border-t border-blue-800/30 p-4">
                    <p className="text-sm text-gray-300 mb-3">{a.message}</p>
                    <div className="text-xs font-medium text-gray-400 mb-2">Alici Durumlari:</div>
                    <div className="space-y-1 max-h-48 overflow-y-auto">
                      {recipients[a.id].map(r => (
                        <div key={r.id} className="flex items-center gap-2 text-sm">
                          {getStatusIcon(r.status)}
                          <span className="text-gray-300">{r.clients?.company || r.clients?.name || 'Bilinmiyor'}</span>
                          <span className="text-xs text-gray-500">({r.channel})</span>
                          <span className={`text-xs ${
                            r.status === 'gonderildi' ? 'text-green-400' :
                            r.status === 'basarisiz' ? 'text-red-400' : 'text-yellow-400'
                          }`}>
                            {getStatusText(r.status)}
                          </span>
                          {r.error_message && (
                            <span className="text-xs text-red-400">- {r.error_message}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* SABLONLAR */}
      {activeTab === 'sablonlar' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="text-sm text-gray-400">
              {templates.filter(t => t.id.startsWith('custom_')).length} ozel sablon
            </div>
            <button
              onClick={() => setShowNewTemplate(!showNewTemplate)}
              className="text-sm text-yellow-400 hover:text-yellow-300 flex items-center gap-1"
            >
              {showNewTemplate ? 'Iptal' : '+ Yeni Sablon'}
            </button>
          </div>

          {showNewTemplate && (
            <div className="bg-blue-900/20 rounded-xl p-4 border border-blue-800/30 space-y-3">
              <div>
                <label className="text-sm text-white mb-1 block">Sablon Basligi</label>
                <input
                  type="text"
                  value={newTemplateTitle}
                  onChange={(e) => setNewTemplateTitle(e.target.value)}
                  placeholder="Orn: Yil Sonu Duyurusu"
                  className="w-full bg-blue-950/50 border border-blue-700/50 rounded-lg py-2 px-3 text-white text-sm placeholder-gray-500 focus:outline-none focus:border-yellow-400"
                />
              </div>
              <div>
                <label className="text-sm text-white mb-1 block">Mesaj Icerigi</label>
                <textarea
                  value={newTemplateMessage}
                  onChange={(e) => setNewTemplateMessage(e.target.value)}
                  placeholder="Sayin {musteri_adi},..."
                  rows={4}
                  className="w-full bg-blue-950/50 border border-blue-700/50 rounded-lg py-2 px-3 text-white text-sm placeholder-gray-500 focus:outline-none focus:border-yellow-400 resize-none"
                />
                <p className="text-xs text-gray-400 mt-1">
                İpucu: <button type="button" onClick={copyClientPlaceholder} className="text-yellow-400 underline hover:text-yellow-300" title="Kopyalamak için tıklayın">{'{musteri_adi}'}</button> yazarak müşteri ismini otomatik ekleyebilirsiniz. <span role="status">{copyStatus}</span>
              </p>
              </div>
              <button
                onClick={handleAddTemplate}
                className="btn-primary px-4 py-2 rounded-lg text-sm"
              >
                Sablonu Kaydet
              </button>
            </div>
          )}

          <p className="text-xs text-gray-400">Şablonlar ofis hesabınızla ortak kaydedilir; aynı ofisle giriş yapan tüm bilgisayarlarda aynı görünür.</p>
          {editingTemplate && (
            <div className="bg-blue-900/20 rounded-xl p-4 border border-blue-800/30 space-y-3">
              <label className="text-sm text-white block">Şablon Başlığı
                <input value={editingTemplate.title} onChange={e => setEditingTemplate({ ...editingTemplate, title: e.target.value })} className="w-full mt-1 bg-blue-950/50 border border-blue-700/50 rounded-lg py-2 px-3 text-white" />
              </label>
              <label className="text-sm text-white block">Mesaj İçeriği
                <textarea value={editingTemplate.message} onChange={e => setEditingTemplate({ ...editingTemplate, message: e.target.value })} rows={5} className="w-full mt-1 bg-blue-950/50 border border-blue-700/50 rounded-lg py-2 px-3 text-white resize-y" />
              </label>
              <div className="flex gap-3">
                <button type="button" onClick={handleSaveTemplateEdit} className="btn-primary px-4 py-2 rounded-lg text-sm">Değişiklikleri Kaydet</button>
                <button type="button" onClick={() => setEditingTemplate(null)} className="px-4 py-2 text-sm text-gray-300 hover:text-white">İptal</button>
              </div>
            </div>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {templates.map(t => (
              <div
                key={t.id}
                className="bg-blue-900/20 rounded-xl p-4 border border-blue-800/30 hover:border-yellow-500/30 hover:bg-blue-800/20 transition-all"
              >
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-yellow-400" />
                    <span className="text-white font-medium text-sm">{t.title}</span>
                  </div>
                  {t.id.startsWith('custom_') && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        handleDeleteTemplate(t.id)
                      }}
                      className="text-gray-500 hover:text-red-400 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <p className="text-xs text-gray-400 line-clamp-3 mb-3">{t.message}</p>
                <div className="flex gap-4">
                  <button
                    onClick={() => {
                      handleTemplateSelect(t)
                      setActiveTab('yeni')
                    }}
                    className="text-xs text-blue-400 hover:text-blue-300"
                  >
                    Kullanmak için tıklayın →
                  </button>
                  <button type="button" onClick={() => setEditingTemplate({ ...t })} className="text-xs text-yellow-400 hover:text-yellow-300">
                    Düzenle
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2.8.484: OTOMATIK MESAJ (vergi takvimi odeme hatirlatmasi) */}
      {activeTab === 'otomatik' && <OtomatikMesajSekmesi />}

      {/* 2.8.484: CANLI GONDERIM TAKIP EKRANI (muhasebe odeme mesaji gonderimi gibi) */}
      {gonderim && (() => {
        const beklemede = gonderim.liste.filter(s => s.durum === 'bekliyor').length
        const gonderiliyor = gonderim.liste.filter(s => s.durum === 'gonderiliyor').length
        const iptalAdet = gonderim.liste.filter(s => s.durum === 'iptal').length
        const yuzde = gonderim.toplam ? Math.round(((gonderim.sent + gonderim.failed) / gonderim.toplam) * 100) : 0
        const devamEdebilir = !gonderim.aktif && gonderim.iptal && (iptalAdet + beklemede) > 0
        return (
          <div
            className="fixed inset-0 z-[90] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="duyuru-gonderim-baslik"
            onClick={(e) => { if (e.target === e.currentTarget && !gonderim.aktif) gonderimiKapat() }}
          >
            <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-blue-700/40 bg-[#0b1a33] text-white shadow-2xl sm:rounded-2xl">
              {/* Baslik */}
              <div className="flex items-start justify-between gap-3 border-b border-blue-700/40 bg-[#0d1f3c] px-4 py-3">
                <div className="min-w-0">
                  <h3 id="duyuru-gonderim-baslik" className="flex items-center gap-2 text-base font-bold text-white">
                    {gonderim.aktif ? <RefreshCw className="w-5 h-5 shrink-0 animate-spin text-yellow-400" /> : <Megaphone className="w-5 h-5 shrink-0 text-yellow-400" />}
                    Duyuru Gönderim Takibi
                  </h3>
                  <p className="mt-0.5 truncate text-sm text-blue-200">“{gonderim.baslik}”</p>
                  <p className="text-xs text-blue-300/80">
                    {gonderim.toplam} alıcı • {gonderim.islenen} işlendi • {gonderim.aktif ? `${beklemede + gonderiliyor} sırada` : (gonderim.iptal ? 'İptal edildi' : 'Tamamlandı')}
                  </p>
                </div>
                {!gonderim.aktif && (
                  <button type="button" onClick={gonderimiKapat} aria-label="Takip penceresini kapat" className="shrink-0 rounded-lg p-1.5 text-gray-400 transition hover:bg-blue-800/50 hover:text-white">
                    <X className="w-5 h-5" />
                  </button>
                )}
              </div>

              {/* Ozet / ilerleme */}
              <div className="border-b border-blue-800/40 px-4 py-3">
                <div className="mb-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-xl border border-green-500/30 bg-green-500/10 px-3 py-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-green-300/80">Gönderildi</div>
                    <div className="text-lg font-bold text-green-300">{gonderim.sent}</div>
                  </div>
                  <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-red-300/80">Başarısız</div>
                    <div className="text-lg font-bold text-red-300">{gonderim.failed}</div>
                  </div>
                  <div className="rounded-xl border border-yellow-500/30 bg-yellow-500/10 px-3 py-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-yellow-300/80">Bekliyor</div>
                    <div className="text-lg font-bold text-yellow-300">{beklemede + gonderiliyor}</div>
                  </div>
                  <div className="rounded-xl border border-gray-500/30 bg-gray-500/10 px-3 py-2">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">İptal / Toplam</div>
                    <div className="text-lg font-bold text-gray-300">{iptalAdet} / {gonderim.toplam}</div>
                  </div>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-blue-950/70">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${gonderim.aktif ? 'bg-yellow-400' : gonderim.failed ? 'bg-orange-400' : 'bg-green-400'}`}
                    style={{ width: `${Math.max(0, Math.min(100, yuzde))}%` }}
                  />
                </div>
                {gonderim.hata && (
                  <div className="mt-2 flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {gonderim.hata}
                  </div>
                )}
              </div>

              {/* Alici listesi */}
              <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
                <div className="divide-y divide-blue-900/60">
                  {gonderim.liste.map((s) => (
                    <div key={s.id} className="flex items-start gap-2.5 py-2">
                      {takipIkonu(s.durum)}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm text-white">{s.ad}</div>
                        <div className="truncate text-[11px] text-blue-300/70">
                          {s.kanal === 'whatsapp' ? 'WhatsApp' : 'E-Posta'} • {s.hedef}
                        </div>
                        {s.hata && <div className="mt-0.5 break-words text-[11px] text-red-300">{s.hata}</div>}
                      </div>
                      <span className={`shrink-0 text-right text-[11px] font-medium ${takipDurumSinifi(s.durum)}`}>{getStatusText(s.durum)}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Alt butonlar */}
              <div className="border-t border-blue-700/40 bg-[#0d1f3c] px-4 py-3">
                {gonderim.aktif ? (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-blue-300/80">
                      {gonderim.iptalEdiliyor
                        ? 'İptal istendi: başlamış olan gönderimin sonucu bekleniyor, kalanlar gönderilmeyecek.'
                        : 'Mesajlar sırayla gönderiliyor; durumlar yukarıda canlı güncellenir.'}
                    </p>
                    <button
                      type="button"
                      onClick={gonderimiIptalEt}
                      disabled={gonderim.iptalEdiliyor}
                      className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <XCircle className="w-4 h-4" /> {gonderim.iptalEdiliyor ? 'İptal ediliyor...' : 'İptal Et (Gönderimi Durdur)'}
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <p className={`text-xs ${gonderim.iptal ? 'text-yellow-300' : gonderim.failed ? 'text-orange-300' : 'text-green-300'}`}>
                      {gonderim.iptal
                        ? `Gönderim iptal edildi: ${gonderim.sent} mesaj gönderildi, ${iptalAdet} alıcıya gönderilmedi.`
                        : gonderim.failed
                          ? `Tamamlandı: ${gonderim.sent} gönderildi, ${gonderim.failed} başarısız.`
                          : `Tamamlandı: ${gonderim.sent} mesajın tümü gönderildi.`}
                    </p>
                    <div className="flex shrink-0 items-center justify-end gap-2">
                      {devamEdebilir && (
                        <button
                          type="button"
                          onClick={() => gonderimiCalistir(gonderim.announcementId)}
                          disabled={sending}
                          className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-green-500 disabled:opacity-50"
                        >
                          <Send className="w-4 h-4" /> Kalanları Gönder ({iptalAdet + beklemede})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={gonderimiKapat}
                        className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-600"
                      >
                        Kapat
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}
