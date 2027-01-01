import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { getSettings, saveSettings, getDefaultDocumentPermissions, parseDocumentPermissions, getDefaultDocumentFolders, parseDocumentFolders } from '../services/settingsService'
import { getBankInfo, saveBankInfo, getBankAccounts, saveBankAccounts } from '../services/paymentService'
import { yardimciFetch, yardimciIsYerel } from '../utils/gibOdemeHelper'
import { Settings as SettingsIcon, Lock, Clock, Users, AlertTriangle, Inbox, Eye, EyeOff, CheckCircle, AlertCircle, Save, RefreshCw, MessageCircle, Mail, FolderOpen, FolderTree, Plus, Minus, Trash2, Pencil, Volume2, Play, CreditCard, Building2, Link2, Bot, Landmark, Shield, KeyRound, Receipt, Search, Bell, Send, Palette } from 'lucide-react'
import FolderStructureEditor from '../components/FolderStructureEditor'
import TemaPaneli from '../components/TemaPaneli'
import PlanDilimSatirlari from '../components/PlanDilimSatirlari'
import LisansPaneli from '../components/LisansPaneli'
import VpsWhatsAppPaneli from '../components/VpsWhatsAppPaneli'
import { SES_TERCIHLERI, VARSAYILAN_SES_AYARI, seslerHazirOlunca, sesSec, konus, sesAyariCoz, sesDestekleniyor, sesCinsiyeti, cinsiyetSesiVar } from '../utils/speechUtils'
import { dilimleriGunlereBol, dilimNormalize, dilimGecerli } from '../utils/planDilim'

export default function Settings() {
  const { user, profile, updatePassword } = useAuth()
  const [activeTab, setActiveTab] = useState('password')
  // "Otomatik Sorgular" bölümü içindeki alt sekme
  const [otomatikSekme, setOtomatikSekme] = useState('borc')
  
  // Sifre degistirme
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPasswords, setShowPasswords] = useState(false)
  const [passwordMsg, setPasswordMsg] = useState('')
  const [passwordErr, setPasswordErr] = useState('')
  const [passwordLoading, setPasswordLoading] = useState(false)

  // Sifre sikligi
  const [passwordInterval, setPasswordInterval] = useState('never')
  const [intervalMsg, setIntervalMsg] = useState('')
  const [intervalLoading, setIntervalLoading] = useState(false)

  // Admin: Kullanici yonetimi
  const [users, setUsers] = useState([])
  const [selectedUser, setSelectedUser] = useState(null)
  const [newUserPassword, setNewUserPassword] = useState('')
  const [adminMsg, setAdminMsg] = useState('')
  const [adminErr, setAdminErr] = useState('')
  const [adminLoading, setAdminLoading] = useState(false)
  const [showNewUserForm, setShowNewUserForm] = useState(false)
  const [newUserForm, setNewUserForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'personel'
  })
  const [createLoading, setCreateLoading] = useState(false)
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [editingUser, setEditingUser] = useState(null)
  const [editForm, setEditForm] = useState({ name: '', email: '', role: 'personel', mukellef: false })

  // Ana ekran asistani cinsiyeti (erkek/kadin) — localStorage'da tutulur
  const [adminCinsiyet, setAdminCinsiyet] = useState(() => localStorage.getItem('admin_cinsiyet_v1') || 'erkek')
  // 2.7.543: ana ekranda namaz vakitleri/imsakiye (varsayilan kapali)
  const [namazGoster, setNamazGoster] = useState(() => localStorage.getItem('admin_namaz_v1') === '1')
  // 2.7.546: ana ekranda web radyo (varsayilan kapali)
  const [radyoGoster, setRadyoGoster] = useState(() => localStorage.getItem('admin_radio_v1') === '1')
  // 2.7.560: ana ekranda tarih/saat kartinin altinda doviz+altin kurlari (varsayilan acik)
  const [kurlarGoster, setKurlarGoster] = useState(() => localStorage.getItem('admin_kurlar_v1') !== '0')
  // 2.7.546: ana ekranda YouTube Müzik (varsayilan kapali)
  const [ytMuzikGoster, setYtMuzikGoster] = useState(() => localStorage.getItem('admin_ytmusic_v1') === '1')
  // 2.7.546: ana ekranda Spotify (varsayilan kapali)
  const [spotifyGoster, setSpotifyGoster] = useState(() => localStorage.getItem('admin_spotify_v1') === '1')
  const cinsiyetKaydet = (c) => {
    setAdminCinsiyet(c)
    localStorage.setItem('admin_cinsiyet_v1', c)
  }

  useEffect(() => {
    if (activeTab !== 'masaustu-asistan') return
    adminAtaDurumGetir()
    window.addEventListener('mubis-admin-ata-degisti', adminAtaDurumGetir)
    return () => window.removeEventListener('mubis-admin-ata-degisti', adminAtaDurumGetir)
  }, [activeTab])

  // Yardimci programi "yonetici olarak calistir"a sabitleme (guncelleme
  // sonrasi tekrar tanimlama gereksinimini kaldirir)
  const [adminAta, setAdminAta] = useState(null) // null=bilinmiyor, true/false
  const [adminAtaMsg, setAdminAtaMsg] = useState('')
  const adminAtaDurumGetir = async () => {
    try {
      const s = await yardimciIsYerel('admin-durum', {})
      setAdminAta(s?.ok ? !!s.ata : null)
    } catch { setAdminAta(null) }
  }
  const adminAtaKaydet = async (acik) => {
    setAdminAtaMsg('')
    try {
      const s = await yardimciIsYerel('admin-ata', { acik })
      if (s?.ok) { setAdminAta(acik); setAdminAtaMsg(acik ? 'Yardimci program "yonetici olarak calistir"a sabitlendi' : 'Yonetici bayragi kaldirildi') }
      else setAdminAtaMsg('İşlem başarısız: ' + (s?.reason === 'kurulu-degil' ? 'Bu bilgisayarda yerel yardımcı program çalışmıyor.' : s?.hata || s?.reason || 'Bilinmeyen hata'))
    } catch {
      setAdminAtaMsg('Bu bilgisayarda yerel yardımcı programa ulaşılamadı.')
    }
  }

  // 2.8.0: Sunucu yardimcisi (VPS) ayarlari — localStorage 'mubis_sunucu'
  const [sunucuUrl, setSunucuUrl] = useState('')
  const [sunucuMsg, setSunucuMsg] = useState('')
  const [sunucuAktif, setSunucuAktif] = useState(false)
  const sunucuAyarOkuLocal = () => {
    try { return JSON.parse(localStorage.getItem('mubis_sunucu') || 'null') } catch { return null }
  }
  useEffect(() => {
    const mevcut = sunucuAyarOkuLocal()
    if (mevcut) {
      setSunucuUrl(mevcut.url || '')
      if ('anahtar' in mevcut) localStorage.setItem('mubis_sunucu', JSON.stringify({ url: mevcut.url || '' }))
    }
    setSunucuAktif(!!mevcut?.url)
  }, [])
  const sunucuAyarKaydet = () => {
    setSunucuMsg('')
    const url = String(sunucuUrl || '').trim().replace(/\/+$/, '')
    if (!url) {
      localStorage.removeItem('mubis_sunucu')
      setSunucuAktif(false)
      setSunucuMsg('Sunucu ayari kaldirildi — yerel yardimci program kullanilacak')
      return
    }
    localStorage.setItem('mubis_sunucu', JSON.stringify({ url }))
    setSunucuAktif(true)
    setSunucuMsg('Kaydedildi — isler artik sunucu yardimcisina gidecek')
  }
  const sunucuTestEt = async () => {
    setSunucuMsg('Test ediliyor...')
    try {
      const url = String(sunucuUrl || '').trim().replace(/\/+$/, '')
      if (!url) { setSunucuMsg('Once sunucu adresi girin'); return }
      // 2.8.2: HTTPS sayfadan http://VPS'e dogru fetch mixed-content engeline
      // takilir — test de ayni-origin proxy (/api/yardimci) uzerinden yapilir.
      const r = await yardimciFetch('/api/yardimci/ping', { signal: AbortSignal.timeout(15000) })
      const j = await r.json().catch(() => ({}))
      if (j?.app === 'mubis-gib-yardimci') setSunucuMsg(`Bağlantı basarili — surum ${j.version || '?'} (mod: ${j.mod || 'yerel'})`)
      else setSunucuMsg('Yanit yardimci servisten gelmedi: ' + JSON.stringify(j).slice(0, 120))
    } catch (e) {
      setSunucuMsg('Sunucuya ulasilamadi: ' + (e?.message || ''))
    }
  }

  // Iletisim ayarlari
  const [commSettings, setCommSettings] = useState({
    whatsapp_phone_number_id: '',
    whatsapp_access_token: '',
    whatsapp_template_name: 'beyanname_bildirim',
    whatsapp_web_kaynak: 'vps',
    smtp_host: '',
    smtp_port: '587',
    smtp_user: '',
    smtp_pass: '',
    smtp_from: '',
    smtp_secure: 'false',
    odeme_hatirlatma_gun: '5',
    beyan_hatirlatma_gun: '3',
    payment_provider: 'paytr',
    payment_providers_enabled: JSON.stringify(['paytr']),
    client_document_permissions: JSON.stringify(getDefaultDocumentPermissions())
  })
  const [commLoading, setCommLoading] = useState(false)
  const [commMsg, setCommMsg] = useState('')
  const [commErr, setCommErr] = useState('')
  const [showToken, setShowToken] = useState(false)
  const [showSmtpPass, setShowSmtpPass] = useState(false)
  // WhatsApp Web QR bağlantı durumu
  const [waQrDurum, setWaQrDurum] = useState('') // '' | kontrol | qr-yukleniyor | qr-hazir | bagli | bagli-degil | hata
  const [waQrGoruntu, setWaQrGoruntu] = useState('')
  const [waQrHata, setWaQrHata] = useState('')

  // Evrak gorunurlugu
  const [docPermissions, setDocPermissions] = useState(getDefaultDocumentPermissions())
  const [docPermLoading, setDocPermLoading] = useState(false)
  const [docPermMsg, setDocPermMsg] = useState('')
  const [docPermErr, setDocPermErr] = useState('')

  // Evrak klasor yapisi
  const [docFolders, setDocFolders] = useState(getDefaultDocumentFolders())
  const [folderLoading, setFolderLoading] = useState(false)
  const [folderMsg, setFolderMsg] = useState('')
  const [folderErr, setFolderErr] = useState('')

  // Banka bilgileri (EFT/Havale) — coklu hesap destegi
  const [bankInfo, setBankInfo] = useState({ banka: '', hesapSahibi: '', iban: '' })
  const [bankalar, setBankalar] = useState([{ banka: '', hesapSahibi: '', iban: '' }])
  const [ibanKopyalandi, setIbanKopyalandi] = useState(-1)
  const [bankInfoLoading, setBankInfoLoading] = useState(false)
  const [bankInfoMsg, setBankInfoMsg] = useState('')
  const [bankInfoErr, setBankInfoErr] = useState('')
  // Etkin odeme kuruluslari (coklu secim)
  const [enabledProviders, setEnabledProviders] = useState(['paytr'])
  // Aktif odeme kurulusu (iclerinden secilen)
  const [activeProviderLocal, setActiveProviderLocal] = useState('paytr')

  // Luca Bağlantı Merkezi (e-Fatura/e-Arsiv sorgulama) - 3 alanli giris
  const [lucaInfo, setLucaInfo] = useState({ member: '', username: '', password: '' })
  const [lucaEdit, setLucaEdit] = useState({ member: '', username: '', password: '' })
  const [lucaLoading, setLucaLoading] = useState(false)
  const [lucaMsg, setLucaMsg] = useState('')
  const [lucaErr, setLucaErr] = useState('')
  const [showLucaPass, setShowLucaPass] = useState(false)

  // Cari Bilgi Sorgulama (VKN/TCKN -> unvan, adres, vergi dairesi):
  // TURMOB e-Birlik entegrasyon anahtari + Noterler Birliği SMMM sifresi.
  const [cariSorguEdit, setCariSorguEdit] = useState({ turmobKey: '', tnbSifre: '', turmobUrl: '' })
  const [cariSorguKayitli, setCariSorguKayitli] = useState({ turmobKey: '', tnbSifre: '', turmobUrl: '' })
  const [cariSorguLoading, setCariSorguLoading] = useState(false)
  const [cariSorguMsg, setCariSorguMsg] = useState('')
  const [cariSorguErr, setCariSorguErr] = useState('')
  const [showCariSorguKey, setShowCariSorguKey] = useState(false)
  const [showCariSorguTnb, setShowCariSorguTnb] = useState(false)

  // GIB Bağlantı Merkezi (admin vergi dairesi hesabi — beyan otomasyonu bununla iner)
  const [gibInfo, setGibInfo] = useState({ kullanici: '', parola: '' })
  const [gibEdit, setGibEdit] = useState({ kullanici: '', parola: '' })
  const [gibLoading, setGibLoading] = useState(false)
  const [gibMsg, setGibMsg] = useState('')
  const [gibErr, setGibErr] = useState('')
  const [showGibPass, setShowGibPass] = useState(false)

  // Google Drive bağlantısi (admin) — belgeler Drive'da saklanir, Supabase'de
  // yalnizca dosya kimligi/adi tutulur.
  const [driveDurum, setDriveDurum] = useState(null) // { bagli, kaynak, hata }
  // Zil bildiriminden gelen "?drive=koptu" akisi, asagida tanimlanan
  // driveBaglan fonksiyonunun EN GUNCEL halini ref uzerinden cagrir.
  const driveBaglanRef = useRef(null)
  const [driveYukleniyor, setDriveYukleniyor] = useState(false)
  const [driveMsg, setDriveMsg] = useState('')
  const [driveErr, setDriveErr] = useState('')

  // Kayit Klasorleri (admin) — beyanname + fatura gelen/giden klasorleri.
  // Her muhasebeci (ofis) kendi yollarini ayarlayabilir.
  const [klasorInfo, setKlasorInfo] = useState({ beyanname: '', gelen: '', giden: '' })
  const [klasorEdit, setKlasorEdit] = useState({ beyanname: '', gelen: '', giden: '' })
  const [klasorLoading, setKlasorLoading] = useState(false)
  const [klasorMsg, setKlasorMsg] = useState('')
  const [klasorErr, setKlasorErr] = useState('')

  useEffect(() => {
    loadCommSettings()
    loadBankInfoData()
    loadLucaInfo()
    loadCariSorgu()
    loadGibInfo()
    loadKlasorleri()
    if (['admin', 'super_admin', 'personel'].includes(user?.role)) loadDriveDurum()
    // OAuth donusu: /admin/ayarlar?drive=ok
    try {
      const p = new URLSearchParams(window.location.search)
      if (p.get('tab')) setActiveTab(p.get('tab'))
      if (p.get('alt')) setOtomatikSekme(p.get('alt'))
      if (p.get('drive') === 'ok') {
        setDriveMsg('Google Drive bağlantısı kuruldu. Belgeler artık Drive\'a kaydediliyor.')
        setActiveTab('depolama')
      }
      // Zil bildirimi tiklamasi: baglanti kopuk — Depolama sekmesine gec ve
      // Google onay akisini otomatik baslat (kullanici 2 tikta baglanir).
      if (p.get('drive') === 'koptu') {
        setActiveTab('depolama')
        setDriveMsg('Drive bağlantısı kopmuş görünüyor. Google onay ekranı açılıyor; izin verdikten sonra bağlantı yenilenir.')
        setTimeout(() => { driveBaglanRef.current?.() }, 700)
      }
    } catch { /* yoksay */ }
  }, [])

  const loadCariSorgu = async () => {
    try {
      const settings = await getSettings()
      const v = { turmobKey: settings.turmob_api_key || '', tnbSifre: settings.tnb_smmm_sifre || '', turmobUrl: settings.turmob_api_url || '' }
      setCariSorguKayitli(v)
      setCariSorguEdit(v)
    } catch (err) {
      console.error('Cari sorgu ayarlari yuklenemedi:', err)
    }
  }

  const handleCariSorguSave = async () => {
    setCariSorguLoading(true)
    setCariSorguMsg('')
    setCariSorguErr('')
    try {
      const kayit = {
        turmob_api_key: cariSorguEdit.turmobKey.trim(),
        tnb_smmm_sifre: cariSorguEdit.tnbSifre.trim(),
        turmob_api_url: cariSorguEdit.turmobUrl.trim()
      }
      await saveSettings(kayit)
      const v = { turmobKey: kayit.turmob_api_key, tnbSifre: kayit.tnb_smmm_sifre, turmobUrl: kayit.turmob_api_url }
      setCariSorguKayitli(v)
      setCariSorguEdit(v)
      setCariSorguMsg('Cari sorgulama bilgileri kaydedildi.')
    } catch (err) {
      setCariSorguErr('Kaydedilemedi: ' + (err.message || 'Bilinmeyen hata'))
    } finally {
      setCariSorguLoading(false)
    }
  }

  const loadGibInfo = async () => {
    try {
      const settings = await getSettings()
      setGibInfo({ kullanici: settings.admin_gib_kullanici_kodu || '', parola: settings.admin_gib_parola || '' })
      setGibEdit({ kullanici: settings.admin_gib_kullanici_kodu || '', parola: settings.admin_gib_parola || '' })
    } catch (err) {
      console.error('GIB bilgileri yuklenemedi:', err)
    }
  }

  const handleGibSave = async () => {
    setGibLoading(true)
    setGibMsg('')
    setGibErr('')
    try {
      await saveSettings({ admin_gib_kullanici_kodu: gibEdit.kullanici.trim(), admin_gib_parola: gibEdit.parola })
      setGibInfo({ ...gibEdit, kullanici: gibEdit.kullanici.trim() })
      setGibMsg('GİB bağlantı bilgileri kaydedildi. Beyan onay otomasyonu bu hesapla inecek.')
    } catch (err) {
      setGibErr('GİB bilgileri kaydedilemedi: ' + (err.message || 'Bilinmeyen hata'))
    } finally {
      setGibLoading(false)
    }
  }

  // Google Drive durumu — bağlantı var mi, hangi kaynaktan (env / app_settings)
  const loadDriveDurum = async () => {
    setDriveYukleniyor(true)
    setDriveErr('')
    try {
      const { data } = await supabase.auth.getSession()
      const token = data?.session?.access_token
      if (!token) { setDriveDurum({ bagli: false, kaynak: 'yok', hata: 'Oturum bulunamadi' }); return }
      const yanit = await fetch('/api/drive-auth?action=status', {
        headers: { Authorization: `Bearer ${token}` }
      })
      const json = await yanit.json().catch(() => ({}))
      setDriveDurum(json?.ok ? json : { bagli: false, kaynak: 'yok', hata: json?.error || 'Durum alinamadi' })
    } catch (e) {
      setDriveErr('Drive durumu alinamadi: ' + (e?.message || e))
    } finally {
      setDriveYukleniyor(false)
    }
  }

  const driveTestEt = async () => {
    setDriveYukleniyor(true)
    setDriveMsg('')
    setDriveErr('')
    try {
      const { testDriveConnection } = await import('../services/googleDriveService')
      const sonuc = await testDriveConnection()
      if (sonuc.success) {
        setDriveMsg('Google Drive bağlantısı çalışıyor (kök klasör: ' + (sonuc.kokKlasorAdi || 'MUBIS ERP') + ').')
        await loadDriveDurum()
      } else {
        setDriveErr('Bağlantı testi başarısız: ' + (sonuc.error || 'bilinmeyen hata'))
      }
    } catch (e) {
      setDriveErr('Bağlantı testi başarısız: ' + (e?.message || e))
    } finally {
      setDriveYukleniyor(false)
    }
  }

  const driveBaglan = async () => {
    setDriveYukleniyor(true)
    setDriveErr('')
    try {
      const { data } = await supabase.auth.getSession()
      const token = data?.session?.access_token
      if (!token) throw new Error('Oturum bulunamadi')
      const response = await fetch('/api/drive-auth?action=start', { headers: { Authorization: `Bearer ${token}` } })
      const result = await response.json()
      if (!response.ok || !result.ok || !result.url) throw new Error(result.error || 'Drive bağlantısi baslatilamadi')
      window.location.href = result.url
    } catch (error) {
      setDriveErr(error.message || 'Drive bağlantısi baslatilamadi')
    } finally {
      setDriveYukleniyor(false)
    }
  }
  driveBaglanRef.current = driveBaglan

  const driveBağlantıyiKes = async () => {
    if (!window.confirm('Google Drive bağlantısı kaldırılsın mı? Belgeler Drive\'da kalır; yalnızca erişim anahtarı silinir.')) return
    setDriveYukleniyor(true)
    setDriveMsg('')
    setDriveErr('')
    try {
      const { data } = await supabase.auth.getSession()
      const token = data?.session?.access_token
      const yanit = await fetch('/api/drive-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'disconnect' })
      })
      const json = await yanit.json().catch(() => ({}))
      if (!json?.ok) throw new Error(json?.error || 'Bağlantı kaldirilamadi')
      setDriveMsg('Google Drive bağlantısı kaldırıldı.')
      await loadDriveDurum()
    } catch (e) {
      setDriveErr('Bağlantı kaldırılamadı: ' + (e?.message || e))
    } finally {
      setDriveYukleniyor(false)
    }
  }

  // Kayit klasorleri yukle/kaydet — adminin belirledigi G: yollari
  // (beyanname + fatura gelen/giden). Bos birakilirsa varsayilanlar kullanilir.
  const loadKlasorleri = async () => {
    try {
      const settings = await getSettings()
      const d = {
        beyanname: settings.beyanname_klasoru || "G:\\Drive'ım\\BEYANNAME",
        gelen: settings.fatura_gelen_klasoru || "G:\\Drive'ım\\EDEFTER",
        giden: settings.fatura_giden_klasoru || "G:\\Drive'ım\\EDEFTER"
      }
      setKlasorInfo(d)
      setKlasorEdit(d)
    } catch (err) {
      console.error('Klasor ayarlari yuklenemedi:', err)
    }
  }

  const handleKlasorSave = async () => {
    setKlasorLoading(true)
    setKlasorMsg('')
    setKlasorErr('')
    try {
      await saveSettings({
        beyanname_klasoru: klasorEdit.beyanname.trim(),
        fatura_gelen_klasoru: klasorEdit.gelen.trim(),
        fatura_giden_klasoru: klasorEdit.giden.trim()
      })
      const d = { beyanname: klasorEdit.beyanname.trim(), gelen: klasorEdit.gelen.trim(), giden: klasorEdit.giden.trim() }
      setKlasorInfo(d)
      setKlasorMsg('Kayıt klasörleri kaydedildi. İndirilen beyanname ve faturalar bu klasörlere kaydedilecek.')
    } catch (err) {
      setKlasorErr('Klasör ayarları kaydedilemedi: ' + (err.message || 'Bilinmeyen hata'))
    } finally {
      setKlasorLoading(false)
    }
  }

  const loadLucaInfo = async () => {
    try {
      const settings = await getSettings()
      setLucaInfo({ member: settings.luca_member || '', username: settings.luca_username || '', password: settings.luca_password || '' })
      setLucaEdit({ member: settings.luca_member || '', username: settings.luca_username || '', password: settings.luca_password || '' })
    } catch (err) {
      console.error('Luca bilgileri yuklenemedi:', err)
    }
  }

  const handleLucaSave = async () => {
    setLucaLoading(true)
    setLucaMsg('')
    setLucaErr('')
    try {
      await saveSettings({ luca_member: lucaEdit.member.trim(), luca_username: lucaEdit.username.trim(), luca_password: lucaEdit.password })
      setLucaInfo({ ...lucaEdit, member: lucaEdit.member.trim(), username: lucaEdit.username.trim() })
      setLucaMsg('Luca bağlantı bilgileri kaydedildi.')
    } catch (err) {
      setLucaErr('Luca bilgileri kaydedilemedi: ' + (err.message || 'Bilinmeyen hata'))
    } finally {
      setLucaLoading(false)
    }
  }

  // Bu bilgisayarda Luca entegrasyonunu ac: MUBiS yardimci programina
  // (127.0.0.1:8765) uye/kullanici/parola gonderilir; yardimci adminMod'u acar,
  // masaustune "Luca'ya Gir" kisayolunu atar. Boylece kullanici
  // http://127.0.0.1:8765/admin-mod linkini elle ziyaret etmek zorunda kalmaz.
  const handleAdminAc = async () => {
    const uyeNo = lucaEdit.member.trim()
    const kullanici = lucaEdit.username.trim()
    const parola = lucaEdit.password
    if (!uyeNo || !kullanici || !parola) {
      setLucaErr("Bu bilgisayarda Luca'yi acmak icin Uye Numarasi, Kullanici Adi ve Parola dolu olmali.")
      return
    }
    setLucaLoading(true)
    setLucaMsg('')
    setLucaErr('')
    try {
      const resp = await fetch('http://127.0.0.1:8765/ayar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uyeNo, kullanici, parola })
      })
      if (!resp.ok) throw new Error('Yardimci program ' + resp.status + ' yaniti verdi')
      await resp.json()
      setLucaMsg("Luca entegrasyonu BU bilgisayarda acildi. Masaustunde \"Luca'ya Gir\" kisayolu olusturuldu; sorgular artik bu bilgisayardan calisir.")
    } catch (err) {
      setLucaErr('Yardimci programa ulasilamadi. MUBiS yardimci programini (2.7.98+) bu bilgisayarda kurup calistirin. (' + (err.message || '') + ')')
    } finally {
      setLucaLoading(false)
    }
  }

  const loadBankInfoData = async () => {
    try {
      const [info, liste] = await Promise.all([
        getBankInfo().catch(() => null),
        getBankAccounts().catch(() => null)
      ])
      const hesaplar = (Array.isArray(liste) ? liste : []).filter(b => b && (b.banka || b.hesapSahibi || b.iban))
      if (info) setBankInfo(info)
      setBankalar(hesaplar.length ? hesaplar : [{ banka: info?.banka || '', hesapSahibi: info?.hesapSahibi || '', iban: info?.iban || '' }])
    } catch (err) {
      console.error('Banka bilgisi yukleme hatasi:', err)
    }
  }

  const bankaGuncelle = (index, alan, deger) => {
    setBankalar(prev => prev.map((b, i) => (i === index ? { ...b, [alan]: deger } : b)))
  }

  const bankaKopyala = async (index, metin) => {
    if (!metin) return
    try {
      await navigator.clipboard.writeText(String(metin).replace(/\s/g, ''))
      setIbanKopyalandi(index)
      setTimeout(() => setIbanKopyalandi(-1), 1500)
    } catch {
      setBankInfoErr('Panoya kopyalanamadı.')
    }
  }

  const handleBankInfoSave = async () => {
    setBankInfoLoading(true)
    setBankInfoMsg('')
    setBankInfoErr('')
    try {
      await saveBankAccounts(bankalar)
      const gecerli = bankalar.filter(b => b.banka || b.hesapSahibi || b.iban)
      setBankalar(gecerli.length ? gecerli : bankalar)
      if (gecerli[0]) setBankInfo(gecerli[0])
      setBankInfoMsg(gecerli.length > 1
        ? `${gecerli.length} banka hesabı kaydedildi. Müşteri portalinde hepsi görünür ve kopyalanabilir.`
        : 'Banka bilgileri kaydedildi.')
    } catch (err) {
      setBankInfoErr('Banka bilgileri kaydedilemedi: ' + (err.message || 'Bilinmeyen hata'))
    } finally {
      setBankInfoLoading(false)
    }
  }

  // MUBIS Asistan ses ayarlari
  const [sesAyari, setSesAyari] = useState(VARSAYILAN_SES_AYARI)
  const [sesListesi, setSesListesi] = useState([])
  const [sesLoading, setSesLoading] = useState(false)
  const [sesMsg, setSesMsg] = useState('')
  const [sesErr, setSesErr] = useState('')

  useEffect(() => {
    const temizle = seslerHazirOlunca(setSesListesi)
    return temizle
  }, [])

  const handleSesSave = async () => {
    setSesLoading(true)
    setSesMsg('')
    setSesErr('')
    try {
      await saveSettings({
        ai_voice_gender: sesAyari.tercih,
        ai_voice_name: sesAyari.sesAdi || '',
        ai_voice_rate: String(sesAyari.hiz),
        ai_voice_pitch: String(sesAyari.ton)
      })
      try { localStorage.setItem('mubis_ai_voice_setting', JSON.stringify(sesAyari)) } catch { /* yoksay */ }
      setSesMsg('Asistan ses ayarlari kaydedildi!')
      setTimeout(() => setSesMsg(''), 3000)
    } catch (err) {
      setSesErr('Ayarlar kaydedilemedi: ' + err.message)
    }
    setSesLoading(false)
  }

  const loadCommSettings = async () => {
    try {
      const settings = await getSettings()
      setCommSettings(prev => ({ ...prev, ...settings }))
      setDocPermissions(parseDocumentPermissions(settings.client_document_permissions))
      setDocFolders(parseDocumentFolders(settings.client_document_folders))
      setSesAyari(sesAyariCoz(settings))
      // Odeme kuruluslari
      let enabled = ['paytr']
      try {
        const parsed = typeof settings.payment_providers_enabled === 'string'
          ? JSON.parse(settings.payment_providers_enabled)
          : settings.payment_providers_enabled
        if (Array.isArray(parsed)) enabled = parsed
      } catch { /* varsayilan */
      }
      setEnabledProviders(enabled)
      setActiveProviderLocal(settings.payment_provider || enabled[0] || 'paytr')
    } catch (err) {
      console.error('Iletisim ayarlari yuklenemedi:', err)
    }
  }

  const handleCommSave = async () => {
    setCommLoading(true)
    setCommMsg('')
    setCommErr('')
    try {
      await saveSettings({
        ...commSettings,
        payment_providers_enabled: JSON.stringify(enabledProviders),
        payment_provider: activeProviderLocal
      })
      setCommMsg('Iletisim ayarlari kaydedildi!')
      setTimeout(() => setCommMsg(''), 3000)
    } catch (err) {
      setCommErr('Ayarlar kaydedilemedi: ' + err.message)
    }
    setCommLoading(false)
  }

  const handleProviderSetupSave = async () => {
    setCommLoading(true)
    setCommMsg('')
    setCommErr('')
    try {
      const onlineProviders = enabledProviders.filter(provider => provider === 'paytr')
      const aktif = onlineProviders.includes(activeProviderLocal) ? activeProviderLocal : onlineProviders[0] || 'eft'
      await saveSettings({
        payment_providers_enabled: JSON.stringify(onlineProviders),
        payment_provider: aktif
      })
      setEnabledProviders(onlineProviders)
      setActiveProviderLocal(aktif)
      setCommMsg('Odeme kurulusu ayarlari kaydedildi!')
      setTimeout(() => setCommMsg(''), 3000)
    } catch (err) {
      setCommErr('Ayarlar kaydedilemedi: ' + err.message)
    }
    setCommLoading(false)
  }

  const handleDocPermissionSave = async () => {
    setDocPermLoading(true)
    setDocPermMsg('')
    setDocPermErr('')
    try {
      await saveSettings({
        ...commSettings,
        client_document_permissions: JSON.stringify(docPermissions)
      })
      setDocPermMsg('Evrak gorunurlugu ayarlari kaydedildi!')
      setTimeout(() => setDocPermMsg(''), 3000)
    } catch (err) {
      setDocPermErr('Ayarlar kaydedilemedi: ' + err.message)
    }
    setDocPermLoading(false)
  }

  const handleFolderSave = async () => {
    setFolderLoading(true)
    setFolderMsg('')
    setFolderErr('')
    try {
      await saveSettings({
        ...commSettings,
        client_document_folders: JSON.stringify(docFolders)
      })
      setFolderMsg('Klasor yapisi kaydedildi!')
      setTimeout(() => setFolderMsg(''), 3000)
    } catch (err) {
      setFolderErr('Klasor yapisi kaydedilemedi: ' + err.message)
    }
    setFolderLoading(false)
  }

  const toggleDocPermission = (category, beyanType = null) => {
    setDocPermissions(prev => {
      const next = { ...prev }
      if (beyanType) {
        const cat = { ...(next[category] || {}) }
        cat[beyanType] = !cat[beyanType]
        next[category] = cat
      } else {
        next[category] = !next[category]
      }
      return next
    })
  }

  useEffect(() => {
    if (profile) {
      setPasswordInterval(profile.password_change_interval || 'never')
    }
  }, [profile])

  // admin VE super_admin ayni yetkileri gorur (banka, odeme, luca, kullanici yonetimi)
  // 2.8.8: personel de tum ayarlari gorebilir — yalniz 'client' (musteri) kisitli
  const adminMi = user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'personel'

  useEffect(() => {
    if (adminMi && activeTab === 'users') {
      loadUsers()
    }
  }, [activeTab, user])

  const loadUsers = async () => {
    const officeId = user?.officeId || profile?.office_id
    let query = supabase.from('profiles').select('*').order('created_at', { ascending: false })
    if (officeId) {
      query = query.eq('office_id', officeId)
    }
    const { data } = await query
    if (data) setUsers(data)
  }

  const handlePasswordChange = async (e) => {
    e.preventDefault()
    setPasswordMsg('')
    setPasswordErr('')

    if (newPassword.length < 6) {
      setPasswordErr('Sifre en az 6 karakter olmali')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordErr('Sifreler eslesmedi')
      return
    }

    setPasswordLoading(true)
    
    // Once mevcut sifreyle giris yaparak dogrula
    const { error: verifyErr } = await supabase.auth.signInWithPassword({
      email: user.email,
      password: currentPassword
    })
    
    if (verifyErr) {
      setPasswordErr('Mevcut sifre yanlis')
      setPasswordLoading(false)
      return
    }

    const result = await updatePassword(newPassword)
    setPasswordLoading(false)

    if (result.success) {
      // last_password_change guncelle
      await supabase.from('profiles').update({ last_password_change: new Date().toISOString() }).eq('id', user.id)
      setPasswordMsg('Sifre basariyla degistirildi!')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } else {
      setPasswordErr(result.error)
    }
  }

  const handleIntervalSave = async () => {
    setIntervalLoading(true)
    const { error } = await supabase.from('profiles').update({ password_change_interval: passwordInterval }).eq('id', user.id)
    setIntervalLoading(false)
    if (!error) {
      setIntervalMsg('Sifre degistirme sikligi kaydedildi!')
      setTimeout(() => setIntervalMsg(''), 3000)
    }
  }

  const handleResetUserPassword = async () => {
    if (!selectedUser || !newUserPassword) return
    if (newUserPassword.length < 6) {
      setAdminErr('Gecici sifre en az 6 karakter olmalidir')
      return
    }
    setAdminMsg('')
    setAdminErr('')
    setAdminLoading(true)

    try {
      // Gercek sifre degistirme + temp_password isareti sunucuda yapilir
      // (Supabase client SDK baska kullanicinin sifresini degistiremez).
      const res = await fetch('/api/manage-users', {
        method: 'POST',
        headers: await authBasliklari(),
        body: JSON.stringify({
          action: 'reset-password',
          userId: selectedUser.id,
          password: newUserPassword,
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'Sifre sifirlanamadi')

      setAdminMsg(`${selectedUser.name || selectedUser.email} icin gecici sifre islendi. Kullanici bir sonraki giriste sifre degistirmek zorunda kalacak.`)
      setNewUserPassword('')
      loadUsers()
    } catch (err) {
      setAdminErr(err.message || 'Sifre sifirlanamadi')
    }
    setAdminLoading(false)
  }

  // manage-users Cloudflare fonksiyonu oturum dogrulamasi ister:
  // Supabase access_token'i Authorization basligiyla gonderilmezse
  // "Oturum bilgisi bulunamadi" hatasi doner.
  const authBasliklari = async () => {
    const { data } = await supabase.auth.getSession()
    const token = data?.session?.access_token
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    }
  }

  const handleCreateUser = async (e) => {
    e.preventDefault()
    setAdminMsg('')
    setAdminErr('')
    setCreateLoading(true)

    try {
      const res = await fetch('/api/manage-users', {
        method: 'POST',
        headers: await authBasliklari(),
        body: JSON.stringify({
          ...newUserForm,
          office_id: user?.officeId || profile?.office_id || null
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Kullanici olusturulamadi')

      setAdminMsg(`${newUserForm.name} kullanicisi olusturuldu.`)
      setNewUserForm({ name: '', email: '', password: '', role: 'personel' })
      setShowNewUserForm(false)
      loadUsers()
    } catch (err) {
      setAdminErr(err.message)
    }
    setCreateLoading(false)
  }

  const handleDeleteUser = async (targetUser) => {
    if (!window.confirm(`${targetUser.name || targetUser.email} kullanicisini silmek istediginize emin misiniz?`)) return
    setAdminMsg('')
    setAdminErr('')
    setAdminLoading(true)

    try {
      const res = await fetch(`/api/manage-users?userId=${targetUser.id}`, {
        method: 'DELETE',
        headers: await authBasliklari()
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Kullanici silinemedi')

      setAdminMsg(`${targetUser.name || targetUser.email} silindi.`)
      if (selectedUser?.id === targetUser.id) setSelectedUser(null)
      loadUsers()
    } catch (err) {
      setAdminErr(err.message)
    }
    setAdminLoading(false)
  }

  const toggleSelectUser = (id) => {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleSelectAll = () => {
    const deletable = users.filter(u => u.id !== user.id).map(u => u.id)
    setSelectedIds(prev => prev.size === deletable.length ? new Set() : new Set(deletable))
  }

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return
    if (!window.confirm(`${selectedIds.size} kullaniciyi silmek istediginize emin misiniz?`)) return
    setAdminMsg('')
    setAdminErr('')
    setAdminLoading(true)

    try {
      const res = await fetch(`/api/manage-users?userIds=${[...selectedIds].join(',')}`, {
        method: 'DELETE',
        headers: await authBasliklari()
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Kullanicilar silinemedi')

      setAdminMsg(`${data.deleted || selectedIds.size} kullanici silindi.`)
      setSelectedIds(new Set())
      if (selectedUser && selectedIds.has(selectedUser.id)) setSelectedUser(null)
      loadUsers()
    } catch (err) {
      setAdminErr(err.message)
    }
    setAdminLoading(false)
  }

  const openEditUser = (u) => {
    setEditingUser(u)
    // 2.7.622: musteri/client rolleri seçim listesinde "Müşteri" olarak
    // gösterilir — liste eşleşmezse select ekranda ilk seçeneği gösterir ama
    // formda eski rol kalır, Kaydet'te değişiklik sessizce geri alınır.
    setEditForm({ name: u.name || '', email: u.email || '', role: (u.role === 'client' ? 'musteri' : u.role) || 'personel', mukellef: !!u.mukellef })
  }

  const handleUpdateUser = async (e) => {
    e.preventDefault()
    setAdminMsg('')
    setAdminErr('')
    setAdminLoading(true)

    try {
      const res = await fetch('/api/manage-users', {
        method: 'POST',
        headers: await authBasliklari(),
        body: JSON.stringify({ action: 'update', userId: editingUser.id, ...editForm })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Kullanici guncellenemedi')

      setAdminMsg(`${editForm.name || editForm.email} guncellendi.`)
      setEditingUser(null)
      loadUsers()
    } catch (err) {
      setAdminErr(err.message)
    }
    setAdminLoading(false)
  }

  // ---- 2.8.47: Otomatik borc sorgulama — her tür için ayrı çoklu gün+saat ----
  const BORC_CRON_TURLAR = [
    { v: 'vergi', e: 'Vergi Borcu (GİB)' },
    { v: 'sgk', e: 'SGK Borcu' }
  ]
  const [borcCronYukleniyor, setBorcCronYukleniyor] = useState(true)
  const [borcCronPlan, setBorcCronPlan] = useState(null)
  // Her tür kendi dilim listesini taşır: { vergi: { aktif, zamanlar:[{gunler_ay:[5],saat:'06:00'}] }, ... }
  const [borcCronTurlarPlan, setBorcCronTurlarPlan] = useState({
    vergi: { aktif: true, zamanlar: [{ gunler_ay: [5], saat: '06:00' }] },
    sgk: { aktif: true, zamanlar: [{ gunler_ay: [5], saat: '06:30' }] }
  })
  const [borcCronAktif, setBorcCronAktif] = useState(true)
  const [borcCronKaydediliyor, setBorcCronKaydediliyor] = useState(false)
  const [borcCronMesaj, setBorcCronMesaj] = useState(null)

  const borcCronDilimEkle = (tur) => setBorcCronTurlarPlan(prev => {
    const p = prev[tur] || {}
    const bugun = Math.min(31, Math.max(1, new Date().getDate()))
    return {
      ...prev,
      [tur]: { ...p, aktif: true, zamanlar: [...(p.zamanlar || []), { gunler_ay: [bugun], saat: '06:00' }] }
    }
  })
  const borcCronDilimSil = (tur, idx) => setBorcCronTurlarPlan(prev => {
    const p = prev[tur] || {}
    return { ...prev, [tur]: { ...p, zamanlar: (p.zamanlar || []).filter((_, i) => i !== idx) } }
  })
  const borcCronDilimGuncelle = (tur, idx, yeni) => setBorcCronTurlarPlan(prev => {
    const p = prev[tur] || {}
    return {
      ...prev,
      [tur]: { ...p, aktif: true, zamanlar: (p.zamanlar || []).map((z, i) => i === idx ? { ...z, ...yeni } : z) }
    }
  })

  const borcCronYukle = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/borc-cron', {
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}
      })
      const j = await r.json()
      if (j.ok && j.plan) {
        setBorcCronPlan(j.plan)
        setBorcCronAktif(j.plan.aktif !== false)
        // 2.8.47: turlar_zamanlar varsa çoklu dilimleri oku; yoksa eski tek
        // gün/saat planından her aktif tür için bir dilim üret.
        const tz = j.plan.turlar_zamanlar && typeof j.plan.turlar_zamanlar === 'object' ? j.plan.turlar_zamanlar : null
        const eskiTurlar = Array.isArray(j.plan.turlar) ? j.plan.turlar : ['vergi', 'sgk']
        const eskiGun = Array.isArray(j.plan.gunler_ay) ? j.plan.gunler_ay.map(Number).filter(n => n >= 1 && n <= 31) : []
        const eskiSaat = /^\d{1,2}:\d{2}$/.test(String(j.plan.saat || '')) ? j.plan.saat : '06:00'
        setBorcCronTurlarPlan(Object.fromEntries(BORC_CRON_TURLAR.map(t => {
          let liste = Array.isArray(tz?.[t.v]) ? tz[t.v] : []
          if (!liste.length && eskiTurlar.includes(t.v)) liste = [{ gunler_ay: eskiGun, saat: eskiSaat }]
          return [t.v, {
            aktif: liste.length > 0,
            zamanlar: (() => {
              const bolunmus = dilimleriGunlereBol(liste, '06:00')
              return bolunmus.length ? bolunmus : [{ gunler_ay: [], saat: '06:00' }]
            })()
          }]
        })))
      } else setBorcCronPlan(null)
    } catch { /* yoksay */ }
    finally { setBorcCronYukleniyor(false) }
  }

  useEffect(() => { if (adminMi) borcCronYukle() }, [adminMi])

  const borcCronKaydet = async () => {
    // 2.8.47: her türün dilimlerini ayrı normalize et
    const turlarZamanlar = {}
    for (const t of BORC_CRON_TURLAR) {
      const p = borcCronTurlarPlan[t.v] || {}
      if (p.aktif !== true) continue
      const liste = (p.zamanlar || [])
        .map(z => dilimNormalize(z, '06:00'))
        .filter(dilimGecerli)
      if (liste.length) turlarZamanlar[t.v] = liste
    }
    const turlar = Object.keys(turlarZamanlar)
    if (!turlar.length) {
      setBorcCronMesaj({ ok: false, t: 'Her borç türü için en az bir gün ve saat girin.' }); return
    }
    const ilk = turlarZamanlar[turlar[0]][0]
    setBorcCronKaydediliyor(true)
    setBorcCronMesaj(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/borc-cron', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({
          // Geriye uyum için ilk dilimin özeti eski alanlara da yazılır
          gunler_ay: ilk.gunler_ay,
          saat: ilk.saat,
          turlar,
          turlar_zamanlar: turlarZamanlar,
          aktif: borcCronAktif,
          musteriler: Array.isArray(borcCronPlan?.musteriler) ? borcCronPlan.musteriler : []
        })
      })
      const j = await r.json()
      if (j.ok) {
        setBorcCronPlan(j.plan)
        await borcCronYukle()
        setBorcCronMesaj({ ok: true, t: 'Otomatik borç sorgulama planı kaydedildi. İstanbul sunucusu belirlediğiniz gün/saatte tüm aktif müşterilerin vergi ve SGK borcunu sorgulayıp kaydeder.' })
      } else setBorcCronMesaj({ ok: false, t: j.error === 'yetkisiz' ? 'Yönetici yetkisi gerekir.' : (j.error || 'Kaydedilemedi.') })
    } catch { setBorcCronMesaj({ ok: false, t: 'Bağlantı hatası.' }) }
    finally { setBorcCronKaydediliyor(false) }
  }

  const borcCronIptal = async () => {
    if (!window.confirm('Otomatik borç sorgulama planı silinecek. Emin misiniz?')) return
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/borc-cron', {
        method: 'DELETE',
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}
      })
      const j = await r.json()
      if (j.ok) { setBorcCronPlan(null); setBorcCronMesaj({ ok: true, t: 'Plan iptal edildi.' }) }
      else setBorcCronMesaj({ ok: false, t: j.error || 'Silinemedi.' })
    } catch { setBorcCronMesaj({ ok: false, t: 'Bağlantı hatası.' }) }
  }

  const borcCronSonucOzet = () => {
    if (!borcCronPlan?.son_calisma) return 'Henüz çalışmadı'
    try {
      const d = new Date(borcCronPlan.son_calisma)
      const zaman = d.toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
      return `${zaman} — ${borcCronPlan.son_sonuc?.ozet || 'tamamlandı'}`
    } catch { return '' }
  }

  // ---- 2.8.47: Otomatik POS / KDV döküm — her tür için ayrı çoklu gün+saat ----
  const DVS_CRON_TURLAR = [
    { v: 'pos', e: 'Kredi Kartı / POS Hasılatı' },
    { v: '109', e: 'KDV 109 Döküm' },
    { v: '110', e: 'Gümrük İşlemleri KDV (KDV 110)' }
  ]
  const [dvsCronYukleniyor, setDvsCronYukleniyor] = useState(true)
  const [dvsCronPlan, setDvsCronPlan] = useState(null)
  // Her tür kendi dilim listesini taşır: { pos: { aktif, zamanlar:[{gunler_ay:[5],saat:'05:00'}] }, ... }
  const [dvsCronTurlarPlan, setDvsCronTurlarPlan] = useState({
    pos: { aktif: true, zamanlar: [{ gunler_ay: [5], saat: '05:00' }] },
    '109': { aktif: false, zamanlar: [{ gunler_ay: [5], saat: '05:30' }] },
    '110': { aktif: false, zamanlar: [{ gunler_ay: [5], saat: '06:00' }] }
  })
  const [dvsCronAktif, setDvsCronAktif] = useState(true)
  const [dvsCronKaydediliyor, setDvsCronKaydediliyor] = useState(false)
  const [dvsCronMesaj, setDvsCronMesaj] = useState(null)
  // 2.8.44: daha önce okunmuş değerlerin üzerine yazılsın mı?
  const [dvsYenidenOku, setDvsYenidenOku] = useState(false)

  const dvsCronDilimEkle = (tur) => setDvsCronTurlarPlan(prev => {
    const p = prev[tur] || {}
    const bugun = Math.min(31, Math.max(1, new Date().getDate()))
    return {
      ...prev,
      [tur]: { ...p, aktif: true, zamanlar: [...(p.zamanlar || []), { gunler_ay: [bugun], saat: '05:00' }] }
    }
  })
  const dvsCronDilimSil = (tur, idx) => setDvsCronTurlarPlan(prev => {
    const p = prev[tur] || {}
    return { ...prev, [tur]: { ...p, zamanlar: (p.zamanlar || []).filter((_, i) => i !== idx) } }
  })
  const dvsCronDilimGuncelle = (tur, idx, yeni) => setDvsCronTurlarPlan(prev => {
    const p = prev[tur] || {}
    return {
      ...prev,
      [tur]: { ...p, aktif: true, zamanlar: (p.zamanlar || []).map((z, i) => i === idx ? { ...z, ...yeni } : z) }
    }
  })

  // Plan nesnesini ekran durumuna çevirir (yükleme ve kayıt sonrası ortak).
  const dvsPlanDurumaUygula = (plan) => {
    if (!plan) return false
    setDvsCronPlan(plan)
    setDvsCronAktif(plan.aktif !== false)
    setDvsYenidenOku(plan.yenidenOku === true || plan.turlar_plan?.__ayar?.yenidenOku === true)
    const tp = plan.turlar_plan && typeof plan.turlar_plan === 'object' ? plan.turlar_plan : null
    const eskiTurlar = Array.isArray(plan.turlar) ? plan.turlar : ['pos']
    const ortakZamanlar = Array.isArray(plan.zamanlar) ? plan.zamanlar : []
    const eskiGun = Array.isArray(plan.gun_ay) ? [Number(plan.gun_ay) || 0].filter(n => n >= 1 && n <= 31) : []
    const eskiSaat = /^\d{1,2}:\d{2}$/.test(String(plan.saat || '')) ? plan.saat : '05:00'
    setDvsCronTurlarPlan(Object.fromEntries(DVS_CRON_TURLAR.map(t => {
      const p = tp?.[t.v]
      let liste = Array.isArray(p?.zamanlar) ? p.zamanlar : []
      if (!liste.length && eskiTurlar.includes(t.v)) {
        if (ortakZamanlar.length) liste = ortakZamanlar
        else if (p) liste = [{ gunler_ay: Number(p.gun_ay) >= 1 ? [Number(p.gun_ay)] : [], saat: p.saat || '05:00' }]
        else liste = [{ gunler_ay: eskiGun, saat: eskiSaat }]
      }
      const aktif = p ? p.aktif === true || liste.length > 0 : liste.length > 0
      return [t.v, {
        aktif,
        zamanlar: (() => {
          const bolunmus = dilimleriGunlereBol(liste, '05:00')
          return bolunmus.length ? bolunmus : [{ gunler_ay: [], saat: '05:00' }]
        })()
      }]
    })))
    return true
  }

  const dvsCronYukle = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/dvs-cron', {
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}
      })
      const j = await r.json()
      // 2.8.355: okuma başarısızsa EKRANDAKİ SEÇİMLER KORUNUR (varsayılana dönmez).
      if (j.ok && j.plan) dvsPlanDurumaUygula(j.plan)
      else if (j.ok) setDvsCronPlan(null)
    } catch { /* yoksay — mevcut seçimler korunur */ }
    finally { setDvsCronYukleniyor(false) }
  }

  useEffect(() => { if (adminMi) dvsCronYukle() }, [adminMi])

  const dvsCronKaydet = async () => {
    // 2.8.47: her türün dilimlerini ayrı normalize et
    const turlarPlan = {}
    for (const t of DVS_CRON_TURLAR) {
      const p = dvsCronTurlarPlan[t.v] || {}
      if (p.aktif !== true) {
        turlarPlan[t.v] = { aktif: false, gun_ay: 0, saat: '05:00', zamanlar: [] }
        continue
      }
      const liste = (p.zamanlar || [])
        .map(z => dilimNormalize(z, '05:00'))
        .filter(dilimGecerli)
      const ilk = liste[0] || { gunler_ay: [], saat: '05:00' }
      turlarPlan[t.v] = {
        aktif: liste.length > 0,
        gun_ay: ilk.gunler_ay[0] || 0,
        saat: ilk.saat,
        zamanlar: liste
      }
    }
    if (!DVS_CRON_TURLAR.some(t => turlarPlan[t.v].aktif)) {
      setDvsCronMesaj({ ok: false, t: 'Her sorgu türü için en az bir gün ve saat girin.' }); return
    }
    setDvsCronKaydediliyor(true)
    setDvsCronMesaj(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/dvs-cron', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({
          aktif: dvsCronAktif,
          turlar_plan: turlarPlan,
          yenidenOku: dvsYenidenOku
        })
      })
      const j = await r.json()
      if (j.ok) {
        // 2.8.355: POST yanıtındaki planı doğrudan uygula. Ardından gelen
        // okuma başarısız olsa bile seçimler ekranda KALIR.
        if (j.plan) dvsPlanDurumaUygula(j.plan)
        else await dvsCronYukle()
        setDvsCronMesaj({ ok: true, t: 'Otomatik POS/KDV döküm planı kaydedildi. İstanbul sunucusu her sorgu türü için belirlediğiniz gün ve saatte tüm aktif müşterilerin Dijitaş DVS sorgusunu yapıp sonuçları sisteme kaydeder.' })
      } else setDvsCronMesaj({ ok: false, t: j.error === 'yetkisiz' ? 'Yönetici yetkisi gerekir.' : (j.error || 'Kaydedilemedi.') })
    } catch { setDvsCronMesaj({ ok: false, t: 'Bağlantı hatası.' }) }
    finally { setDvsCronKaydediliyor(false) }
  }

  const dvsCronIptal = async () => {
    if (!window.confirm('Otomatik POS/KDV döküm planı silinecek. Emin misiniz?')) return
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/dvs-cron', {
        method: 'DELETE',
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}
      })
      const j = await r.json()
      if (j.ok) { setDvsCronPlan(null); setDvsCronMesaj({ ok: true, t: 'Plan iptal edildi.' }) }
      else setDvsCronMesaj({ ok: false, t: j.error || 'Silinemedi.' })
    } catch { setDvsCronMesaj({ ok: false, t: 'Bağlantı hatası.' }) }
  }

  const dvsCronSonucOzet = () => {
    if (!dvsCronPlan?.son_calisma) return 'Henüz çalışmadı'
    try {
      const d = new Date(dvsCronPlan.son_calisma)
      const zaman = d.toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
      return `${zaman} — ${dvsCronPlan.son_sonuc?.ozet || 'tamamlandı'}`
    } catch { return '' }
  }

  // ---- Otomatik ÖKC hasılat / bildirim sorgulama ----
  const [okcCronYukleniyor, setOkcCronYukleniyor] = useState(true)
  const [okcCronPlan, setOkcCronPlan] = useState(null)
  const [okcCronAktif, setOkcCronAktif] = useState(true)
  const [okcCronZamanlar, setOkcCronZamanlar] = useState([{ gunler_ay: [5], saat: '08:00' }])
  const [okcCronDetay, setOkcCronDetay] = useState(true)
  const [okcYenidenOku, setOkcYenidenOku] = useState(false)
  const [okcCronKaydediliyor, setOkcCronKaydediliyor] = useState(false)
  const [okcCronMesaj, setOkcCronMesaj] = useState(null)

  const okcCronDilimEkle = () => setOkcCronZamanlar(prev => [...prev, { gunler_ay: [Math.min(31, Math.max(1, new Date().getDate()))], saat: '08:00' }])
  const okcCronDilimSil = (idx) => setOkcCronZamanlar(prev => prev.filter((_, i) => i !== idx))
  const okcCronDilimGuncelle = (idx, yeni) => setOkcCronZamanlar(prev => prev.map((z, i) => i === idx ? { ...z, ...yeni } : z))

  // ===== OTOMATİK e-HACİZ SORGULAMA =====
  const [ehacizCronPlan, setEhacizCronPlan] = useState(null)
  const [ehacizCronAktif, setEhacizCronAktif] = useState(true)
  const [ehacizCronZamanlar, setEhacizCronZamanlar] = useState([{ gunler_ay: [1, 15], saat: '07:00' }])
  const [ehacizCronAdminUyari, setEhacizCronAdminUyari] = useState(true)
  const [ehacizCronMusteriUyari, setEhacizCronMusteriUyari] = useState(true)
  const [ehacizCronKanalPortal, setEhacizCronKanalPortal] = useState(true)
  const [ehacizCronKanalWhatsapp, setEhacizCronKanalWhatsapp] = useState(false)
  const [ehacizCronKanalEmail, setEhacizCronKanalEmail] = useState(false)
  const [ehacizBekleyen, setEhacizBekleyen] = useState([])
  const [ehacizOnaySecim, setEhacizOnaySecim] = useState(new Set())
  const [ehacizOnayKanallar, setEhacizOnayKanallar] = useState({ portal: true, whatsapp: false, email: false })
  const [ehacizOnayIslemde, setEhacizOnayIslemde] = useState(false)
  const [ehacizCronYukleniyor, setEhacizCronYukleniyor] = useState(true)
  const [ehacizCronKaydediliyor, setEhacizCronKaydediliyor] = useState(false)
  const [ehacizCronMesaj, setEhacizCronMesaj] = useState(null)

  const ehacizCronDilimEkle = () => setEhacizCronZamanlar(prev => [...prev, { gunler_ay: [Math.min(31, Math.max(1, new Date().getDate()))], saat: '07:00' }])
  const ehacizCronDilimSil = (idx) => setEhacizCronZamanlar(prev => prev.filter((_, i) => i !== idx))
  const ehacizCronDilimGuncelle = (idx, yeni) => setEhacizCronZamanlar(prev => prev.map((z, i) => i === idx ? { ...z, ...yeni } : z))

  const ehacizCronYukle = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/ehaciz-cron', {
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}
      })
      const j = await r.json()
      if (j.ok && j.plan) {
        setEhacizCronPlan(j.plan)
        setEhacizCronAktif(j.plan.aktif !== false)
        setEhacizCronAdminUyari(j.plan.admin_uyari !== false)
        setEhacizCronMusteriUyari(j.plan.musteri_uyari !== false)
        const kp = j.plan.kanal_portal !== false
        const kw = j.plan.kanal_whatsapp === true
        const ke = j.plan.kanal_email === true
        setEhacizCronKanalPortal(kp)
        setEhacizCronKanalWhatsapp(kw)
        setEhacizCronKanalEmail(ke)
        setEhacizOnayKanallar({ portal: kp, whatsapp: kw, email: ke })
        const liste = Array.isArray(j.plan.zamanlar) ? j.plan.zamanlar : []
        const bolunmus = dilimleriGunlereBol(liste, '07:00')
        setEhacizCronZamanlar(bolunmus.length ? bolunmus : [{ gunler_ay: [1, 15], saat: '07:00' }])
      } else setEhacizCronPlan(null)
      if (j.ok) {
        const bekleyen = Array.isArray(j.bekleyen) ? j.bekleyen : []
        setEhacizBekleyen(bekleyen)
        setEhacizOnaySecim(new Set(bekleyen.map(b => String(b.id))))
      }
    } catch { /* yoksay */ }
    finally { setEhacizCronYukleniyor(false) }
  }
  useEffect(() => { if (adminMi) ehacizCronYukle() }, [adminMi])

  const ehacizCronKaydet = async () => {
    const zamanlar = ehacizCronZamanlar
      .map(z => dilimNormalize(z, '07:00'))
      .filter(z => dilimGecerli(z, '07:00'))
    if (!zamanlar.length) { setEhacizCronMesaj({ ok: false, t: 'En az bir gün ve saat girin.' }); return }
    setEhacizCronKaydediliyor(true)
    setEhacizCronMesaj(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/ehaciz-cron', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({
          aktif: ehacizCronAktif,
          zamanlar,
          admin_uyari: ehacizCronAdminUyari,
          musteri_uyari: ehacizCronMusteriUyari,
          kanal_portal: ehacizCronKanalPortal,
          kanal_whatsapp: ehacizCronKanalWhatsapp,
          kanal_email: ehacizCronKanalEmail
        })
      })
      const j = await r.json()
      if (j.ok) {
        setEhacizCronPlan(j.plan)
        await ehacizCronYukle()
        setEhacizCronMesaj({ ok: true, t: 'Otomatik e-Haciz sorgulama planı kaydedildi. Sunucu belirlediğiniz gün/saatte tüm aktif müşterilerin e-Haciz bildirilerini sorgular; yeni kayıt çıkarsa yöneticiye ve müşteriye bildirim gider.' })
      } else setEhacizCronMesaj({ ok: false, t: j.error === 'yetkisiz' ? 'Yönetici yetkisi gerekir.' : (j.error || 'Kaydedilemedi.') })
    } catch { setEhacizCronMesaj({ ok: false, t: 'Bağlantı hatası.' }) }
    finally { setEhacizCronKaydediliyor(false) }
  }

  const ehacizOnayIsle = async (aksiyon) => {
    const idler = [...ehacizOnaySecim]
    if (!idler.length) { setEhacizCronMesaj({ ok: false, t: 'Önce bildirim seçin.' }); return }
    if (aksiyon === 'onay' && !ehacizOnayKanallar.portal && !ehacizOnayKanallar.whatsapp && !ehacizOnayKanallar.email) {
      setEhacizCronMesaj({ ok: false, t: 'En az bir bildirim kanalı seçin.' }); return
    }
    if (aksiyon === 'sil' && !window.confirm('Seçilen bildirimler gönderilmeden silinecek. Emin misiniz?')) return
    setEhacizOnayIslemde(true)
    setEhacizCronMesaj(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/ehaciz-cron', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ aksiyon, idler, kanallar: ehacizOnayKanallar })
      })
      const j = await r.json()
      if (j.ok) {
        const ek = aksiyon === 'onay'
          ? ` ${j.gonderilen || 0} bildirim gönderildi${j.atlanan ? `, ${j.atlanan} atlandı` : ''}.`
          : ` ${j.silinen || 0} bildirim silindi.`
        setEhacizCronMesaj({
          ok: !(j.hatalar || []).length,
          t: (aksiyon === 'onay' ? 'Onay tamamlandı.' : 'Bildirimler silindi.') + ek + ((j.hatalar || []).length ? ` Hatalar: ${j.hatalar.slice(0, 3).join(' | ')}` : '')
        })
        await ehacizCronYukle()
      } else setEhacizCronMesaj({ ok: false, t: j.error || 'İşlem tamamlanamadı.' })
    } catch { setEhacizCronMesaj({ ok: false, t: 'Bağlantı hatası.' }) }
    finally { setEhacizOnayIslemde(false) }
  }

  const ehacizCronIptal = async () => {
    if (!window.confirm('Otomatik e-Haciz sorgulama planı silinecek. Emin misiniz?')) return
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/ehaciz-cron', {
        method: 'DELETE',
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}
      })
      const j = await r.json()
      if (j.ok) { setEhacizCronPlan(null); setEhacizCronMesaj({ ok: true, t: 'Plan iptal edildi.' }) }
      else setEhacizCronMesaj({ ok: false, t: j.error || 'İptal edilemedi.' })
    } catch { setEhacizCronMesaj({ ok: false, t: 'Bağlantı hatası.' }) }
  }

  // ===== OTOMATİK e-TEBLİGAT SORGULAMA (özet + plan yönetimi) =====
  // ===== OTOMATİK HATIRLATMALAR (vergi takvimi + tecilli ödeme planı) =====
  const [hatirlatmaPlan, setHatirlatmaPlan] = useState(null)
  const [hatirlatmaAktif, setHatirlatmaAktif] = useState(true)
  const [hatirlatmaZamanlar, setHatirlatmaZamanlar] = useState([{ mod: 'gunluk', gunler_ay: [1], hafta_gunleri: [], saat: '09:00' }])
  const [hatirlatmaYukleniyor, setHatirlatmaYukleniyor] = useState(true)
  const [hatirlatmaKaydediliyor, setHatirlatmaKaydediliyor] = useState(false)
  const [hatirlatmaMesaj, setHatirlatmaMesaj] = useState(null)
  const [hatirlatmaBugun, setHatirlatmaBugun] = useState([])
  const [hatirlatmaMusteriler, setHatirlatmaMusteriler] = useState([])
  const [hatirlatmaHedef, setHatirlatmaHedef] = useState('hepsi')
  const [hatirlatmaTur, setHatirlatmaTur] = useState('hepsi')
  const [hatirlatmaGonderiyor, setHatirlatmaGonderiyor] = useState(false)
  const [hatirlatmaIlerleme, setHatirlatmaIlerleme] = useState('')
  // Otomatik gönderim yalnızca secili'deki mükelleflere yapılır; eimza = e-imza bitiş hatırlatması
  const [hatirlatmaSecili, setHatirlatmaSecili] = useState([])
  const [hatirlatmaEimza, setHatirlatmaEimza] = useState(false)
  const [hatirlatmaSeciliArama, setHatirlatmaSeciliArama] = useState('')
  const hatirlatmaDurdurRef = useRef(false)

  const hatirlatmaYukle = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/hatirlatma-cron', {
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}
      })
      const j = await r.json().catch(() => ({}))
      if (j.ok) {
        setHatirlatmaPlan(j.plan || null)
        setHatirlatmaAktif(j.plan?.yok ? true : j.plan?.aktif !== false)
        const liste = Array.isArray(j.plan?.zamanlar) ? j.plan.zamanlar : []
        const bolunmus = dilimleriGunlereBol(liste, '09:00')
        setHatirlatmaZamanlar(bolunmus.length ? bolunmus : [{ mod: 'gunluk', gunler_ay: [1], hafta_gunleri: [], saat: '09:00' }])
        setHatirlatmaBugun(Array.isArray(j.bugun?.kayitlar) ? j.bugun.kayitlar : [])
        setHatirlatmaMusteriler(Array.isArray(j.musteriler) ? j.musteriler : [])
        setHatirlatmaSecili(Array.isArray(j.plan?.secili) ? j.plan.secili.map(Number) : [])
        setHatirlatmaEimza(j.plan?.eimzaAktif === true)
      }
    } catch { /* yoksay */ }
    finally { setHatirlatmaYukleniyor(false) }
  }
  useEffect(() => { if (adminMi) hatirlatmaYukle() }, [adminMi])

  const hatirlatmaDilimEkle = () => setHatirlatmaZamanlar(prev => [...prev, {
    mod: 'gunluk', gunler_ay: [Math.min(31, Math.max(1, new Date().getDate()))], hafta_gunleri: [], saat: '09:00'
  }])
  const hatirlatmaDilimSil = (idx) => setHatirlatmaZamanlar(prev => prev.filter((_, i) => i !== idx))
  const hatirlatmaDilimGuncelle = (idx, yeni) => setHatirlatmaZamanlar(prev => prev.map((z, i) => i === idx ? { ...z, ...yeni } : z))

  const hatirlatmaKaydet = async () => {
    const zamanlar = hatirlatmaZamanlar.map(z => dilimNormalize(z, '09:00')).filter(z => dilimGecerli(z))
    if (!zamanlar.length) { setHatirlatmaMesaj({ ok: false, t: 'En az bir gün ve saat girin.' }); return }
    setHatirlatmaKaydediliyor(true); setHatirlatmaMesaj(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/hatirlatma-cron', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ aksiyon: 'plan', aktif: hatirlatmaAktif, zamanlar, secili: hatirlatmaSecili, eimzaAktif: hatirlatmaEimza })
      })
      const j = await r.json().catch(() => ({}))
      if (j.ok) {
        await hatirlatmaYukle()
        setHatirlatmaMesaj({ ok: true, t: 'Hatırlatma planı kaydedildi. Belirlediğiniz gün ve saatte mükelleflere vergi takvimi ve (açıksa) tecilli ödeme hatırlatması otomatik gönderilecek.' })
      } else setHatirlatmaMesaj({ ok: false, t: j.error === 'yetkisiz' ? 'Yönetici yetkisi gerekir.' : (j.error || 'Kaydedilemedi.') })
    } catch { setHatirlatmaMesaj({ ok: false, t: 'Bağlantı hatası.' }) }
    finally { setHatirlatmaKaydediliyor(false) }
  }

  const hatirlatmaIptal = async () => {
    if (!window.confirm('Otomatik hatırlatma planı silinecek. Emin misiniz?')) return
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/hatirlatma-cron', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ aksiyon: 'sil-plan' })
      })
      const j = await r.json().catch(() => ({}))
      if (j.ok) { setHatirlatmaPlan(null); setHatirlatmaMesaj({ ok: true, t: 'Plan iptal edildi.' }) }
      else setHatirlatmaMesaj({ ok: false, t: j.error || 'İptal edilemedi.' })
    } catch { setHatirlatmaMesaj({ ok: false, t: 'Bağlantı hatası.' }) }
  }

  const hatirlatmaSimdiGonder = async () => {
    if (!hatirlatmaMusteriler.length) { setHatirlatmaMesaj({ ok: false, t: 'Aktif mükellef bulunamadı.' }); return }
    const hedefler = hatirlatmaHedef === 'hepsi' ? hatirlatmaMusteriler.map(m => m.id)
      : hatirlatmaHedef === 'secili' ? [...hatirlatmaSecili]
      : [Number(hatirlatmaHedef)]
    if (hatirlatmaHedef === 'secili' && !hedefler.length) { setHatirlatmaMesaj({ ok: false, t: 'Seçili mükellef yok. Yukarıdan mükellef seçin ve planı kaydedin.' }); return }
    if ((hatirlatmaHedef === 'hepsi' || hatirlatmaHedef === 'secili') && hedefler.length > 5 && !window.confirm(`${hedefler.length} mükellefe hatırlatma gönderilecek. Devam edilsin mi?`)) return
    setHatirlatmaGonderiyor(true); hatirlatmaDurdurRef.current = false; setHatirlatmaMesaj(null)
    let basarili = 0, atlanan = 0, toplamGonderim = 0
    const hatalar = []
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const basliklar = { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) }
      for (let i = 0; i < hedefler.length; i++) {
        if (hatirlatmaDurdurRef.current) break
        const id = hedefler[i]
        const ad = hatirlatmaMusteriler.find(m => String(m.id) === String(id))?.ad || `#${id}`
        setHatirlatmaIlerleme(`${i + 1}/${hedefler.length} — ${ad} gönderiliyor...`)
        try {
          const r = await fetch('/api/hatirlatma-cron', {
            method: 'POST', headers: basliklar,
            body: JSON.stringify({ aksiyon: 'gonder', hedef: [id], tur: hatirlatmaTur })
          })
          const j = await r.json().catch(() => ({}))
          if (!r.ok || !j.ok) throw new Error(j.error || 'Gönderilemedi')
          toplamGonderim += j.gonderilen || 0
          if (j.gonderilen > 0) basarili++
          else atlanan++
          for (const h of (j.hatalar || [])) hatalar.push(h)
        } catch (e) { hatalar.push(`${ad}: ${e.message || e}`) }
      }
      await hatirlatmaYukle()
      setHatirlatmaMesaj({
        ok: !hatalar.length,
        t: `${hatirlatmaDurdurRef.current ? 'Durduruldu. ' : ''}${basarili} mükellefe ${toplamGonderim} hatırlatma gönderildi` +
          (atlanan ? `, ${atlanan} mükellef için uygun hatırlatma yok` : '') +
          (hatalar.length ? `. Hatalar: ${hatalar.slice(0, 4).join(' | ')}` : '.')
      })
    } finally { setHatirlatmaGonderiyor(false); setHatirlatmaIlerleme('') }
  }

  const [etbPlanlar, setEtbPlanlar] = useState([])
  const [etbYukleniyor, setEtbYukleniyor] = useState(false)
  const [etbMesaj, setEtbMesaj] = useState(null)
  const [etbIptalEdiliyor, setEtbIptalEdiliyor] = useState(false)

  const etbPlanlariYukle = async () => {
    setEtbYukleniyor(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/etebligat-cron?ui=1', {
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}
      })
      const j = await r.json()
      setEtbPlanlar(r.ok && j.ok ? (j.planlar || []) : [])
    } catch { setEtbPlanlar([]) }
    finally { setEtbYukleniyor(false) }
  }

  useEffect(() => {
    if (adminMi && activeTab === 'otomatik' && otomatikSekme === 'etebligat') etbPlanlariYukle()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminMi, activeTab, otomatikSekme])

  const etbTumunuIptal = async () => {
    if (!window.confirm('Tüm e-Tebligat otomatik sorgu planları iptal edilecek. Emin misiniz?')) return
    setEtbIptalEdiliyor(true)
    setEtbMesaj(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/etebligat-cron', {
        method: 'DELETE',
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}
      })
      const j = await r.json()
      if (j.ok) {
        setEtbMesaj({ ok: true, t: 'Tüm e-Tebligat otomatik sorgu planları iptal edildi.' })
        await etbPlanlariYukle()
      } else setEtbMesaj({ ok: false, t: j.error || 'İptal edilemedi.' })
    } catch { setEtbMesaj({ ok: false, t: 'Bağlantı hatası.' }) }
    finally { setEtbIptalEdiliyor(false) }
  }

  const etbPlanSil = async (id) => {
    if (!window.confirm('Bu e-Tebligat otomatik sorgu planı silinecek. Emin misiniz?')) return
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/etebligat-cron?id=' + encodeURIComponent(id), {
        method: 'DELETE',
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}
      })
      const j = await r.json()
      if (j.ok) { setEtbMesaj({ ok: true, t: 'Plan silindi.' }); await etbPlanlariYukle() }
      else setEtbMesaj({ ok: false, t: j.error || 'Silinemedi.' })
    } catch { setEtbMesaj({ ok: false, t: 'Bağlantı hatası.' }) }
  }

  const okcCronPlanDurumaUygula = (plan) => {    if (!plan) return false
    setOkcCronPlan(plan)
    setOkcCronAktif(plan.aktif !== false)
    setOkcCronDetay(plan.detay !== false)
    setOkcYenidenOku(plan.yenidenOku === true)
    const liste = Array.isArray(plan.zamanlar) ? plan.zamanlar : []
    const bolunmus = dilimleriGunlereBol(liste, '08:00')
    setOkcCronZamanlar(bolunmus.length ? bolunmus : [{ gunler_ay: [5], saat: '08:00' }])
    return true
  }

  const okcCronYukle = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/okc-cron', {
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}
      })
      const j = await r.json()
      if (j.ok && j.plan) okcCronPlanDurumaUygula(j.plan)
      else if (j.ok) setOkcCronPlan(null)
    } catch { /* yoksay */ }
    finally { setOkcCronYukleniyor(false) }
  }

  useEffect(() => { if (adminMi) okcCronYukle() }, [adminMi])

  const okcCronKaydet = async () => {
    const liste = (okcCronZamanlar || []).map(z => dilimNormalize(z, '08:00')).filter(dilimGecerli)
    if (!liste.length) {
      setOkcCronMesaj({ ok: false, t: 'En az bir gün ve saat girin.' }); return
    }
    setOkcCronKaydediliyor(true)
    setOkcCronMesaj(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/okc-cron', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ aktif: okcCronAktif, zamanlar: liste, yenidenOku: okcYenidenOku, detay: okcCronDetay })
      })
      const j = await r.json()
      if (j.ok) {
        if (j.plan) okcCronPlanDurumaUygula(j.plan)
        else await okcCronYukle()
        setOkcCronMesaj({ ok: true, t: 'Otomatik ÖKC hasılat sorgulama planı kaydedildi. İstanbul sunucusu belirlediğiniz gün ve saatte tüm aktif müşterilerin ÖKC Aylık Satış Rapor Bildirimlerini okur; sonuçlar KDV Dökümleri sayfasındaki ÖKC bölümünde ve raporlarda görünür.' })
      } else setOkcCronMesaj({ ok: false, t: j.error === 'yetkisiz' ? 'Yönetici yetkisi gerekir.' : (j.error || 'Kaydedilemedi.') })
    } catch { setOkcCronMesaj({ ok: false, t: 'Bağlantı hatası.' }) }
    finally { setOkcCronKaydediliyor(false) }
  }

  const okcCronIptal = async () => {
    if (!window.confirm('Otomatik ÖKC hasılat planı silinecek. Emin misiniz?')) return
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const r = await fetch('/api/okc-cron', {
        method: 'DELETE',
        headers: session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}
      })
      const j = await r.json()
      if (j.ok) { setOkcCronPlan(null); setOkcCronMesaj({ ok: true, t: 'Plan iptal edildi.' }) }
      else setOkcCronMesaj({ ok: false, t: j.error || 'Silinemedi.' })
    } catch { setOkcCronMesaj({ ok: false, t: 'Bağlantı hatası.' }) }
  }

  const okcCronSonucOzet = () => {
    if (!okcCronPlan?.son_calisma) return 'Henüz çalışmadı'
    try {
      const d = new Date(okcCronPlan.son_calisma)
      const zaman = d.toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
      return `${zaman} — ${okcCronPlan.son_sonuc?.ozet || 'tamamlandı'}`
    } catch { return '' }
  }

  const tabs = [
    { id: 'password', label: 'Şifre / Güvenlik', icon: Lock },
    { id: 'communication', label: 'İletişim Ayarları', icon: MessageCircle },
    ...(adminMi ? [{ id: 'bank', label: 'Banka Bilgileri', icon: Building2 }] : []),
    ...(adminMi ? [{ id: 'payments', label: 'Odeme Kurulusu', icon: CreditCard }] : []),
    ...(adminMi ? [{ id: 'luca', label: 'Luca Bağlantı', icon: Link2 }] : []),
    ...(adminMi ? [{ id: 'cari-sorgu', label: 'Cari Sorgulama', icon: Search }] : []),
    ...(adminMi ? [{ id: 'gib', label: 'GİB Bağlantı', icon: Landmark }] : []),
    ...(adminMi ? [{ id: 'depolama', label: 'Belge Depolama (Drive)', icon: FolderOpen }] : []),
    ...(adminMi ? [{ id: 'lisans', label: 'Lisans', icon: KeyRound }] : []),
    ...(adminMi ? [{ id: 'kayit-klasorleri', label: 'Kayıt Klasörleri', icon: FolderTree }] : []),
    // TEK "Otomatik Sorgular" bolumu — altinda tum otomatik sorgular
    ...(adminMi ? [{ id: 'otomatik', label: 'Otomatik Sorgular', icon: Clock }] : []),
    { id: 'documents', label: 'Evrak Görünürlüğü', icon: FolderOpen },
    { id: 'folders', label: 'Evrak Klasör Yapısı', icon: FolderTree },
    ...(adminMi ? [{ id: 'vps-whatsapp', label: 'VPS WhatsApp', icon: MessageCircle }] : []),
    ...(adminMi ? [{ id: 'assistant', label: 'Asistan Sesi', icon: Volume2 }] : []),
    ...(adminMi ? [{ id: 'masaustu-asistan', label: 'Ana Ekran Asistanı', icon: Bot }] : []),
    // Özel Günler Tema Sistemi: admin + personel açıp kapatabilir
    ...(adminMi ? [{ id: 'tema', label: 'Özel Günler Teması', icon: Palette }] : []),
    ...(adminMi ? [{ id: 'users', label: 'Kullanici Yonetimi', icon: Users }] : [])
  ]

  return (
    <div className="max-w-4xl mx-auto px-4 py-8">
      <div className="flex items-center gap-3 mb-8">
        <SettingsIcon className="w-8 h-8 text-yellow-400" />
        <div>
          <h1 className="text-2xl font-bold text-white">Ayarlar</h1>
          <p className="text-gray-400 text-sm">Hesap ve guvenlik ayarlari</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 mb-6 bg-blue-950/50 p-1 rounded-xl border border-blue-800/30">
        {tabs.map(tab => (
          <button key={tab.id} onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-all whitespace-nowrap ${
              activeTab === tab.id ? 'bg-yellow-500/20 text-yellow-400 border border-yellow-500/30' : 'text-gray-400 hover:text-white hover:bg-blue-800/30 border border-transparent'
            }`}>
            <tab.icon className="w-4 h-4 shrink-0" />
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      <div className="bg-blue-950/30 rounded-2xl p-6 border border-blue-800/30">

        {/* OTOMATİK SORGULAR — tüm otomatik sorgular tek bölümde */}
        {activeTab === 'otomatik' && (
          <div className="mb-5 flex flex-wrap gap-1.5 p-1.5 bg-blue-900/40 rounded-xl border border-blue-700/40">
            {[
              { id: 'borc', label: 'Borç Sorgu (GİB/SGK)', icon: Landmark },
              { id: 'dvs', label: 'POS / KDV Döküm', icon: CreditCard },
              { id: 'okc', label: 'ÖKC Hasılat', icon: Receipt },
              { id: 'etebligat', label: 'e-Tebligat', icon: Inbox },
              { id: 'ehaciz', label: 'e-Haciz', icon: AlertTriangle },
              { id: 'hatirlatma', label: 'Hatırlatmalar', icon: Bell }
            ].map(s => (
              <button key={s.id} onClick={() => setOtomatikSekme(s.id)}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                  otomatikSekme === s.id
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                    : 'text-gray-400 hover:text-white hover:bg-blue-800/40 border border-transparent'
                }`}>
                <s.icon className="w-4 h-4" /><span>{s.label}</span>
              </button>
            ))}
          </div>
        )}

        {/* 2.8.5: OTOMATIK BORC SORGULAMA — VPS cron plani */}
        {/* ÖZEL GÜNLER TEMA SİSTEMİ (yılbaşı, 23 Nisan, 19 Mayıs, 30 Ağustos, 29 Ekim, 10 Kasım...) */}
        {activeTab === 'tema' && adminMi && (
          <TemaPaneli key="ozel-gun-temalari" />
        )}
        {activeTab === 'lisans' && adminMi && (
          <div className="bg-blue-900/20 rounded-xl border border-blue-800/30 p-6">
            <LisansPaneli />
          </div>
        )}
        {(activeTab === 'borc-cron' || (activeTab === 'otomatik' && otomatikSekme === 'borc')) && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
              <div>
                <h2 className="text-lg font-semibold text-white">Otomatik Borç Sorgulama</h2>
                <p className="text-gray-400 text-sm">Seçilen gün ve saatte İstanbul sunucusu tüm aktif müşterilerin vergi (GİB) ve SGK borcunu otomatik sorgular. Müşteri portalına girdiğinde güncel borcunu anında görür; istediğinde kendisi de canlı sorgulayabilir.</p>
              </div>
              <button
                onClick={() => setBorcCronAktif(p => !p)}
                className={`relative w-11 h-6 rounded-full transition-colors ${borcCronAktif ? 'bg-cyan-500' : 'bg-blue-800/80'}`}
                title={borcCronAktif ? 'Otomatik borç sorgulama açık' : 'Otomatik borç sorgulama kapalı'}
              >
                <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${borcCronAktif ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </div>
            {borcCronYukleniyor ? (
              <p className="text-xs text-gray-500 mt-3">Yükleniyor…</p>
            ) : (
              <>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 mt-4">
                  {BORC_CRON_TURLAR.map(t => {
                    const p = borcCronTurlarPlan[t.v] || { aktif: false, zamanlar: [] }
                    const dilimler = p.zamanlar || []
                    const renk = t.v === 'sgk' ? 'amber' : 'sky'
                    return (
                      <div key={t.v} className="rounded-xl border border-blue-700/40 bg-blue-950/40 p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 text-sm font-medium text-white">
                            <span className={`w-2 h-2 rounded-full ${renk === 'amber' ? 'bg-amber-400' : 'bg-sky-400'}`} />
                            {t.e}
                            <span className="text-[10px] text-gray-500">({dilimler.filter(dilimGecerli).length} dilim)</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => borcCronDilimEkle(t.v)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-cyan-600/15 border border-cyan-500/40 text-cyan-300 text-[10px] font-medium hover:bg-cyan-600/25"
                          >
                            <Plus className="w-3 h-3" /> Ekle
                          </button>
                        </div>
                        {dilimler.length === 0 && (
                          <p className="text-[11px] text-gray-500 py-1">Dilim yok — otomatik sorgulanmaz.</p>
                        )}
                        <PlanDilimSatirlari
                          dilimler={dilimler}
                          onDegistir={(idx, yeni) => borcCronDilimGuncelle(t.v, idx, yeni)}
                          onSil={(idx) => borcCronDilimSil(t.v, idx)}
                        />
                      </div>
                    )
                  })}
                </div>
                <p className="text-[11px] text-gray-500 leading-relaxed mt-3">
                  Her tür için ayrı gün ve saat. <span className="text-cyan-300">+</span> ile aynı türe birden fazla dilim ekleyebilir, <span className="text-red-300">−</span> ile silebilirsiniz. Aynı plan Müşteri Borç Dökümü ekranındaki “Otomatik Borç Sorgulama” bölümüyle senkron çalışır.
                </p>
                <div className="flex flex-wrap items-center gap-2.5 mt-4">
                  <button
                    onClick={borcCronKaydet}
                    disabled={borcCronKaydediliyor}
                    className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-medium disabled:opacity-50"
                  >
                    {borcCronKaydediliyor ? 'Kaydediliyor…' : (borcCronPlan ? 'Planı Güncelle' : 'Kaydet')}
                  </button>
                  {borcCronPlan && (
                    <button
                      onClick={borcCronIptal}
                      className="px-4 py-2 rounded-xl bg-blue-900/60 border border-blue-700/50 text-gray-300 hover:text-white text-sm"
                    >
                      İptal Et
                    </button>
                  )}
                  <span className="text-xs text-gray-500 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    Son çalışma: {borcCronSonucOzet()}
                  </span>
                </div>
                <p className="text-[11px] text-gray-600 mt-2.5">
                  Not: Sorgu sonucu her müşterinin hesabına otomatik işlenir — müşteri portalını açtığında en güncel borcunu görür. Şifresi eksik müşteriler atlanır ve admin'e bildirilir.
                </p>
                {borcCronMesaj && (
                  <div className={`mt-3 px-4 py-3 rounded-xl text-sm border ${borcCronMesaj.ok ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-200' : 'bg-red-500/10 border-red-500/40 text-red-300'}`}>
                    {borcCronMesaj.t}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* 2.8.8: OTOMATIK POS / KDV DOKUM (DVS) — VPS cron plani */}
        {(activeTab === 'dvs-cron' || (activeTab === 'otomatik' && otomatikSekme === 'dvs')) && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
              <div>
                <h2 className="text-lg font-semibold text-white">Otomatik POS / KDV Döküm Sorgulama</h2>
                <p className="text-gray-400 text-sm">Seçilen gün ve saatte İstanbul sunucusu tüm aktif müşterilerin Dijitaş DVS sorgusunu yapar: POS (Kredi Kartı Hasılatı) ve KDV 109/110 dökümleri. Sonuçlar sisteme otomatik işlenir — müşteri portalında ve raporlarda görünür.</p>
              </div>
              <button
                onClick={() => setDvsCronAktif(p => !p)}
                className={`relative w-11 h-6 rounded-full transition-colors ${dvsCronAktif ? 'bg-cyan-500' : 'bg-blue-800/80'}`}
                title={dvsCronAktif ? 'Otomatik sorgulama açık' : 'Otomatik sorgulama kapalı'}
              >
                <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${dvsCronAktif ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </div>
            {dvsCronYukleniyor ? (
              <p className="text-xs text-gray-500 mt-3">Yükleniyor…</p>
            ) : (
              <>
                <div className="mt-4 space-y-3">
                  {/* 2.8.47: tür bazlı çoklu gün+saat dilimleri */}
                  <div className="rounded-xl border border-blue-800/50 bg-blue-950/40 p-3.5">
                    <p className="text-[11px] uppercase tracking-wide text-gray-500 mb-1.5">Sorgulama Gün ve Saatleri (tür başına)</p>
                    <p className="text-[11px] text-gray-400 mb-3">
                      Her tür için ayrı gün ve saat tanımlayın. <span className="text-cyan-300">+</span> ile aynı türe birden fazla dilim ekleyebilir, <span className="text-red-300">−</span> ile silebilirsiniz.
                    </p>
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5">
                      {DVS_CRON_TURLAR.map(t => {
                        const p = dvsCronTurlarPlan[t.v] || { aktif: false, zamanlar: [] }
                        const dilimler = p.zamanlar || []
                        return (
                          <div key={t.v} className={`rounded-xl border p-3 space-y-2 ${p.aktif ? 'border-cyan-500/40 bg-cyan-500/[0.04]' : 'border-blue-700/40 bg-blue-950/40'}`}>
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => setDvsCronTurlarPlan(prev => {
                                  const mevcut = prev[t.v] || { aktif: false, zamanlar: [] }
                                  const yeniAktif = !mevcut.aktif
                                  let zamanlar = Array.isArray(mevcut.zamanlar) ? mevcut.zamanlar : []
                                  if (yeniAktif && !zamanlar.length) {
                                    const bugun = Math.min(31, Math.max(1, new Date().getDate()))
                                    zamanlar = [{ gunler_ay: [bugun], saat: '05:00' }]
                                  }
                                  return { ...prev, [t.v]: { ...mevcut, aktif: yeniAktif, zamanlar } }
                                })}
                                className={`flex-1 flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium border text-left transition-colors ${p.aktif ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200' : 'bg-blue-900/50 border-blue-700/50 text-gray-400 hover:text-gray-200'}`}
                              >
                                <span className={`w-2 h-2 rounded-full shrink-0 ${p.aktif ? 'bg-cyan-400' : 'bg-gray-600'}`} />
                                <span className="truncate">{t.e}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => dvsCronDilimEkle(t.v)}
                                title="Gün + saat ekle"
                                className="inline-flex items-center gap-1 px-2 py-2 rounded-lg bg-cyan-600/15 border border-cyan-500/40 text-cyan-300 text-[10px] font-medium hover:bg-cyan-600/25 shrink-0"
                              >
                                <Plus className="w-3 h-3" /> Ekle
                              </button>
                            </div>
                            {dilimler.length === 0 && (
                              <p className="text-[11px] text-gray-500 py-1">Dilim yok — otomatik sorgulanmaz.</p>
                            )}
                            <PlanDilimSatirlari
                              dilimler={dilimler}
                              varsayilanSaat="05:00"
                              onDegistir={(idx, yeni) => dvsCronDilimGuncelle(t.v, idx, yeni)}
                              onSil={(idx) => dvsCronDilimSil(t.v, idx)}
                            />
                          </div>
                        )
                      })}
                    </div>
                    <label className="flex items-start gap-2 mt-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={dvsYenidenOku}
                        onChange={e => setDvsYenidenOku(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-blue-700/50 bg-blue-900/40 text-amber-500 focus:ring-amber-500"
                      />
                      <span className="text-[11px] text-gray-400 leading-relaxed">
                        <strong className="text-gray-300">Zaten okunmuş değerleri yeniden oku</strong><br />
                        Kapalıyken daha önce değer okunmuş müşteri/dönem/tür tekrar sorgulanmaz (atlanır). Açarsanız üzerine yazar.
                      </span>
                    </label>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 mt-4">
                  <button
                    onClick={dvsCronKaydet}
                    disabled={dvsCronKaydediliyor}
                    className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-medium disabled:opacity-50"
                  >
                    {dvsCronKaydediliyor ? 'Kaydediliyor…' : (dvsCronPlan ? 'Planı Güncelle' : 'Kaydet')}
                  </button>
                  {dvsCronPlan && (
                    <button
                      onClick={dvsCronIptal}
                      className="px-4 py-2 rounded-xl bg-blue-900/60 border border-blue-700/50 text-gray-300 hover:text-white text-sm"
                    >
                      İptal Et
                    </button>
                  )}
                  <span className="text-xs text-gray-500 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    Son çalışma: {dvsCronSonucOzet()}
                  </span>
                </div>
                <p className="text-[11px] text-gray-600 mt-2.5">
                  Not: Sorgu bir önceki ayın dönemini kapsar (ör. 3 Aralık'ta çalışırsa Kasım ayının POS hasılatı). Her tür kendi gün ve saat dilimleriyle, her ay otomatik olarak çalışır; bir türe birden fazla dilim eklenebilir. DVS şifresi eksik müşteriler atlanır. Sonuçlar "kredi_karti_hasilat" ve "kdv_dökümleri" sayfalarında görünür.
                </p>
                {dvsCronMesaj && (
                  <div className={`mt-3 px-4 py-3 rounded-xl text-sm border ${dvsCronMesaj.ok ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-200' : 'bg-red-500/10 border-red-500/40 text-red-300'}`}>
                    {dvsCronMesaj.t}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* OTOMATIK OKC HASILAT (VPS cron plani) */}
        {(activeTab === 'okc-cron' || (activeTab === 'otomatik' && otomatikSekme === 'okc')) && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
              <div>
                <h2 className="text-lg font-semibold text-white">Otomatik ÖKC Hasılat Sorgulama</h2>
                <p className="text-gray-400 text-sm">
                  Seçilen gün ve saatte İstanbul sunucusu tüm aktif müşterilerin GİB İnternet Vergi Dairesi
                  ÖKC Aylık Satış Rapor Bildirimlerini okur (ÖKC İşlemleri → Yeni Nesil ÖKC Aylık Satış Rapor
                  Bildirimleri → ÖKC Bildirim Görüntüleme). Sonuçlar KDV Dökümleri sayfasındaki ÖKC bölümünde görünür.
                </p>
              </div>
              <button
                onClick={() => setOkcCronAktif(p => !p)}
                className={`relative w-11 h-6 rounded-full transition-colors ${okcCronAktif ? 'bg-cyan-500' : 'bg-blue-800/80'}`}
                title={okcCronAktif ? 'Otomatik ÖKC sorgulama açık' : 'Otomatik ÖKC sorgulama kapalı'}
              >
                <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${okcCronAktif ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </div>
            {okcCronYukleniyor ? (
              <p className="text-xs text-gray-500 mt-3">Yükleniyor…</p>
            ) : (
              <>
                <div className="mt-4 space-y-3">
                  <div className="rounded-xl border border-blue-800/50 bg-blue-950/40 p-3.5">
                    <div className="flex items-center justify-between mb-1.5">
                      <p className="text-[11px] uppercase tracking-wide text-gray-500">Sorgulama Gün ve Saatleri</p>
                      <button
                        type="button"
                        onClick={okcCronDilimEkle}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-cyan-600/15 border border-cyan-500/40 text-cyan-300 text-[10px] font-medium hover:bg-cyan-600/25"
                      >
                        <Plus className="w-3 h-3" /> Ekle
                      </button>
                    </div>
                    <p className="text-[11px] text-gray-400 mb-3">
                      Aynı plana birden fazla gün/saat ekleyebilirsiniz. Her dilim ayrı çalışır.
                    </p>
                    <PlanDilimSatirlari
                      dilimler={okcCronZamanlar}
                      varsayilanSaat="08:00"
                      onDegistir={okcCronDilimGuncelle}
                      onSil={okcCronDilimSil}
                    />
                    <label className="flex items-start gap-2 mt-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={okcCronDetay}
                        onChange={e => setOkcCronDetay(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-blue-700/50 bg-blue-900/40 text-amber-500 focus:ring-amber-500"
                      />
                      <span className="text-[11px] text-gray-400 leading-relaxed">
                        <strong className="text-gray-300">Her ÖKC kaydının detayını da oku</strong><br />
                        Açıkken her bildirimin satış/KDV dökümü de okunur (daha uzun sürer, daha çok bilgi).
                        Kapalıyken yalnız bildirim listesi (firma, ÖKC marka/model, cihaz sicil, bildirim zamanı) alınır.
                      </span>
                    </label>
                    <label className="flex items-start gap-2 mt-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={okcYenidenOku}
                        onChange={e => setOkcYenidenOku(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-blue-700/50 bg-blue-900/40 text-amber-500 focus:ring-amber-500"
                      />
                      <span className="text-[11px] text-gray-400 leading-relaxed">
                        <strong className="text-gray-300">Daha önce okunmuş dönemleri yeniden oku</strong><br />
                        Kapalıyken aynı müşteri/dönem tekrar sorgulanmaz (atlanır). Açarsanız üzerine yazar.
                      </span>
                    </label>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 mt-4">
                  <button
                    onClick={okcCronKaydet}
                    disabled={okcCronKaydediliyor}
                    className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-medium disabled:opacity-50"
                  >
                    {okcCronKaydediliyor ? 'Kaydediliyor…' : (okcCronPlan ? 'Planı Güncelle' : 'Kaydet')}
                  </button>
                  {okcCronPlan && (
                    <button
                      onClick={okcCronIptal}
                      className="px-4 py-2 rounded-xl bg-blue-900/60 border border-blue-700/50 text-gray-300 hover:text-white text-sm"
                    >
                      İptal Et
                    </button>
                  )}
                  <span className="text-xs text-gray-500 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    Son çalışma: {okcCronSonucOzet()}
                  </span>
                </div>
                <p className="text-[11px] text-gray-600 mt-2.5">
                  Not: Sorgu bir önceki ayın dönemini kapsar (ör. 3 Aralık'ta çalışırsa Kasım ayı ÖKC bildirimleri).
                  Her ay otomatik çalışır; birden fazla dilim eklenebilir. DVS şifresi eksik müşteriler atlanır.
                </p>
                {okcCronMesaj && (
                  <div className={`mt-3 px-4 py-3 rounded-xl text-sm border ${okcCronMesaj.ok ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-200' : 'bg-red-500/10 border-red-500/40 text-red-300'}`}>
                    {okcCronMesaj.t}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* e-TEBLİGAT OTOMATİK SORGULAMA */}
        {(activeTab === 'otomatik' && otomatikSekme === 'etebligat') && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
              <div>
                <h2 className="text-lg font-semibold text-white">Otomatik e-Tebligat Sorgulama</h2>
                <p className="text-gray-400 text-sm">
                  Seçilen müşteriler, belirlediğiniz gün ve saatte İstanbul sunucusu tarafından otomatik
                  sorgulanır. Yeni tebligat çıktığında müşteriye portal mesajı / e-posta gönderilebilir.
                  Planlama, müşteri seçimiyle birlikte Tebligatlar sayfasında yapılır.
                </p>
              </div>
              <Link
                to="/admin/etebligatlar?cron=1"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-medium"
              >
                <Plus className="w-4 h-4" /> Müşteri Seç / Planla
              </Link>
            </div>

            {etbYukleniyor ? (
              <p className="text-xs text-gray-500 mt-3">Yükleniyor…</p>
            ) : (
              <>
                <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-blue-800/50 bg-blue-950/40 p-3">
                    <p className="text-[10px] uppercase tracking-wide text-gray-500">Aktif Plan</p>
                    <p className="text-xl font-semibold text-white mt-0.5">{etbPlanlar.length}</p>
                  </div>
                  <div className="rounded-xl border border-blue-800/50 bg-blue-950/40 p-3">
                    <p className="text-[10px] uppercase tracking-wide text-gray-500">Müşteri</p>
                    <p className="text-xl font-semibold text-white mt-0.5">{new Set(etbPlanlar.map(p => p.client_id)).size}</p>
                  </div>
                  <div className="rounded-xl border border-blue-800/50 bg-blue-950/40 p-3 col-span-2 sm:col-span-1">
                    <p className="text-[10px] uppercase tracking-wide text-gray-500">Son Çalışma</p>
                    <p className="text-sm text-gray-200 mt-1">
                      {etbPlanlar.filter(p => p.son_calisma).sort((a, b) => String(b.son_calisma).localeCompare(String(a.son_calisma)))[0]?.son_calisma
                        ? new Date(etbPlanlar.filter(p => p.son_calisma).sort((a, b) => String(b.son_calisma).localeCompare(String(a.son_calisma)))[0].son_calisma).toLocaleString('tr-TR')
                        : '—'}
                    </p>
                  </div>
                </div>

                {etbPlanlar.length > 0 && (
                  <div className="mt-3 rounded-xl border border-blue-800/50 bg-blue-950/40 overflow-hidden">
                    <div className="max-h-72 overflow-y-auto divide-y divide-blue-900/60">
                      {etbPlanlar.slice(0, 60).map(p => (
                        <div key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
                          <div className="min-w-0">
                            <p className="text-xs text-white truncate">{p.client_name || `Müşteri #${p.client_id}`}</p>
                            <p className="text-[10px] text-gray-500">
                              Gün: {(p.gunler || []).join(', ') || '—'} · Saat: {p.saat || '—'}
                              {p.tekrar === false ? ' · Tek sefer' : ' · Tekrarlı'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => etbPlanSil(p.id)}
                            className="p-1.5 rounded-lg text-gray-400 hover:text-red-300 hover:bg-red-500/10"
                            title="Bu planı sil"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                      {etbPlanlar.length > 60 && (
                        <p className="px-3 py-2 text-[10px] text-gray-500">
                          İlk 60 plan gösteriliyor; toplam {etbPlanlar.length}.
                        </p>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5 mt-4">
                  <Link
                    to="/admin/etebligatlar?cron=1"
                    className="px-4 py-2 rounded-xl bg-blue-900/60 border border-blue-700/50 text-gray-300 hover:text-white text-sm"
                  >
                    Yeni Plan Ekle
                  </Link>
                  {etbPlanlar.length > 0 && (
                    <button
                      onClick={etbTumunuIptal}
                      disabled={etbIptalEdiliyor}
                      className="px-4 py-2 rounded-xl bg-red-900/30 border border-red-700/40 text-red-300 hover:bg-red-900/50 text-sm disabled:opacity-50"
                    >
                      {etbIptalEdiliyor ? 'İptal ediliyor…' : 'Tüm Planları İptal Et'}
                    </button>
                  )}
                  <span className="text-xs text-gray-500">
                    {etbPlanlar.length ? 'Planlar sunucuda otomatik çalışır.' : 'Henüz otomatik e-Tebligat planı yok.'}
                  </span>
                </div>

                {etbMesaj && (
                  <div className={`mt-3 px-4 py-3 rounded-xl text-sm border ${etbMesaj.ok ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-200' : 'bg-red-500/10 border-red-500/40 text-red-300'}`}>
                    {etbMesaj.t}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* e-HACİZ OTOMATİK SORGULAMA */}
        {(activeTab === 'otomatik' && otomatikSekme === 'ehaciz') && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
              <div>
                <h2 className="text-lg font-semibold text-white">Otomatik e-Haciz Sorgulama</h2>
                <p className="text-gray-400 text-sm">
                  Seçilen gün ve saatte İstanbul sunucusu tüm aktif müşterilerin GİB e-Haciz (araç ve banka)
                  bildirilerini sorgular. Yeni haciz kaydı çıkarsa yöneticiye bildirim ve müşteriye portal
                  mesajı gönderilir. DVS şifresi olmayan veya kapanmış müşteriler atlanır.
                </p>
              </div>
              <button
                onClick={() => setEhacizCronAktif(p => !p)}
                className={`relative w-11 h-6 rounded-full transition-colors ${ehacizCronAktif ? 'bg-cyan-500' : 'bg-blue-800/80'}`}
                title={ehacizCronAktif ? 'Otomatik e-Haciz sorgulama açık' : 'Otomatik e-Haciz sorgulama kapalı'}
              >
                <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${ehacizCronAktif ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </div>

            {ehacizCronYukleniyor ? (
              <p className="text-xs text-gray-500 mt-3">Yükleniyor…</p>
            ) : (
              <>
                <div className="mt-4 space-y-3">
                  <div className="rounded-xl border border-blue-800/50 bg-blue-950/40 p-3.5">
                    <div className="flex items-center justify-between mb-1.5">
                      <p className="text-[11px] uppercase tracking-wide text-gray-500">Sorgulama Gün ve Saatleri</p>
                      <button
                        type="button"
                        onClick={ehacizCronDilimEkle}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-cyan-600/15 border border-cyan-500/40 text-cyan-300 text-[10px] font-medium hover:bg-cyan-600/25"
                      >
                        <Plus className="w-3 h-3" /> Ekle
                      </button>
                    </div>
                    <p className="text-[11px] text-gray-400 mb-3">
                      Aynı plana birden fazla gün/saat ekleyebilirsiniz. Öneri: her ayın 1'i ve 15'i.
                    </p>
                    <PlanDilimSatirlari
                      dilimler={ehacizCronZamanlar}
                      varsayilanSaat="07:00"
                      onDegistir={ehacizCronDilimGuncelle}
                      onSil={ehacizCronDilimSil}
                    />
                  </div>
                  <div className="rounded-xl border border-blue-800/50 bg-blue-950/40 p-3.5 space-y-2">
                    <p className="text-[11px] uppercase tracking-wide text-gray-500">Uyarı Kanalları</p>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={ehacizCronAdminUyari} onChange={e => setEhacizCronAdminUyari(e.target.checked)}
                        className="w-4 h-4 rounded border-blue-700/50 bg-blue-900/40 text-cyan-500 focus:ring-cyan-500" />
                      <span className="text-xs text-gray-300">Yönetici / personele bildirim gönder</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={ehacizCronMusteriUyari} onChange={e => setEhacizCronMusteriUyari(e.target.checked)}
                        className="w-4 h-4 rounded border-blue-700/50 bg-blue-900/40 text-cyan-500 focus:ring-cyan-500" />
                      <span className="text-xs text-gray-300">Müşteriye bildirim gönder (onayınızdan sonra)</span>
                    </label>
                    {ehacizCronMusteriUyari && (
                      <div className="pl-6 pt-1 space-y-1.5">
                        <p className="text-[10px] text-gray-500">Bildirimler müşteriye doğrudan gitmez; önce aşağıdaki onay listesinde personele gösterilir. Onayda kullanılacak varsayılan kanallar:</p>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" checked={ehacizCronKanalPortal} onChange={e => setEhacizCronKanalPortal(e.target.checked)}
                            className="w-4 h-4 rounded border-blue-700/50 bg-blue-900/40 text-cyan-500 focus:ring-cyan-500" />
                          <span className="text-xs text-gray-300">Portal mesajı</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" checked={ehacizCronKanalWhatsapp} onChange={e => setEhacizCronKanalWhatsapp(e.target.checked)}
                            className="w-4 h-4 rounded border-blue-700/50 bg-blue-900/40 text-cyan-500 focus:ring-cyan-500" />
                          <span className="text-xs text-gray-300">WhatsApp mesajı</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" checked={ehacizCronKanalEmail} onChange={e => setEhacizCronKanalEmail(e.target.checked)}
                            className="w-4 h-4 rounded border-blue-700/50 bg-blue-900/40 text-cyan-500 focus:ring-cyan-500" />
                          <span className="text-xs text-gray-300">E-posta</span>
                        </label>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 mt-4">
                  <button
                    onClick={ehacizCronKaydet}
                    disabled={ehacizCronKaydediliyor}
                    className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-medium disabled:opacity-50"
                  >
                    {ehacizCronKaydediliyor ? 'Kaydediliyor…' : (ehacizCronPlan ? 'Planı Güncelle' : 'Kaydet')}
                  </button>
                  {ehacizCronPlan && (
                    <button onClick={ehacizCronIptal}
                      className="px-4 py-2 rounded-xl bg-blue-900/60 border border-blue-700/50 text-gray-300 hover:text-white text-sm">
                      İptal Et
                    </button>
                  )}
                  <span className="text-xs text-gray-500 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    {ehacizCronPlan ? `Plan aktif · ${(ehacizCronPlan.zamanlar || []).length} dilim` : 'Plan yok'}
                  </span>
                </div>

                {ehacizCronMesaj && (
                  <div className={`mt-3 px-4 py-3 rounded-xl text-sm border ${ehacizCronMesaj.ok ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-200' : 'bg-red-500/10 border-red-500/40 text-red-300'}`}>
                    {ehacizCronMesaj.t}
                  </div>
                )}

                {/* Onay bekleyen haciz bildirimleri: müşteriye gitmeden önce personel görür */}
                <div className="mt-5 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] uppercase tracking-wide text-amber-300">Onay Bekleyen Bildirimler</p>
                      <p className="text-[11px] text-gray-400 mt-1">
                        Yeni veya kaldırılan hacizler burada listelenir. Aynı haciz için daha önce bildirim gönderildiyse tekrar gönderilmez.
                      </p>
                    </div>
                    <span className="text-[11px] text-amber-200">{ehacizBekleyen.length} kayıt</span>
                  </div>

                  {ehacizBekleyen.length === 0 ? (
                    <p className="mt-3 text-xs text-gray-500">Onay bekleyen bildirim yok.</p>
                  ) : (
                    <>
                      <div className="mt-3 space-y-1.5 max-h-72 overflow-y-auto">
                        {ehacizBekleyen.map(k => {
                          const secili = ehacizOnaySecim.has(String(k.id))
                          return (
                            <label key={k.id} className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 cursor-pointer ${secili ? 'border-amber-500/50 bg-amber-500/10' : 'border-blue-800/50 bg-blue-950/40'}`}>
                              <input type="checkbox" checked={secili}
                                onChange={e => setEhacizOnaySecim(prev => {
                                  const yeni = new Set(prev)
                                  if (e.target.checked) yeni.add(String(k.id)); else yeni.delete(String(k.id))
                                  return yeni
                                })}
                                className="mt-0.5 w-4 h-4 rounded border-blue-700/50 bg-blue-900/40 text-amber-500 focus:ring-amber-500" />
                              <span className="flex-1 text-xs text-gray-200">
                                <span className={`mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-medium ${k.tip === 'kaldirildi' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-300'}`}>
                                  {k.tip === 'kaldirildi' ? 'Kaldırıldı' : 'Yeni haciz'}
                                </span>
                                <span className="font-medium">{k.musteri}</span>
                                <span className="text-gray-400"> · {k.tur === 'arac' ? 'Araç' : 'Banka'} · {k.bildiriNo}</span>
                                {k.tutar && <span className="text-gray-400"> · {k.tutar} TL</span>}
                                {k.ozet && <span className="block text-[11px] text-gray-500 mt-0.5">{k.ozet}</span>}
                              </span>
                            </label>
                          )
                        })}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-3">
                        <span className="text-[11px] text-gray-400">Gönderim kanalı:</span>
                        {[['portal', 'Portal'], ['whatsapp', 'WhatsApp'], ['email', 'E-posta']].map(([k, ad]) => (
                          <label key={k} className="flex items-center gap-1.5 cursor-pointer">
                            <input type="checkbox" checked={ehacizOnayKanallar[k]}
                              onChange={e => setEhacizOnayKanallar(prev => ({ ...prev, [k]: e.target.checked }))}
                              className="w-3.5 h-3.5 rounded border-blue-700/50 bg-blue-900/40 text-cyan-500 focus:ring-cyan-500" />
                            <span className="text-xs text-gray-300">{ad}</span>
                          </label>
                        ))}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button type="button" onClick={() => ehacizOnayIsle('onay')} disabled={ehacizOnayIslemde}
                          className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium disabled:opacity-50">
                          {ehacizOnayIslemde ? 'Gönderiliyor…' : 'Onayla ve Gönder'}
                        </button>
                        <button type="button" onClick={() => ehacizOnayIsle('sil')} disabled={ehacizOnayIslemde}
                          className="px-3.5 py-1.5 rounded-lg bg-blue-900/60 border border-blue-700/50 text-gray-300 hover:text-white text-xs disabled:opacity-50">
                          Seçilenleri Sil
                        </button>
                        <button type="button"
                          onClick={() => setEhacizOnaySecim(new Set(ehacizBekleyen.map(b => String(b.id))))}
                          className="text-[11px] text-cyan-300 hover:text-cyan-200">
                          Tümünü seç
                        </button>
                        <button type="button" onClick={() => setEhacizOnaySecim(new Set())}
                          className="text-[11px] text-gray-400 hover:text-gray-200">
                          Seçimi temizle
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* OTOMATİK HATIRLATMALAR: vergi takvimi + tecilli ödeme planı */}
        {(activeTab === 'otomatik' && otomatikSekme === 'hatirlatma') && (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
              <div>
                <h2 className="text-lg font-semibold text-white flex items-center gap-2"><Bell className="w-5 h-5 text-cyan-300" /> Hatırlatmalar</h2>
                <p className="text-gray-400 text-sm">
                  Belirlediğiniz gün ve saatte mükelleflere, o aya ait vergi takvimi (verecekleri beyanlar ve son günleri)
                  ile tecilli tahsilat ödeme planındaki o aya ait taksitlerini WhatsApp veya e-posta ile hatırlatır.
                  Gönderim yöntemi mükellef bilgisindeki “Tahakkuk Gönderim Şekli”ne göre seçilir (WhatsApp / E-Posta / ikisi / yok).
                </p>
              </div>
              <button
                onClick={() => setHatirlatmaAktif(p => !p)}
                className={`relative w-11 h-6 rounded-full transition-colors ${hatirlatmaAktif ? 'bg-cyan-500' : 'bg-blue-800/80'}`}
                title={hatirlatmaAktif ? 'Otomatik hatırlatmalar açık' : 'Otomatik hatırlatmalar kapalı'}
              >
                <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${hatirlatmaAktif ? 'left-[22px]' : 'left-0.5'}`} />
              </button>
            </div>

            {hatirlatmaYukleniyor ? (
              <p className="text-xs text-gray-500 mt-3">Yükleniyor</p>
            ) : (
              <>
                <div className="mt-4 space-y-3">
                  <div className="rounded-xl border border-blue-800/50 bg-blue-950/40 p-3.5">
                    <div className="flex items-center justify-between mb-1.5">
                      <p className="text-[11px] uppercase tracking-wide text-gray-500">Gönderim Gün ve Saatleri</p>
                      <button
                        type="button"
                        onClick={hatirlatmaDilimEkle}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-cyan-600/15 border border-cyan-500/40 text-cyan-300 text-[10px] font-medium hover:bg-cyan-600/25"
                      >
                        <Plus className="w-3 h-3" /> Ekle
                      </button>
                    </div>
                    <p className="text-[11px] text-gray-400 mb-3">
                      Günlük: ayın seçilen günü (örn. her ayın 24’ü). Haftalık: haftanın seçilen günleri (örn. her Pazartesi).
                      Aynı plana birden fazla gün/saat ekleyebilirsiniz. Örnek mesaj: “Sayın X, Aralık ayına ait vergi takviminiz: 26 Aralık Muhtasar Beyannamesi, 28 Aralık KDV Beyannamesi, 31 Aralık SGK ve Bağkur ödemesi”.
                    </p>
                    <PlanDilimSatirlari
                      dilimler={hatirlatmaZamanlar}
                      varsayilanSaat="09:00"
                      onDegistir={hatirlatmaDilimGuncelle}
                      onSil={hatirlatmaDilimSil}
                    />
                  </div>

                  {/* OTOMATİK GÖNDERİM YAPILACAK MÜKELLEFLER — seçim boşsa otomatik gönderilmez */}
                  <div className="rounded-xl border border-blue-800/50 bg-blue-950/40 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <p className="text-[11px] uppercase tracking-wide text-gray-500">Otomatik Gönderim Yapılacak Mükellefler</p>
                      <div className="flex items-center gap-2">
                        <span className={`text-[11px] ${hatirlatmaSecili.length ? 'text-cyan-300' : 'text-red-400'}`}>{hatirlatmaSecili.length}/{hatirlatmaMusteriler.length} seçili</span>
                        <button type="button" onClick={() => setHatirlatmaSecili(hatirlatmaMusteriler.map(m => m.id))}
                          className="px-2 py-1 rounded-lg bg-cyan-600/15 border border-cyan-500/40 text-cyan-300 text-[10px] font-medium hover:bg-cyan-600/25">Tümü</button>
                        <button type="button" onClick={() => setHatirlatmaSecili([])}
                          className="px-2 py-1 rounded-lg bg-red-600/15 border border-red-500/40 text-red-300 text-[10px] font-medium hover:bg-red-600/25">Temizle</button>
                      </div>
                    </div>
                    <p className="text-[11px] text-gray-400 mb-2">
                      Otomatik hatırlatmalar <span className="text-white font-medium">yalnızca seçilen mükelleflere</span> gönderilir;
                      liste boşken otomatik gönderim yapılmaz. Seçim, “Kaydet / Planı Güncelle” ile kaydedilir.
                    </p>
                    <div className="relative mb-2 max-w-xs">
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-500" />
                      <input
                        value={hatirlatmaSeciliArama}
                        onChange={e => setHatirlatmaSeciliArama(e.target.value)}
                        placeholder="Mükellef ara..."
                        className="w-full bg-blue-900/40 border border-blue-700/50 rounded-lg pl-8 pr-3 py-1.5 text-white text-xs focus:outline-none focus:border-cyan-400"
                      />
                    </div>
                    {(() => {
                      const seciliSet = new Set(hatirlatmaSecili.map(String))
                      const q = hatirlatmaSeciliArama.trim().toLocaleLowerCase('tr')
                      const liste = q ? hatirlatmaMusteriler.filter(m => String(m.ad || '').toLocaleLowerCase('tr').includes(q)) : hatirlatmaMusteriler
                      return (
                        <div className="max-h-56 overflow-y-auto rounded-lg border border-blue-800/40 divide-y divide-blue-800/30 bg-blue-950/30">
                          {liste.length === 0 ? (
                            <p className="px-2.5 py-2 text-xs text-gray-500">{hatirlatmaMusteriler.length ? 'Aramaya uygun mükellef yok.' : 'Aktif mükellef bulunamadı.'}</p>
                          ) : liste.map(m => (
                            <label key={m.id} className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-gray-300 hover:bg-blue-900/40 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={seciliSet.has(String(m.id))}
                                onChange={() => setHatirlatmaSecili(prev => prev.some(id => String(id) === String(m.id))
                                  ? prev.filter(id => String(id) !== String(m.id))
                                  : [...prev, m.id])}
                                className="accent-cyan-500"
                              />
                              <span className="truncate">{m.ad}</span>
                            </label>
                          ))}
                        </div>
                      )
                    })()}
                  </div>

                  {/* e-IMZA / MALİ MÜHÜR HATIRLATMASI */}
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-white text-sm font-medium flex items-center gap-2"><Shield className="w-4 h-4 text-amber-400" /> e-İmza / Mali Mühür Bitiş Hatırlatması</p>
                        <p className="text-[11px] text-gray-400 mt-1">
                          Açıksa; yukarıda seçilen mükelleflerden e-imza/mali mühür bitişine <span className="text-amber-300">30, 15 ve 7 gün</span> kalanlara
                          her sabah <span className="text-amber-300">09:00</span>&#39;da tercih ettiği kanaldan (WhatsApp / E-posta) otomatik hatırlatma gider:
                          {" "}"Sayın X. e-imza/mali mührünüzün bitmesine N gün kalmıştır. Herhangi bir cezai durumla karşılaşmamak için yenilemeyi unutmayınız. Son tarih : gg.aa.yyyy".
                          Kapanan ve devir giden müşterilere gönderilmez.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setHatirlatmaEimza(p => !p)}
                        className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${hatirlatmaEimza ? 'bg-amber-500' : 'bg-blue-800/80'}`}
                        title={hatirlatmaEimza ? 'e-İmza hatırlatmaları açık' : 'e-İmza hatırlatmaları kapalı'}
                      >
                        <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-all ${hatirlatmaEimza ? 'left-[22px]' : 'left-0.5'}`} />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 mt-4">
                  <button
                    onClick={hatirlatmaKaydet}
                    disabled={hatirlatmaKaydediliyor}
                    className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-medium disabled:opacity-50"
                  >
                    {hatirlatmaKaydediliyor ? 'Kaydediliyor' : (hatirlatmaPlan && !hatirlatmaPlan.yok ? 'Planı Güncelle' : 'Kaydet')}
                  </button>
                  {hatirlatmaPlan && !hatirlatmaPlan.yok && (
                    <button onClick={hatirlatmaIptal}
                      className="px-4 py-2 rounded-xl bg-blue-900/60 border border-blue-700/50 text-gray-300 hover:text-white text-sm">
                      İptal Et
                    </button>
                  )}
                  <span className="text-xs text-gray-500 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    {hatirlatmaPlan?.son_calisma
                      ? `Son çalışma: ${new Date(hatirlatmaPlan.son_calisma).toLocaleString('tr-TR')}${hatirlatmaPlan?.son_sonuc ? ` — ${hatirlatmaPlan.son_sonuc.gonderilen || 0} gönderim` : ''}`
                      : 'Henüz çalışmadı'}
                  </span>
                </div>

                {/* Şimdi (tek veya toplu) gönder */}
                <div className="mt-5 rounded-xl border border-blue-800/50 bg-blue-950/40 p-3.5">
                  <p className="text-[11px] uppercase tracking-wide text-gray-500 mb-2">Şimdi Gönder (tek veya toplu)</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={hatirlatmaHedef}
                      onChange={e => setHatirlatmaHedef(e.target.value)}
                      disabled={hatirlatmaGonderiyor}
                      className="bg-blue-900/40 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-xs max-w-[260px]"
                    >
                      <option value="hepsi">Tüm mükellefler ({hatirlatmaMusteriler.length})</option>
                      <option value="secili">Plan seçimi ({hatirlatmaSecili.length} mükellef)</option>
                      {hatirlatmaMusteriler.map(m => <option key={m.id} value={String(m.id)}>{m.ad}</option>)}
                    </select>
                    <select
                      value={hatirlatmaTur}
                      onChange={e => setHatirlatmaTur(e.target.value)}
                      disabled={hatirlatmaGonderiyor}
                      className="bg-blue-900/40 border border-blue-700/50 rounded-lg px-3 py-2 text-white text-xs"
                    >
                      <option value="hepsi">Vergi takvimi + Tecilli ödeme</option>
                      <option value="vergi">Sadece vergi takvimi</option>
                      <option value="tecilli">Sadece tecilli ödeme planı</option>
                    </select>
                    {hatirlatmaGonderiyor ? (
                      <button type="button" onClick={() => { hatirlatmaDurdurRef.current = true }}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600/80 hover:bg-red-600 text-white text-sm font-medium">
                        Durdur
                      </button>
                    ) : (
                      <button type="button" onClick={hatirlatmaSimdiGonder}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium">
                        <Send className="w-4 h-4" /> Şimdi Gönder
                      </button>
                    )}
                  </div>
                  {hatirlatmaIlerleme && <p className="mt-2 text-xs text-cyan-300">{hatirlatmaIlerleme}</p>}
                  <p className="mt-2 text-[11px] text-gray-500">
                    Mükellefin seçtiği kanala göre WhatsApp (VPS WhatsApp Web) veya e-posta ile gönderilir. Tek mükellef seçebilir veya tümüne gönderebilirsiniz.
                    Bu aya ait bildirilecek bir beyanı/uygun ödeme taksiti olmayan mükellefler atlanır.
                  </p>
                </div>

                {hatirlatmaMesaj && (
                  <div className={`mt-3 px-4 py-3 rounded-xl text-sm border ${hatirlatmaMesaj.ok ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-200' : 'bg-red-500/10 border-red-500/40 text-red-300'}`}>
                    {hatirlatmaMesaj.t}
                  </div>
                )}

                <div className="mt-5 rounded-xl border border-blue-800/50 bg-blue-950/40 p-3.5">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] uppercase tracking-wide text-gray-500">Bugün Gönderilen Hatırlatmalar</p>
                    <span className="text-[11px] text-gray-400">{hatirlatmaBugun.length} kayıt</span>
                  </div>
                  {hatirlatmaBugun.length === 0 ? (
                    <p className="mt-2 text-xs text-gray-500">Bugün henüz otomatik hatırlatma gönderilmedi.</p>
                  ) : (
                    <div className="mt-2 space-y-1 max-h-56 overflow-y-auto">
                      {hatirlatmaBugun.map(k => (
                        <div key={k.key} className="flex flex-wrap items-center gap-x-2 text-xs text-gray-300 bg-blue-900/20 rounded-lg px-2.5 py-1.5">
                          <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${k.tur === 'tecilli' ? 'bg-purple-500/20 text-purple-200' : k.tur === 'eimza' ? 'bg-amber-500/20 text-amber-200' : 'bg-cyan-500/20 text-cyan-200'}`}>
                            {k.tur === 'tecilli' ? 'Tecilli ödeme' : k.tur === 'eimza' ? 'e-İmza' : 'Vergi takvimi'}
                          </span>
                          <span className="font-medium text-white">{k.ad}</span>
                          <span className="text-gray-500">{k.saat}</span>
                          {k.hata
                            ? <span className="text-red-400">hata: {k.hata}</span>
                            : <span className="text-emerald-300">{(k.yapilan || []).join(' + ')}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === 'password' && (
          <div>
            <h2 className="text-lg font-semibold text-white mb-4">Sifre Degistir</h2>            
            {passwordMsg && (
              <div className="bg-green-500/20 border border-green-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-green-400" />
                <span className="text-green-300 text-sm">{passwordMsg}</span>
              </div>
            )}
            {passwordErr && (
              <div className="bg-red-500/20 border border-red-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400" />
                <span className="text-red-300 text-sm">{passwordErr}</span>
              </div>
            )}

            <form onSubmit={handlePasswordChange} className="space-y-4 max-w-md">
              <div>
                <label className="text-gray-400 text-sm block mb-1">Mevcut Sifre</label>
                <div className="relative">
                  <input type={showPasswords ? 'text' : 'password'} value={currentPassword} onChange={e => setCurrentPassword(e.target.value)}
                    className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 pr-10 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500" required />
                  <button type="button" onClick={() => setShowPasswords(!showPasswords)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white">
                    {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="text-gray-400 text-sm block mb-1">Yeni Sifre</label>
                <input type={showPasswords ? 'text' : 'password'} value={newPassword} onChange={e => setNewPassword(e.target.value)}
                  className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500" 
                  placeholder="En az 6 karakter" required />
              </div>
              <div>
                <label className="text-gray-400 text-sm block mb-1">Yeni Sifre (Tekrar)</label>
                <input type={showPasswords ? 'text' : 'password'} value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)}
                  className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500" required />
                {confirmPassword && newPassword !== confirmPassword && (
                  <p className="text-red-400 text-xs mt-1">Sifreler eslesmedi</p>
                )}
              </div>
              <button type="submit" disabled={passwordLoading} className="btn-gold px-6 py-2.5 flex items-center gap-2 disabled:opacity-50">
                {passwordLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Sifreyi Degistir
              </button>
            </form>

            {/* SIFRE SIKLIGI */}
            <div className="mt-8 pt-6 border-t border-blue-800/30">
              <h2 className="text-lg font-semibold text-white mb-2">Sifre Degistirme Sikligi</h2>
              <p className="text-gray-400 text-sm mb-4">Belirli araliklarla sifre degistirme zorunlulugu ayarlayin.</p>

              {intervalMsg && (
                <div className="bg-green-500/20 border border-green-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                  <CheckCircle className="w-4 h-4 text-green-400" />
                  <span className="text-green-300 text-sm">{intervalMsg}</span>
                </div>
              )}

              <div className="max-w-md space-y-4">
                <div>
                  <label className="text-gray-400 text-sm block mb-1">Sifre Degistirme Periyodu</label>
                  <select value={passwordInterval} onChange={e => setPasswordInterval(e.target.value)}
                    className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white focus:outline-none focus:border-yellow-500">
                    <option value="3ay">3 Ay</option>
                    <option value="6ay">6 Ay</option>
                    <option value="never">Hicbir Zaman</option>
                  </select>
                </div>
                <button onClick={handleIntervalSave} disabled={intervalLoading} className="btn-gold px-6 py-2.5 flex items-center gap-2 disabled:opacity-50">
                  {intervalLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Kaydet
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ILETISIM AYARLARI */}
        {activeTab === 'communication' && (
          <div>
            <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
              <MessageCircle className="w-5 h-5 text-yellow-400" />
              Iletisim Ayarlari
            </h2>
            <p className="text-gray-400 text-sm mb-6">WhatsApp ve Mail gonderim ayarlarini buradan yonetin.</p>

            {commMsg && (
              <div className="bg-green-500/20 border border-green-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-green-400" />
                <span className="text-green-300 text-sm">{commMsg}</span>
              </div>
            )}
            {commErr && (
              <div className="bg-red-500/20 border border-red-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400" />
                <span className="text-red-300 text-sm">{commErr}</span>
              </div>
            )}

            <div className="space-y-6">
              {/* WhatsApp */}
              <div className="bg-blue-900/20 rounded-xl p-4 border border-blue-700/30">
                <h3 className="text-white font-medium mb-4 flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-green-400" />
                  WhatsApp Gonderim Ayarlari
                </h3>

                <div className="mb-5">
                  <label className="text-gray-400 text-sm block mb-2">WhatsApp Gonderim Kanali</label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-all ${
                      commSettings.whatsapp_channel === 'api'
                        ? 'bg-green-500/10 border-green-500/40 text-green-300'
                        : 'bg-blue-900/20 border-blue-700/40 text-gray-400'
                    }`}>
                      <input
                        type="radio"
                        name="whatsapp_channel"
                        value="api"
                        checked={commSettings.whatsapp_channel === 'api'}
                        onChange={e => setCommSettings({ ...commSettings, whatsapp_channel: e.target.value })}
                        className="mt-1 w-4 h-4 text-green-500 border-blue-700/50 bg-blue-900/30 focus:ring-green-500"
                      />
                      <div>
                        <span className="text-sm font-medium">WhatsApp Business API</span>
                        <p className="text-xs mt-1 opacity-80">Dosyalar mesaja ekinde gonderilir. Phone Number ID ve Access Token gerekir.</p>
                      </div>
                    </label>

                    <label className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-all ${
                      commSettings.whatsapp_channel === 'web'
                        ? 'bg-green-500/10 border-green-500/40 text-green-300'
                        : 'bg-blue-900/20 border-blue-700/40 text-gray-400'
                    }`}>
                      <input
                        type="radio"
                        name="whatsapp_channel"
                        value="web"
                        checked={commSettings.whatsapp_channel === 'web'}
                        onChange={e => setCommSettings({ ...commSettings, whatsapp_channel: e.target.value })}
                        className="mt-1 w-4 h-4 text-green-500 border-blue-700/50 bg-blue-900/30 focus:ring-green-500"
                      />
                      <div>
                        <span className="text-sm font-medium">Web.WhatsApp</span>
                        <p className="text-xs mt-1 opacity-80">Kullanici telefonundaki WhatsApp uzerinden gonderilir. Dosyalar link olarak gonderilir.</p>
                      </div>
                    </label>

                    <label className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-all ${
                      commSettings.whatsapp_channel === 'masaustu'
                        ? 'bg-green-500/10 border-green-500/40 text-green-300'
                        : 'bg-blue-900/20 border-blue-700/40 text-gray-400'
                    }`}>
                      <input
                        type="radio"
                        name="whatsapp_channel"
                        value="masaustu"
                        checked={commSettings.whatsapp_channel === 'masaustu'}
                        onChange={e => setCommSettings({ ...commSettings, whatsapp_channel: e.target.value })}
                        className="mt-1 w-4 h-4 text-green-500 border-blue-700/50 bg-blue-900/30 focus:ring-green-500"
                      />
                      <div>
                        <span className="text-sm font-medium">Windows Uygulaması</span>
                        <p className="text-xs mt-1 opacity-80">Bilgisayardaki WhatsApp masaüstü programından otomatik gonderilir (yardımcı program 2.7.172 ve üzeri). Dosyalar link olarak gider.</p>
                      </div>
                    </label>
                  </div>
                </div>

                {commSettings.whatsapp_channel !== 'web' && commSettings.whatsapp_channel !== 'masaustu' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-gray-400 text-sm block mb-1">Phone Number ID</label>
                    <input
                      type="text"
                      value={commSettings.whatsapp_phone_number_id}
                      onChange={e => setCommSettings({ ...commSettings, whatsapp_phone_number_id: e.target.value })}
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                      placeholder="Orn: 123456789012345"
                    />
                  </div>
                  <div>
                    <label className="text-gray-400 text-sm block mb-1">Access Token</label>
                    <div className="relative">
                      <input
                        type={showToken ? 'text' : 'password'}
                        value={commSettings.whatsapp_access_token}
                        onChange={e => setCommSettings({ ...commSettings, whatsapp_access_token: e.target.value })}
                        className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 pr-10 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                        placeholder="EAA..."
                      />
                      <button
                        type="button"
                        onClick={() => setShowToken(!showToken)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white"
                      >
                        {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="text-gray-400 text-sm block mb-1">Template Name</label>
                    <input
                      type="text"
                      value={commSettings.whatsapp_template_name}
                      onChange={e => setCommSettings({ ...commSettings, whatsapp_template_name: e.target.value })}
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                      placeholder="beyanname_bildirim"
                    />
                  </div>
                </div>
                )}

                {commSettings.whatsapp_channel === 'web' && (
                  <div className="space-y-4">
                    <div>
                      <label className="text-gray-400 text-sm block mb-2">Gönderim Makinesi</label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <label className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-all ${
                          (commSettings.whatsapp_web_kaynak || 'vps') === 'vps'
                            ? 'bg-green-500/10 border-green-500/40 text-green-300'
                            : 'bg-blue-900/20 border-blue-700/40 text-gray-400'
                        }`}>
                          <input
                            type="radio"
                            name="whatsapp_web_kaynak"
                            value="vps"
                            checked={(commSettings.whatsapp_web_kaynak || 'vps') === 'vps'}
                            onChange={e => setCommSettings({ ...commSettings, whatsapp_web_kaynak: e.target.value })}
                            className="mt-1 w-4 h-4 text-green-500 border-blue-700/50 bg-blue-900/30 focus:ring-green-500"
                          />
                          <div>
                            <span className="text-sm font-medium">Sunucu (VPS)</span>
                            <p className="text-xs mt-1 opacity-80">İstanbul sunucusundaki yardımcı gönderir. Ofis bilgisayarı kapalı olsa da çalışır; otomatik gönderim için gerekli.</p>
                          </div>
                        </label>

                        <label className={`flex items-start gap-3 p-4 rounded-xl border cursor-pointer transition-all ${
                          commSettings.whatsapp_web_kaynak === 'yerel'
                            ? 'bg-green-500/10 border-green-500/40 text-green-300'
                            : 'bg-blue-900/20 border-blue-700/40 text-gray-400'
                        }`}>
                          <input
                            type="radio"
                            name="whatsapp_web_kaynak"
                            value="yerel"
                            checked={commSettings.whatsapp_web_kaynak === 'yerel'}
                            onChange={e => setCommSettings({ ...commSettings, whatsapp_web_kaynak: e.target.value })}
                            className="mt-1 w-4 h-4 text-green-500 border-blue-700/50 bg-blue-900/30 focus:ring-green-500"
                          />
                          <div>
                            <span className="text-sm font-medium">Bu Bilgisayar (Yerel)</span>
                            <p className="text-xs mt-1 opacity-80">Bu bilgisayardaki yardımcı program gönderir. Yardımcı programın açık olması gerekir.</p>
                          </div>
                        </label>
                      </div>
                    </div>

                    <div className="bg-blue-950/40 border border-blue-700/30 rounded-xl p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                        <div>
                          <p className="text-sm font-medium text-white">WhatsApp Bağlantısı</p>
                          <p className="text-xs text-gray-400 mt-0.5">
                            {(commSettings.whatsapp_web_kaynak || 'vps') === 'vps'
                              ? 'Sunucudaki WhatsApp oturumunu bir kez QR ile bağlayın.'
                              : 'Bu bilgisayardaki WhatsApp oturumunu bir kez QR ile bağlayın.'}
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              setWaQrDurum('kontrol')
                              const { whatsappWebDurum } = await import('../services/whatsappService')
                              const r = await whatsappWebDurum({ kaynak: commSettings.whatsapp_web_kaynak || 'vps' })
                              setWaQrDurum(r.ok ? (r.girisVar ? 'bagli' : 'bagli-degil') : 'hata')
                              setWaQrHata(r.ok ? (r.not || '') : (r.hata || ''))
                            }}
                            className="px-3 py-2 rounded-lg bg-blue-600/20 border border-blue-500/40 text-blue-300 text-xs font-medium hover:bg-blue-600/30"
                          >
                            Durum Kontrol
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setWaQrDurum('qr-yukleniyor')
                              setWaQrGoruntu('')
                              const { whatsappWebDurum } = await import('../services/whatsappService')
                              const r = await whatsappWebDurum({ kaynak: commSettings.whatsapp_web_kaynak || 'vps', qr: true })
                              if (!r.ok) { setWaQrDurum('hata'); setWaQrHata(r.hata || ''); return }
                              if (r.girisVar) { setWaQrDurum('bagli'); setWaQrHata(r.not || ''); return }
                              setWaQrGoruntu(r.goruntu || '')
                              setWaQrDurum('qr-hazir')
                              setWaQrHata(r.not || '')
                            }}
                            className="px-3 py-2 rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 text-xs font-medium hover:bg-emerald-600/30"
                          >
                            QR Kodu Göster
                          </button>
                        </div>
                      </div>

                      {waQrDurum === 'kontrol' && <p className="text-xs text-gray-400">Kontrol ediliyor…</p>}
                      {waQrDurum === 'qr-yukleniyor' && <p className="text-xs text-gray-400">QR hazırlanıyor, 30-60 sn sürebilir…</p>}
                      {waQrDurum === 'bagli' && (
                        <p className="text-xs text-emerald-400 flex items-center gap-1.5">
                          <CheckCircle className="w-3.5 h-3.5" /> WhatsApp bağlı — gönderimler otomatik yapılacak.
                        </p>
                      )}
                      {waQrDurum === 'bagli-degil' && (
                        <p className="text-xs text-amber-400">WhatsApp bağlı değil. “QR Kodu Göster”e basıp telefondan okutun.</p>
                      )}
                      {waQrDurum === 'hata' && (
                        <p className="text-xs text-red-400">Bağlantı kurulamadı: {waQrHata}</p>
                      )}
                      {waQrDurum === 'qr-hazir' && waQrGoruntu && (
                        <div className="text-center">
                          <img src={waQrGoruntu} alt="WhatsApp QR" className="mx-auto rounded-lg bg-white p-2" style={{ maxWidth: 260 }} />
                          <p className="text-xs text-gray-400 mt-2">WhatsApp → Bağlı cihazlar → Cihaz bağla ile okutun.</p>
                        </div>
                      )}
                      {waQrDurum === 'qr-hazir' && !waQrGoruntu && (
                        <p className="text-xs text-amber-400">{waQrHata || 'QR henüz hazır değil, tekrar deneyin.'}</p>
                      )}
                    </div>

                    <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-3 text-yellow-300 text-xs">
                      Web.WhatsApp seciliyken telefon numarasi gerekmez; gonderim esnasinda yeni sekmede hazir mesaj acilir ve dosya linkleri mesaja eklenir.
                    </div>
                  </div>
                )}

                {commSettings.whatsapp_channel === 'masaustu' && (
                  <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-3 text-yellow-300 text-xs">
                    Windows Uygulaması seciliyken gonderim bilgisayardaki WhatsApp masaüstü programından otomatik yapılır: mesaj hazırlanır, uygulama açılır ve ENTER otomatik basılır (yardımcı program 2.7.172+ çalışmalı). Uygulama açılmazsa WhatsApp Web yedegi devreye girer.
                  </div>
                )}
              </div>

              {/* SMTP / Natro Mail */}
              <div className="bg-blue-900/20 rounded-xl p-4 border border-blue-700/30">
                <h3 className="text-white font-medium mb-4 flex items-center gap-2">
                  <Mail className="w-4 h-4 text-blue-400" />
                  SMTP Mail Ayarlari (Natro vb.)
                </h3>
                <p className="text-gray-400 text-xs mb-4">Kendi mail sunucunuz uzerinden gonderim yapmak icin SMTP bilgilerinizi girin.</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-gray-400 text-sm block mb-1">SMTP Host</label>
                    <input
                      type="text"
                      value={commSettings.smtp_host}
                      onChange={e => setCommSettings({ ...commSettings, smtp_host: e.target.value })}
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                      placeholder="Orn: mail.mubiserp.com.tr"
                    />
                  </div>
                  <div>
                    <label className="text-gray-400 text-sm block mb-1">SMTP Port</label>
                    <input
                      type="number"
                      value={commSettings.smtp_port}
                      onChange={e => setCommSettings({ ...commSettings, smtp_port: e.target.value })}
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                      placeholder="587"
                    />
                  </div>
                  <div>
                    <label className="text-gray-400 text-sm block mb-1">SMTP Kullanici Adi</label>
                    <input
                      type="text"
                      value={commSettings.smtp_user}
                      onChange={e => setCommSettings({ ...commSettings, smtp_user: e.target.value })}
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                      placeholder="info@mubiserp.com.tr"
                    />
                  </div>
                  <div>
                    <label className="text-gray-400 text-sm block mb-1">SMTP Sifre</label>
                    <div className="relative">
                      <input
                        type={showSmtpPass ? 'text' : 'password'}
                        value={commSettings.smtp_pass}
                        onChange={e => setCommSettings({ ...commSettings, smtp_pass: e.target.value })}
                        className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 pr-10 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                        placeholder="Mail hesabi sifresi"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSmtpPass(!showSmtpPass)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white"
                      >
                        {showSmtpPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="text-gray-400 text-sm block mb-1">Gonderen Adres (From)</label>
                    <input
                      type="email"
                      value={commSettings.smtp_from}
                      onChange={e => setCommSettings({ ...commSettings, smtp_from: e.target.value })}
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                      placeholder="info@mubiserp.com.tr"
                    />
                  </div>
                  <div className="flex items-end">
                    <label className="flex items-center gap-2 text-gray-300 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={commSettings.smtp_secure === 'true'}
                        onChange={e => setCommSettings({ ...commSettings, smtp_secure: e.target.checked ? 'true' : 'false' })}
                        className="w-4 h-4 rounded border-blue-700/50 bg-blue-900/30 text-yellow-500 focus:ring-yellow-500"
                      />
                      SSL/TLS kullan (465 icin isaretli, 587 icin bos)
                    </label>
                  </div>
                  <div>
                    <label className="text-gray-400 text-sm block mb-1">Ödeme Hatırlatması (kaç gün önce)</label>
                    <input
                      type="number"
                      min="0"
                      max="30"
                      value={commSettings.odeme_hatirlatma_gun}
                      onChange={e => setCommSettings({ ...commSettings, odeme_hatirlatma_gun: e.target.value })}
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                      placeholder="5"
                    />
                    <p className="text-gray-500 text-xs mt-1">Son ödeme tarihinden bu kadar gün önce müşteriye WhatsApp/e-posta hatırlatması gider. Her dönem için bir kez gönderilir.</p>
                  </div>
                  <div>
                    <label className="text-gray-400 text-sm block mb-1">Beyan Hatırlatması (kaç gün önce)</label>
                    <input
                      type="number"
                      min="0"
                      max="30"
                      value={commSettings.beyan_hatirlatma_gun}
                      onChange={e => setCommSettings({ ...commSettings, beyan_hatirlatma_gun: e.target.value })}
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                      placeholder="3"
                    />
                    <p className="text-gray-500 text-xs mt-1">Beyanname son gününden bu kadar gün önce henüz verilmemiş beyanlar için müşteriye WhatsApp/e-posta hatırlatması gider. Her beyan için bir kez gönderilir.</p>
                  </div>
                </div>
              </div>

              <button onClick={handleCommSave} disabled={commLoading} className="btn-gold px-6 py-2.5 flex items-center gap-2 disabled:opacity-50">
                {commLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Iletisim Ayarlarini Kaydet
              </button>
            </div>
          </div>
        )}

        {/* BANKA BILGILERI */}
        {activeTab === 'bank' && adminMi && (
          <div>
            <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
              <Building2 className="w-5 h-5 text-yellow-400" />
              Banka Bilgileri
            </h2>
            <p className="text-gray-400 text-sm mb-6">
              Musteri portalinda EFT/Havale ile odeme bolumunde gorunecek muhasebe banka hesap bilgileri.
            </p>

            {bankInfoMsg && (
              <div className="bg-green-500/20 border border-green-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-green-400" />
                <span className="text-green-300 text-sm">{bankInfoMsg}</span>
              </div>
            )}
            {bankInfoErr && (
              <div className="bg-red-500/20 border border-red-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400" />
                <span className="text-red-300 text-sm">{bankInfoErr}</span>
              </div>
            )}

            <div className="bg-blue-900/20 rounded-xl p-6 border border-blue-700/30">
              <h3 className="text-white font-medium mb-4 flex items-center gap-2">
                <Building2 className="w-4 h-4 text-yellow-400" />
                EFT / Havale Hesap Bilgileri
              </h3>
              <p className="text-gray-400 text-xs mb-4">
                Birden fazla hesap ekleyebilirsiniz. Müşteri portalında tüm hesaplar listelenir ve müşteri istediğini tek tuşla kopyalayabilir.
              </p>

              <div className="space-y-4 mb-4">
                {bankalar.map((hesap, index) => (
                  <div key={index} className="rounded-xl border border-blue-700/40 bg-blue-950/40 p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-sm font-medium text-yellow-400">{index + 1}. Hesap</span>
                      <button
                        type="button"
                        onClick={() => setBankalar(prev => prev.filter((_, i) => i !== index))}
                        disabled={bankalar.length === 1}
                        className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1 text-xs text-red-300 hover:bg-red-500/20 disabled:opacity-40"
                      >
                        Hesabı Sil
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      <div>
                        <label className="text-gray-400 text-sm block mb-1">Banka Adı</label>
                        <input
                          type="text"
                          value={hesap.banka || ''}
                          onChange={e => bankaGuncelle(index, 'banka', e.target.value)}
                          className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                          placeholder="Örn: Garanti Bankası"
                        />
                      </div>
                      <div>
                        <label className="text-gray-400 text-sm block mb-1">Hesap Sahibi</label>
                        <input
                          type="text"
                          value={hesap.hesapSahibi || ''}
                          onChange={e => bankaGuncelle(index, 'hesapSahibi', e.target.value)}
                          className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                          placeholder="Örn: Ad Soyad"
                        />
                      </div>
                      <div>
                        <label className="text-gray-400 text-sm block mb-1">IBAN</label>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={hesap.iban || ''}
                            onChange={e => bankaGuncelle(index, 'iban', e.target.value)}
                            className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                            placeholder="TR00 0000 0000 0000 0000 0000 00"
                          />
                          <button
                            type="button"
                            onClick={() => bankaKopyala(index, hesap.iban)}
                            className={`flex-shrink-0 rounded-lg px-3 py-2.5 text-xs font-medium ${ibanKopyalandi === index ? 'bg-green-500/20 text-green-400' : 'bg-blue-500/20 text-blue-300 hover:bg-blue-500/30'}`}
                            title="IBAN'ı kopyala"
                          >
                            {ibanKopyalandi === index ? 'Kopyalandı!' : 'Kopyala'}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setBankalar(prev => [...prev, { banka: '', hesapSahibi: '', iban: '' }])}
                  className="rounded-xl border border-yellow-500/40 bg-yellow-500/10 px-4 py-2.5 text-sm font-medium text-yellow-300 hover:bg-yellow-500/20"
                >
                  + Hesap Ekle
                </button>
                <button onClick={handleBankInfoSave} disabled={bankInfoLoading} className="btn-gold px-6 py-2.5 flex items-center gap-2 disabled:opacity-50">
                  {bankInfoLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Banka Bilgilerini Kaydet
                </button>
              </div>
            </div>
          </div>
        )}

        {/* LUCA BAGLANTI */}
        {activeTab === 'luca' && adminMi && (
          <div>
            <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
              <Link2 className="w-5 h-5 text-yellow-400" />
              Luca Bağlantı Merkezi
            </h2>
            <p className="text-gray-400 text-sm mb-6">
              Musterilerin e-Fatura ve e-Arsiv faturalarini Luca uzerinden otomatik sorgulamak icin
              mali musavir Luca kullanici kodu ve sifrenizi girin. Bilgiler sunucuda saklanir, sorgu
              sirasında yardimci programa yalnizca islem aninda iletilir.
            </p>

            {lucaMsg && (
              <div className="bg-green-500/20 border border-green-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-green-400" />
                <span className="text-green-300 text-sm">{lucaMsg}</span>
              </div>
            )}
            {lucaErr && (
              <div className="bg-red-500/20 border border-red-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400" />
                <span className="text-red-300 text-sm">{lucaErr}</span>
              </div>
            )}

            <div className="bg-blue-900/20 rounded-xl p-6 border border-blue-700/30">
              <h3 className="text-white font-medium mb-4 flex items-center gap-2">
                <Link2 className="w-4 h-4 text-yellow-400" />
                Luca Giris Bilgileri
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                <div>
                  <label className="text-gray-400 text-sm block mb-1">Luca Uye Numarasi</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={lucaEdit.member || ''}
                    onChange={e => setLucaEdit(p => ({ ...p, member: e.target.value }))}
                    className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                    placeholder="Orn: 1309879"
                  />
                </div>
                <div>
                  <label className="text-gray-400 text-sm block mb-1">Luca Kullanici Adi</label>
                  <input
                    type="text"
                    value={lucaEdit.username || ''}
                    onChange={e => setLucaEdit(p => ({ ...p, username: e.target.value }))}
                    className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                    placeholder="Luca kullanici adi"
                  />
                </div>
                <div>
                  <label className="text-gray-400 text-sm block mb-1">Luca Parola</label>
                  <div className="relative">
                    <input
                      type={showLucaPass ? 'text' : 'password'}
                      value={lucaEdit.password || ''}
                      onChange={e => setLucaEdit(p => ({ ...p, password: e.target.value }))}
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 pr-10 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                      placeholder="Luca parolasi"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLucaPass(!showLucaPass)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white"
                    >
                      {showLucaPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>
              {lucaInfo.username && (
                <p className="text-gray-500 text-xs mb-2">Kayitli: Uye No {lucaInfo.member || '-'} / {lucaInfo.username}</p>
              )}
              <p className="text-gray-500 text-xs mb-4">
                Uye Numarasi, Luca giris ekranindaki <strong>Musteri No</strong> ile aynidir.
                Luca "Musteri No, Kullanici Adi veya Parola hatalidir" diyorsa bu uc bilgiyi
                <a href="https://agiris.luca.com.tr/LUCASSO/giris.erp" target="_blank" rel="noreferrer" className="text-yellow-400 hover:underline"> Luca giris ekraninda </a>
                elle deneyip dogrulugunu kontrol edin.
              </p>
              <button onClick={handleLucaSave} disabled={lucaLoading} className="btn-gold px-6 py-2.5 flex items-center gap-2 disabled:opacity-50">
                {lucaLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Luca Bilgilerini Kaydet
              </button>
              <button onClick={handleAdminAc} disabled={lucaLoading} title="MUBiS yardimci programi bu bilgisayarda Luca entegrasyonunu (fatura sorgulama + masaustu kisayolu) acar" className="border border-yellow-400/40 text-yellow-300 px-6 py-2.5 rounded-xl flex items-center gap-2 hover:bg-yellow-400/10 disabled:opacity-50">
                <Link2 className="w-4 h-4" />
                Bu Bilgisayarda Luca'yi Ac
              </button>
              <p className="text-gray-500 text-xs mt-2">
                "Bu Bilgisayarda Luca'yi Ac" duymesini kullanmak yerine elle
                <a href="http://127.0.0.1:8765/admin-mod" target="_blank" rel="noreferrer" className="text-yellow-400 hover:underline"> http://127.0.0.1:8765/admin-mod </a>
                adresini de ziyaret edebilirsiniz (yedek yol).
              </p>
            </div>
          </div>
        )}

        {/* CARI BILGI SORGULAMA (VKN/TCKN -> unvan, adres, vergi dairesi) */}
        {activeTab === 'cari-sorgu' && adminMi && (
          <div>
            <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
              <Search className="w-5 h-5 text-yellow-400" />
              Cari Bilgi Sorgulama Ayarları
            </h2>
            <p className="text-gray-400 text-sm mb-6">
              VKN / TCKN girildiğinde unvan, ad-soyad, adres ve vergi dairesi bilgilerini otomatik getirmek için
              kullanılır. Sorgular Cari Bilgi Sorgulama ekranında, müşteri kartında, fatura kesiminde ve fatura
              muhasebeleştirmede kullanılabilir.
            </p>

            {cariSorguMsg && (
              <div className="bg-green-500/20 border border-green-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-green-400" />
                <span className="text-green-300 text-sm">{cariSorguMsg}</span>
              </div>
            )}
            {cariSorguErr && (
              <div className="bg-red-500/20 border border-red-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400" />
                <span className="text-red-300 text-sm">{cariSorguErr}</span>
              </div>
            )}

            <div className="bg-blue-900/20 rounded-xl p-6 border border-blue-700/30 mb-4">
              <h3 className="text-white font-medium mb-1 flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-yellow-400" />
                TÜRMOB e-Birlik Entegrasyon Anahtarı (API Key)
              </h3>
              <p className="text-gray-500 text-xs mb-4">
                e-Birlik → Entegrasyon Anahtarı bölümünden oluşturulan anahtar. Tanımlıysa cari sorguları önce TÜRMOB
                servisleri üzerinden yapılır. Anahtarı oluştururken uygulama olarak MUBİS/Diğer seçilmelidir.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="text-gray-400 text-sm block mb-1">TÜRMOB API Anahtarı</label>
                  <div className="relative">
                    <input
                      type={showCariSorguKey ? 'text' : 'password'}
                      value={cariSorguEdit.turmobKey || ''}
                      onChange={e => setCariSorguEdit(p => ({ ...p, turmobKey: e.target.value }))}
                      autoComplete="off"
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 pr-10 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                      placeholder="32 haneli entegrasyon anahtarı"
                    />
                    <button type="button" onClick={() => setShowCariSorguKey(v => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white">
                      {showCariSorguKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {cariSorguKayitli.turmobKey && <p className="text-gray-500 text-xs mt-1">Kayıtlı anahtar: ••••{String(cariSorguKayitli.turmobKey).slice(-4)}</p>}
                </div>
                <div>
                  <label className="text-gray-400 text-sm block mb-1">TÜRMOB Servis Adresi (opsiyonel)</label>
                  <input
                    type="text"
                    value={cariSorguEdit.turmobUrl || ''}
                    onChange={e => setCariSorguEdit(p => ({ ...p, turmobUrl: e.target.value }))}
                    className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                    placeholder="TÜRMOB'un bildirdiği servis uç noktası"
                  />
                  <p className="text-gray-500 text-xs mt-1">Boşsa sunucudaki TURMOB_API_URL ortam değişkeni kullanılır.</p>
                </div>
              </div>
            </div>

            <div className="bg-blue-900/20 rounded-xl p-6 border border-blue-700/30 mb-4">
              <h3 className="text-white font-medium mb-1 flex items-center gap-2">
                <Landmark className="w-4 h-4 text-yellow-400" />
                Noterler Birliği (TNB) SMMM Şifresi
              </h3>
              <p className="text-gray-500 text-xs mb-4">
                LUCA’nın “Cari Adres Sorgulama” özelliğinde kullandığı mali müşavir Noterler Birliği şifresi. TNB ile
                resmi entegrasyon onayı alındığında sorgularda kullanılır; şifre sunucuda ofis ayarlarında saklanır.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="text-gray-400 text-sm block mb-1">Noterler Birliği Şifresi</label>
                  <div className="relative">
                    <input
                      type={showCariSorguTnb ? 'text' : 'password'}
                      value={cariSorguEdit.tnbSifre || ''}
                      onChange={e => setCariSorguEdit(p => ({ ...p, tnbSifre: e.target.value }))}
                      autoComplete="off"
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 pr-10 text-white placeholder-gray-500 focus:outline-none focus:border-yellow-500"
                      placeholder="TNB SMMM şifresi"
                    />
                    <button type="button" onClick={() => setShowCariSorguTnb(v => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white">
                      {showCariSorguTnb ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {cariSorguKayitli.tnbSifre && <p className="text-gray-500 text-xs mt-1">Kayıtlı (gizli)</p>}
                </div>
              </div>
            </div>

            <div className="bg-blue-900/10 rounded-xl p-4 border border-blue-700/20 text-xs text-gray-400 mb-4">
              TÜRMOB anahtarı tanımlı değilse veya sonuç gelmezse sorgular <strong>GİB e-Arşiv sicil servisi</strong> ile
              yapılır; bu servis için <strong>GİB Bağlantı</strong> sekmesindeki yönetici kullanıcı kodu/parola (veya müşteri
              kartındaki Dijital Vergi Dairesi bilgileri) kullanılır.
            </div>

            <button onClick={handleCariSorguSave} disabled={cariSorguLoading} className="btn-gold px-6 py-2.5 flex items-center gap-2 disabled:opacity-50">
              {cariSorguLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Cari Sorgulama Bilgilerini Kaydet
            </button>
          </div>
        )}

        {/* GIB BAGLANTI (admin vergi dairesi hesabi) */}
        {/* KAYIT KLASORLERI — indirilen beyanname ve faturalarin G: yollari */}
        {activeTab === 'kayit-klasorleri' && adminMi && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <FolderTree className="w-5 h-5 text-cyan-400" />
              <h3 className="text-lg font-semibold text-white">Kayıt Klasörleri</h3>
            </div>
            <p className="text-sm text-gray-400">
              Yardımcı programın indirdiği belgeler bu klasörlere kaydedilir. Her kullanıcı kendi bilgisayarındaki yol­lara göre ayarlayabilir. Klasör yoksa otomatik oluşturulur.
            </p>

            {klasorMsg && <div className="p-3 rounded-lg bg-green-500/10 border border-green-500/30 text-green-300 text-sm">{klasorMsg}</div>}
            {klasorErr && <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-sm">{klasorErr}</div>}

            <div className="grid gap-4">
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">Beyanname Klasörü</label>
                <input
                  type="text"
                  value={klasorEdit.beyanname}
                  onChange={(e) => setKlasorEdit(v => ({ ...v, beyanname: e.target.value }))}
                  placeholder="G:\Drive'ım\BEYANNAME"
                  className="w-full px-3 py-2 rounded-lg bg-gray-800/80 border border-gray-600 text-white text-sm focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
                />
                <p className="text-xs text-gray-500 mt-1">Onaylanan beyanname + tahakkuk PDF'leri buradaki müşteri/tür/yıl/ay klasörlerine kaydedilir.</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">Fatura — Gelen (Alış) Klasörü</label>
                <input
                  type="text"
                  value={klasorEdit.gelen}
                  onChange={(e) => setKlasorEdit(v => ({ ...v, gelen: e.target.value }))}
                  placeholder="G:\Drive'ım\EDEFTER"
                  className="w-full px-3 py-2 rounded-lg bg-gray-800/80 border border-gray-600 text-white text-sm focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
                />
                <p className="text-xs text-gray-500 mt-1">Luca'dan indirilen alış (gelen) faturaları buraya kaydedilir.</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">Fatura — Giden (Satış) Klasörü</label>
                <input
                  type="text"
                  value={klasorEdit.giden}
                  onChange={(e) => setKlasorEdit(v => ({ ...v, giden: e.target.value }))}
                  placeholder="G:\Drive'ım\EDEFTER"
                  className="w-full px-3 py-2 rounded-lg bg-gray-800/80 border border-gray-600 text-white text-sm focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
                />
                <p className="text-xs text-gray-500 mt-1">Luca'dan indirilen satış (giden) faturaları buraya kaydedilir.</p>
              </div>
            </div>

            <button
              onClick={handleKlasorSave}
              disabled={klasorLoading}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-medium transition-colors"
            >
              {klasorLoading ? 'Kaydediliyor...' : 'Klasör Ayarlarını Kaydet'}
            </button>
          </div>
        )}

        {(activeTab === 'gib' || activeTab === 'depolama') && adminMi && (
          <div>
            {activeTab === 'gib' && (<>
            <h2 className="text-lg font-semibold text-white mb-2 flex items-center gap-2">
              <Landmark className="w-5 h-5 text-yellow-400" />
              GİB Bağlantı Merkezi
            </h2>
            <p className="text-gray-400 text-sm mb-4">
              Beyanname ve tahakkuklar, beyan onay otomasyonu ile <strong>bu admin vergi dairesi hesabıyla</strong> GİB'den
              (dijital.gib.gov.tr) otomatik indirilir. Müşterilerin beyanları bu hesap üzerinden tek tek aranır
              (VKN / TCKN ile). Bilgiler sunucuda saklanır.
            </p>

            {gibMsg && (
              <div className="bg-green-500/20 border border-green-500/50 rounded-xl p-3 mb-4">
                <span className="text-green-300 text-sm">{gibMsg}</span>
              </div>
            )}
            {gibErr && (
              <div className="bg-red-500/20 border border-red-500/50 rounded-xl p-3 mb-4">
                <span className="text-red-300 text-sm">{gibErr}</span>
              </div>
            )}

            <div className="bg-blue-900/20 border border-blue-700/30 rounded-xl p-5 mb-4 max-w-lg">
              <h3 className="text-white font-medium mb-3">Admin Vergi Dairesi Giriş Bilgileri</h3>
              <div className="space-y-3">
                <div>
                  <label className="text-gray-400 text-sm block mb-1">VD Kullanıcı Kodu</label>
                  <input
                    type="text"
                    value={gibEdit.kullanici || ''}
                    onChange={e => setGibEdit(p => ({ ...p, kullanici: e.target.value }))}
                    placeholder="İnternet vergi dairesi kullanıcı kodu"
                    className="w-full px-4 py-2.5 bg-blue-900/40 border border-blue-700/40 rounded-xl text-white text-sm focus:outline-none focus:border-yellow-500/50"
                  />
                </div>
                <div>
                  <label className="text-gray-400 text-sm block mb-1">VD Şifresi</label>
                  <div className="relative">
                    <input
                      type={showGibPass ? 'text' : 'password'}
                      value={gibEdit.parola || ''}
                      onChange={e => setGibEdit(p => ({ ...p, parola: e.target.value }))}
                      placeholder="İnternet vergi dairesi şifresi"
                      className="w-full px-4 py-2.5 pr-11 bg-blue-900/40 border border-blue-700/40 rounded-xl text-white text-sm focus:outline-none focus:border-yellow-500/50"
                    />
                    <button type="button" onClick={() => setShowGibPass(!showGibPass)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white">
                      {showGibPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>
              {gibInfo.kullanici && (
                <p className="text-gray-500 text-xs mt-2">Kayıtlı kullanıcı kodu: {gibInfo.kullanici}</p>
              )}
              <p className="text-gray-500 text-xs mt-2">
                Bu bilgiler <strong>admin</strong> hesabıdır: tüm müşteri beyanları tek bu hesap üzerinden indirilir.
                Müşterilerin kendi VD bilgileri girilse bile otomasyonda admin hesabı kullanılır.
              </p>
              <button onClick={handleGibSave} disabled={gibLoading} className="btn-gold px-6 py-2.5 mt-4 flex items-center gap-2 disabled:opacity-50">
                {gibLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                GİB Bilgilerini Kaydet
              </button>
            </div>

            </>)}

            {activeTab === 'depolama' && (
            <div className="bg-blue-900/20 border border-blue-700/30 rounded-xl p-5 mb-4 max-w-2xl">
              <h3 className="text-white font-medium mb-2 flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-cyan-300" />
                Google Drive — Belge Depolama
              </h3>
              <p className="text-gray-400 text-xs mb-3">
                Müşteri belgeleri (beyanname, tahakkuk, fatura, e-Defter, Z raporu, gider fişi) Google Drive'da saklanır.
                Supabase'de yalnızca dosya kimliği, adı ve yolu tutulur. Klasör düzeni:
                <span className="text-cyan-300"> MUBIS ERP / Müşteri / Yıl / Ay / GELEN|GIDEN</span>.
              </p>

              <div className="flex flex-wrap items-center gap-2 mb-3">
                <span className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                  driveDurum?.bagli
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-red-500/15 border-red-500/40 text-red-300'
                }`}>
                  {driveYukleniyor ? 'Kontrol ediliyor…' : driveDurum?.bagli ? 'Bağlı' : 'Bağlı değil'}
                </span>
                {driveDurum?.kaynak && driveDurum.kaynak !== 'yok' && (
                  <span className="text-[11px] text-gray-500">kaynak: {driveDurum.kaynak}</span>
                )}
              </div>

              {driveMsg && (
                <div className="bg-green-500/20 border border-green-500/50 rounded-xl p-2.5 mb-3">
                  <span className="text-green-300 text-xs">{driveMsg}</span>
                </div>
              )}
              {driveErr && (
                <div className="bg-red-500/20 border border-red-500/50 rounded-xl p-2.5 mb-3">
                  <span className="text-red-300 text-xs">{driveErr}</span>
                </div>
              )}
              {!driveErr && !driveDurum?.bagli && driveDurum?.hata && (
                <div className="bg-amber-500/15 border border-amber-500/40 rounded-xl p-2.5 mb-3">
                  <span className="text-amber-200 text-xs">{driveDurum.hata}</span>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button onClick={driveBaglan} disabled={driveYukleniyor} className="px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white text-sm font-medium flex items-center gap-2">
                  <Link2 className="w-4 h-4" />
                  {driveDurum?.bagli ? 'Yeniden Yetkilendir' : 'Google Drive Bağla'}
                </button>
                <button onClick={driveTestEt} disabled={driveYukleniyor} className="px-4 py-2 rounded-lg bg-blue-900/60 border border-blue-700/50 hover:bg-blue-800/60 disabled:opacity-50 text-gray-200 text-sm flex items-center gap-2">
                  {driveYukleniyor ? <RefreshCw className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                  Bağlantıyı Test Et
                </button>
                {driveDurum?.kaynak === 'app_settings' && (
                  <button onClick={driveBağlantıyiKes} disabled={driveYukleniyor} className="px-4 py-2 rounded-lg bg-red-500/15 border border-red-500/40 text-red-300 text-sm hover:bg-red-500/25 disabled:opacity-50">
                    Bağlantıyı Kes
                  </button>
                )}
              </div>

              <p className="text-gray-500 text-[11px] mt-3">
                Bağlantı kesilse bile Drive'daki dosyalar silinmez; yalnızca MUBİS'in erişim anahtarı kaldırılır.
                Supabase Storage'daki mevcut dosyalar, Drive'a aktarılıp doğrulanmadan silinmez.
              </p>
            </div>
            )}
          </div>
        )}

        {/* ANA EKRAN ASISTANI — admin cinsiyet secimi */}
        {activeTab === 'masaustu-asistan' && adminMi && (
          <div>
            <h2 className="text-lg font-semibold text-white mb-2 flex items-center gap-2">
              <Bot className="w-5 h-5 text-yellow-400" />
              Ana Ekran Asistanı
            </h2>
            <p className="text-gray-400 text-sm mb-4">
              Admin ana ekranındaki asistan modelini seçin. Seçim anında uygulanır:
              <strong> Erkek 1 / Erkek 2</strong> ya da <strong>Kadın 1 / Kadın 2 / Kadın 3 / Kadın 4</strong> asistan ana ekranda görünür.
            </p>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-2 max-w-4xl">
              {[
                { v: 'erkek', ad: 'Erkek 1', img: '/mascot-admin-erkek.png' },
                { v: 'erkek2', ad: 'Erkek 2', img: '/mascot-admin-erkek2-v4.png' },
                { v: 'kadin', ad: 'Kadın 1', img: '/mascot-admin-kadin.png' },
                { v: 'kadin2', ad: 'Kadın 2', img: '/mascot-admin-kadin2-v2.png' },
                { v: 'kadin3', ad: 'Kadın 3', img: '/mascot-admin-kadin3-v2.png' },
                { v: 'kadin4', ad: 'Kadın 4', img: '/mascot-admin-kadin4.png' },
              ].map(s => (
                <button key={s.v} onClick={() => cinsiyetKaydet(s.v)}
                  className={`rounded-xl border p-4 transition-all ${
                    adminCinsiyet === s.v
                      ? 'bg-yellow-500/10 border-yellow-500/50 text-yellow-300'
                      : 'bg-blue-900/20 border-blue-700/30 text-gray-300 hover:border-blue-600/50'
                  }`}>
                  <img src={s.img} alt={s.ad + ' asistan'} className="h-28 mx-auto object-contain mb-2" />
                  <div className="font-medium">{s.ad}</div>
                  {adminCinsiyet === s.v && <div className="text-[11px] text-yellow-400 mt-0.5">Seçili</div>}
                </button>
              ))}
            </div>
            <p className="text-gray-500 text-xs">
              Seçim bu bilgisayarda kayıtlı tutulur; ana ekranda hemen uygulanır.
            </p>

            {/* 2.7.543: Namaz vakitleri / imsakiye ac-kapa (varsayilan kapali) */}
            <div className="mt-4 bg-blue-900/20 rounded-xl p-4 max-w-lg">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-start space-x-3">
                  <span className="text-2xl leading-none" aria-hidden="true">🕌</span>
                  <div>
                    <span className="text-gray-300 text-sm font-medium">Namaz Vakitleri / İmsakiye</span>
                    <p className="text-gray-500 text-xs mt-0.5">Açık olursa ana ekran üst bandında, saat ve hava durumunun altında yaklaşan namaz vakti gösterilir; üzerine gelince günlük tüm vakitler açılır.</p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={namazGoster}
                  onClick={() => { const yeni = !namazGoster; setNamazGoster(yeni); localStorage.setItem('admin_namaz_v1', yeni ? '1' : '0') }}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${namazGoster ? 'bg-emerald-500' : 'bg-blue-700/60'}`}
                >
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${namazGoster ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
              </div>
            </div>

            {/* 2.7.546: Web radyo ac-kapa (varsayilan kapali) */}
            <div className="mt-3 bg-blue-900/20 rounded-xl p-4 max-w-lg">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-start space-x-3">
                  <span className="text-2xl leading-none" aria-hidden="true">📻</span>
                  <div>
                    <span className="text-gray-300 text-sm font-medium">Web Radyo</span>
                    <p className="text-gray-500 text-xs mt-0.5">Açık olursa ana ekran üst bandında radyo rozeti gösterilir; tıklayınca açılır listeden yerli ve yabancı radyo istasyonları dinlenir. Favoriler ve ses ayarı kaydedilir.</p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={radyoGoster}
                  onClick={() => { const yeni = !radyoGoster; setRadyoGoster(yeni); localStorage.setItem('admin_radio_v1', yeni ? '1' : '0') }}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${radyoGoster ? 'bg-emerald-500' : 'bg-blue-700/60'}`}
                >
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${radyoGoster ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
              </div>
            </div>

            {/* 2.7.560: Doviz + Altin kurlari ac-kapa (varsayilan acik) */}
            <div className="mt-3 bg-blue-900/20 rounded-xl p-4 max-w-lg">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-start space-x-3">
                  <span className="text-2xl leading-none" aria-hidden="true">💱</span>
                  <div>
                    <span className="text-gray-300 text-sm font-medium">Döviz &amp; Altın Kurları</span>
                    <p className="text-gray-500 text-xs mt-0.5">Açık olursa ana ekranda tarih/saat kartının altında döviz ve altın fiyatları şeridi gösterilir. Döviz kurları TCMB (Merkez Bankası) günlük kurlarından, altın fiyatları (Gram, Çeyrek, Yarım, Cumhuriyet, Ons) Harem Altın canlı piyasa verisinden alınır.</p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={kurlarGoster}
                  onClick={() => { const yeni = !kurlarGoster; setKurlarGoster(yeni); localStorage.setItem('admin_kurlar_v1', yeni ? '1' : '0') }}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${kurlarGoster ? 'bg-emerald-500' : 'bg-blue-700/60'}`}
                >
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${kurlarGoster ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
              </div>
            </div>

            {/* 2.7.546: YouTube Müzik ac-kapa (varsayilan kapali) */}
            <div className="mt-3 bg-blue-900/20 rounded-xl p-4 max-w-lg">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-start space-x-3">
                  <span className="text-2xl leading-none" aria-hidden="true">▶️</span>
                  <div>
                    <span className="text-gray-300 text-sm font-medium">YouTube Müzik</span>
                    <p className="text-gray-500 text-xs mt-0.5">Açık olursa ana ekran üst bandında YouTube Müzik rozeti gösterilir; şarkı arama ve hazır listeler küçük ayrı pencerede dinlenir.</p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={ytMuzikGoster}
                  onClick={() => { const yeni = !ytMuzikGoster; setYtMuzikGoster(yeni); localStorage.setItem('admin_ytmusic_v1', yeni ? '1' : '0') }}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${ytMuzikGoster ? 'bg-emerald-500' : 'bg-blue-700/60'}`}
                >
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${ytMuzikGoster ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
              </div>
            </div>

            {/* 2.7.546: Spotify ac-kapa (varsayilan kapali) */}
            <div className="mt-3 bg-blue-900/20 rounded-xl p-4 max-w-lg">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-start space-x-3">
                  <span className="text-2xl leading-none" aria-hidden="true">🎧</span>
                  <div>
                    <span className="text-gray-300 text-sm font-medium">Spotify</span>
                    <p className="text-gray-500 text-xs mt-0.5">Açık olursa ana ekran üst bandında Spotify rozeti gösterilir; şarkı arama ve hazır listeler küçük ayrı pencerede dinlenir (Spotify üyeliği gerekir).</p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={spotifyGoster}
                  onClick={() => { const yeni = !spotifyGoster; setSpotifyGoster(yeni); localStorage.setItem('admin_spotify_v1', yeni ? '1' : '0') }}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${spotifyGoster ? 'bg-emerald-500' : 'bg-blue-700/60'}`}
                >
                  <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${spotifyGoster ? 'translate-x-6' : 'translate-x-1'}`} />
                </button>
              </div>
            </div>

            {/* 2.8.0: Sunucu yardimcisi (VPS) — bilgisayarsiz sorgu */}
            <div className="mt-6 pt-6 border-t border-blue-800/40">
              <h3 className="text-base font-semibold text-white mb-1 flex items-center gap-2">
                <Shield className="w-4 h-4 text-cyan-400" />
                Sunucu Yardımcısı (VPS)
              </h3>
              <p className="text-gray-400 text-sm mb-3">
                Sunucuda kurulu yardımcı servise bağlanın: bilgisayarınız kapalıyken de
                e-Tebligat ve fatura sorguları sunucuda çalışır. Boş bırakırsanız yerel
                yardımcı program kullanılır. Sunucu adresi ve anahtarı sistem yöneticisi tarafından yapılandırılır;
                aşağıdaki alan yalnızca sunucu modunu açar.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-3xl">
                <input
                  value={sunucuUrl}
                  onChange={e => setSunucuUrl(e.target.value)}
                  placeholder="Sunucu modunu açmak için bir ad girin"
                  className="bg-blue-950/60 border border-blue-800/60 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-blue-700"
                />
              </div>
              {sunucuMsg && <div className="mt-2 text-sm text-cyan-300">{sunucuMsg}</div>}
              <div className="flex items-center gap-3 mt-3">
                <button onClick={sunucuAyarKaydet} className="btn-gold px-6 py-2.5 rounded-xl font-medium">Kaydet</button>
                <button onClick={sunucuTestEt} className="border border-cyan-500/40 text-cyan-300 px-6 py-2.5 rounded-xl hover:bg-cyan-500/10">Bağlantıyı Test Et</button>
                <span className="text-gray-400 text-sm">
                  Durum: {sunucuAktif
                    ? <strong className="text-green-400">SUNUCU MODU AKTİF</strong>
                    : <strong className="text-gray-500">Yerel yardımcı kullanılıyor</strong>}
                </span>
              </div>
            </div>

            {/* Admin olarak calistir sabitleme */}
            <div className="mt-6 pt-6 border-t border-blue-800/40">
              <h3 className="text-base font-semibold text-white mb-1 flex items-center gap-2">
                <Shield className="w-4 h-4 text-yellow-400" />
                Yardımcı Programı Admin Olarak Ata
              </h3>
              <p className="text-gray-400 text-sm mb-3">
                Aktifken yardımcı program her açılışta <strong>Yönetici olarak çalıştırılır</strong>; güncelleme sonrası
                elle "yönetici olarak çalıştır" tanımlamanız gerekmez.
              </p>
              {adminAtaMsg && (
                <div className="bg-blue-500/20 border border-blue-500/50 rounded-xl p-3 mb-3">
                  <span className="text-blue-300 text-sm">{adminAtaMsg}</span>
                </div>
              )}
              <div className="flex items-center gap-3 flex-wrap">
                <button onClick={() => adminAtaKaydet(!adminAta)}
                  disabled={adminAta === null}
                  className={`px-6 py-2.5 rounded-xl font-medium disabled:opacity-50 ${
                    adminAta
                      ? 'bg-red-600/80 hover:bg-red-600 text-white'
                      : 'btn-gold'
                  }`}>
                  {adminAta ? 'Admin Atamayı Kaldır' : 'Admin Olarak Ata'}
                </button>
                <span className="text-gray-400 text-sm">
                  Durum: {adminAta === null
                    ? <strong className="text-gray-500">Yardımcı program kapalı</strong>
                    : adminAta
                      ? <strong className="text-green-400">ADMIN AKTİF</strong>
                      : <strong className="text-red-400">ADMIN KAPALI</strong>}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* ODEME KURULUSU SECIMI */}
        {activeTab === 'payments' && adminMi && (
          <div>
            <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-yellow-400" />
              Odeme Kurulusu
            </h2>
            <p className="text-gray-400 text-sm mb-6">
              Musterilerin kredi karti ile odeme yapacagi odeme kuruluslarini secin. Birden fazla kurulusu etkinlestirebilir, iclerinden aktif olanini belirleyebilirsiniz.
            </p>

            {commMsg && (
              <div className="bg-green-500/20 border border-green-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-green-400" />
                <span className="text-green-300 text-sm">{commMsg}</span>
              </div>
            )}
            {commErr && (
              <div className="bg-red-500/20 border border-red-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400" />
                <span className="text-red-300 text-sm">{commErr}</span>
              </div>
            )}

            <div className="space-y-6">
              {/* 1. Adim: Etkin kuruluslar */}
              <div className="bg-blue-900/20 rounded-xl p-4 border border-blue-700/30">
                <h3 className="text-white font-medium mb-1 flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-purple-400" />
                  1. Anlasilan Odeme Kuruluslari
                </h3>
                <p className="text-gray-400 text-xs mb-4">Anlastiginiz odeme kuruluslarini isaretleyin. Isaretlemediginiz takdirde online odeme kapali olur (yalnizca EFT/Havale).</p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {[
                    { id: 'paytr', label: 'PayTR', desc: 'PayTR Link API ile kredi karti odemesi' }
                  ].map(provider => {
                    const isEnabled = enabledProviders.includes(provider.id)
                    return (
                      <label
                        key={provider.id}
                        className={`cursor-pointer rounded-xl border p-4 transition-all ${
                          isEnabled
                            ? 'bg-purple-500/10 border-purple-500/50'
                            : 'bg-blue-900/20 border-blue-700/30 hover:border-blue-600/50'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <input
                            type="checkbox"
                            checked={isEnabled}
                            onChange={() => {
                              setEnabledProviders(prev => {
                                if (prev.includes(provider.id)) {
                                  return prev.filter(p => p !== provider.id)
                                }
                                return [...prev, provider.id]
                              })
                            }}
                            className="mt-1 w-4 h-4 rounded border-blue-700/50 bg-blue-900/30 text-purple-500 focus:ring-purple-500"
                          />
                          <div>
                            <p className="text-white font-medium text-sm">{provider.label}</p>
                            <p className="text-gray-400 text-xs mt-0.5">{provider.desc}</p>
                          </div>
                        </div>
                      </label>
                    )
                  })}
                </div>

                {(enabledProviders.includes('odeal') || activeProviderLocal === 'odeal') && (
                  <p className="text-yellow-300 text-xs mt-3">Eski Ödeal seçimi kayıtlı. Yeni Ödeal ödemeleri başlatılmaz; ayarları kaydettiğinizde bu seçim kaldırılır. PayTR seçili değilse müşteri portalında yalnızca EFT/Havale kullanılabilir.</p>
                )}
                <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-3 text-yellow-300 text-xs mt-4">
                  <strong>Bilgi:</strong> PayTR için sunucuda <code>PAYTR_MERCHANT_ID, PAYTR_MERCHANT_KEY, PAYTR_MERCHANT_SALT</code> tanımlı olmalıdır. Ödeme linkleri PayTR Link API ile otomatik oluşturulur (Ödeme Takip → Online Ödeme Linki).
                </div>
              </div>

              {/* 2. Adim: Aktif kurulus secimi */}
              {enabledProviders.includes('paytr') ? (
                <div className="bg-blue-900/20 rounded-xl p-4 border border-blue-700/30">
                  <h3 className="text-white font-medium mb-1 flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 text-green-400" />
                    2. Aktif Odeme Kurulusu
                  </h3>
                  <p className="text-gray-400 text-xs mb-4">Musteriler kredi karti ile odeme yaparken hangi kurulusu kullanacak? Icindeki bir tanesini secin.</p>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {enabledProviders.map(providerId => {
                      const meta = { paytr: 'PayTR', odeal: 'Odeal' }[providerId] || providerId
                      return (
                        <label
                          key={providerId}
                          className={`cursor-pointer rounded-xl border p-4 transition-all ${
                            activeProviderLocal === providerId
                              ? 'bg-green-500/10 border-green-500/50'
                              : 'bg-blue-900/20 border-blue-700/30 hover:border-blue-600/50'
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <input
                              type="radio"
                              name="active_payment_provider"
                              value={providerId}
                              checked={activeProviderLocal === providerId}
                              onChange={() => setActiveProviderLocal(providerId)}
                              className="mt-1 w-4 h-4 text-green-500 border-blue-700/50 bg-blue-900/30 focus:ring-green-500"
                            />
                            <div>
                              <p className="text-white font-medium text-sm">{meta}</p>
                              <p className="text-gray-400 text-xs mt-0.5">Musteri odemeleri bu kurulus uzerinden alinir</p>
                            </div>
                          </div>
                        </label>
                      )
                    })}
                  </div>
                </div>
              ) : (
                <div className="bg-gray-500/10 border border-gray-500/30 rounded-xl p-4 text-gray-300 text-sm">
                  Hicbir odeme kurulusu etkin degil. Musteriler yalnizca <strong>EFT/Havale</strong> ile odeme yapabilir
                  (Banka Bilgileri sekmesindeki hesap bilgileri musteride gorunur).
                </div>
              )}
            </div>

            <button onClick={handleProviderSetupSave} disabled={commLoading} className="btn-gold px-6 py-2.5 flex items-center gap-2 disabled:opacity-50 mt-6">
              {commLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Odeme Kurulusu Ayarlarini Kaydet
            </button>
          </div>
        )}

        {/* EVRAK GORUNURLUGU */}
        {activeTab === 'documents' && (
          <div>
            <h2 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
              <FolderOpen className="w-5 h-5 text-yellow-400" />
              Evrak Gorunurlugu
            </h2>
            <p className="text-gray-400 text-sm mb-6">Musteri portalinda hangi evrak turlerinin gorunecegini belirleyin.</p>

            {docPermMsg && (
              <div className="bg-green-500/20 border border-green-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-green-400" />
                <span className="text-green-300 text-sm">{docPermMsg}</span>
              </div>
            )}
            {docPermErr && (
              <div className="bg-red-500/20 border border-red-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400" />
                <span className="text-red-300 text-sm">{docPermErr}</span>
              </div>
            )}

            <div className="space-y-6">
              {/* Beyannameler */}
              <div className="bg-blue-900/20 rounded-xl p-4 border border-blue-700/30">
                <h3 className="text-white font-medium mb-3">📄 Beyannameler</h3>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  {[
                    { id: 'kdv', label: 'KDV' },
                    { id: 'kdv2', label: 'KDV2' },
                    { id: 'muhtasar', label: 'Muhtasar' },
                    { id: 'sgk', label: 'SGK' },
                    { id: 'gecici_vergi', label: 'Gecici Vergi' },
                    { id: 'kurumlar_vergi', label: 'Kurumlar Vergisi' },
                    { id: 'gelir_vergi', label: 'Gelir Vergisi' },
                    { id: 'edefter', label: 'e-Defter' },
                    { id: 'muhtasar_3aylik', label: 'Muhtasar (3 Aylik)' }
                  ].map(b => (
                    <label key={b.id} className="flex items-center space-x-2 text-sm text-gray-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!!docPermissions?.beyanname?.[b.id]}
                        onChange={() => toggleDocPermission('beyanname', b.id)}
                        className="w-4 h-4 rounded border-blue-700/50 bg-blue-900/30 text-yellow-500 focus:ring-yellow-500"
                      />
                      <span>{b.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Tahakkuklar */}
              <div className="bg-blue-900/20 rounded-xl p-4 border border-blue-700/30">
                <h3 className="text-white font-medium mb-3">💰 Tahakkuklar</h3>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  {[
                    { id: 'kdv', label: 'KDV' },
                    { id: 'kdv2', label: 'KDV2' },
                    { id: 'muhtasar', label: 'Muhtasar' },
                    { id: 'sgk', label: 'SGK' },
                    { id: 'gecici_vergi', label: 'Gecici Vergi' },
                    { id: 'kurumlar_vergi', label: 'Kurumlar Vergisi' },
                    { id: 'gelir_vergi', label: 'Gelir Vergisi' },
                    { id: 'edefter', label: 'e-Defter' },
                    { id: 'muhtasar_3aylik', label: 'Muhtasar (3 Aylik)' }
                  ].map(b => (
                    <label key={b.id} className="flex items-center space-x-2 text-sm text-gray-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!!docPermissions?.tahakkuk?.[b.id]}
                        onChange={() => toggleDocPermission('tahakkuk', b.id)}
                        className="w-4 h-4 rounded border-blue-700/50 bg-blue-900/30 text-yellow-500 focus:ring-yellow-500"
                      />
                      <span>{b.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Diger evraklar */}
              <div className="bg-blue-900/20 rounded-xl p-4 border border-blue-700/30">
                <h3 className="text-white font-medium mb-3">📁 Diger Evraklar</h3>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  {[
                    { id: 'mizan', label: 'Mizan' },
                    { id: 'sigorta_tahakkuk', label: 'Sigorta Tahakkuk' },
                    { id: 'hizmet_listesi', label: 'Hizmet Listesi' },
                    { id: 'bordro', label: 'Bordro' },
                    { id: 'gelir_beyani', label: 'Gelir Beyani' },
                    { id: 'gecici_vergi', label: 'Gecici Vergi' },
                    { id: 'vergi_levhasi', label: 'Vergi Levhasi' },
                    { id: 'mali_evraklar', label: 'Mali Evraklar' }
                  ].map(item => (
                    <label key={item.id} className="flex items-center space-x-2 text-sm text-gray-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!!docPermissions?.[item.id]}
                        onChange={() => toggleDocPermission(item.id)}
                        className="w-4 h-4 rounded border-blue-700/50 bg-blue-900/30 text-yellow-500 focus:ring-yellow-500"
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <button onClick={handleDocPermissionSave} disabled={docPermLoading} className="btn-gold px-6 py-2.5 flex items-center gap-2 disabled:opacity-50 mt-6">
              {docPermLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Evrak Gorunurlugunu Kaydet
            </button>
          </div>
        )}

        {/* EVRAK KLASOR YAPISI */}
        {activeTab === 'folders' && (
          <div>
            <h2 className="text-lg font-semibold text-white mb-2">Evrak Klasör Yapısı</h2>
            <p className="text-gray-400 text-sm mb-6">Müşteri portalındaki "Evraklarım" ağacında görünecek klasörleri, alt klasörleri ve her klasördeki içerikleri buradan tasarlayın. Bu yapı tüm müşterilere uygulanır.</p>

            {folderMsg && (
              <div className="bg-green-500/20 border border-green-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-green-400" />
                <span className="text-green-300 text-sm">{folderMsg}</span>
              </div>
            )}
            {folderErr && (
              <div className="bg-red-500/20 border border-red-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400" />
                <span className="text-red-300 text-sm">{folderErr}</span>
              </div>
            )}

            <FolderStructureEditor value={docFolders} onChange={setDocFolders} />

            <button onClick={handleFolderSave} disabled={folderLoading} className="btn-gold px-6 py-2.5 flex items-center gap-2 disabled:opacity-50 mt-6">
              {folderLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Klasör Yapısını Kaydet
            </button>
          </div>
        )}

        {/* 2.8.469: VPS WHATSAPP — canli ekran + sohbetler (Admin) */}
        {activeTab === 'vps-whatsapp' && adminMi && (
          <VpsWhatsAppPaneli />
        )}

        {/* MUBIS ASISTAN SESI (Admin) */}
        {activeTab === 'assistant' && adminMi && (
          <div>
            <h2 className="text-lg font-semibold text-white mb-2 flex items-center gap-2">
              <Volume2 className="w-5 h-5 text-yellow-400" />
              MUBİS Asistan Konuşma Sesi
            </h2>
            <p className="text-gray-400 text-sm mb-6">
              Asistanın sesli cevap verirken kullanacağı sesi buradan seçin. Ayar tüm kullanıcılar için geçerlidir.
            </p>

            {sesMsg && (
              <div className="bg-green-500/20 border border-green-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-green-400" />
                <span className="text-green-300 text-sm">{sesMsg}</span>
              </div>
            )}
            {sesErr && (
              <div className="bg-red-500/20 border border-red-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400" />
                <span className="text-red-300 text-sm">{sesErr}</span>
              </div>
            )}
            {!sesDestekleniyor() && (
              <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-xl p-3 mb-4 text-yellow-300 text-sm">
                Bu tarayıcı sesli okumayı desteklemiyor. Chrome veya Edge önerilir.
              </div>
            )}

            {/* Cinsiyet secimi */}
            <label className="block text-gray-300 text-sm mb-2">Ses Tipi</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
              {SES_TERCIHLERI.map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSesAyari(prev => ({ ...prev, tercih: opt.id, sesAdi: '' }))}
                  className={`px-4 py-3 rounded-xl border text-sm font-medium transition-all ${
                    sesAyari.tercih === opt.id
                      ? 'bg-yellow-500/20 text-yellow-300 border-yellow-500/40'
                      : 'bg-blue-950/40 text-gray-300 border-blue-800/40 hover:border-blue-600/60'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Sistemdeki sesler */}
            <label className="block text-gray-300 text-sm mb-2">
              Tarayıcı Sesi {sesListesi.length > 0 && <span className="text-gray-500">({sesListesi.length} ses bulundu)</span>}
            </label>
            <select
              value={sesAyari.sesAdi || ''}
              onChange={e => setSesAyari(prev => ({ ...prev, sesAdi: e.target.value }))}
              className="input-field w-full mb-2"
            >
              <option value="">Otomatik seç ({sesSec(sesAyari)?.name || 'ses bulunamadı'})</option>
              <optgroup label="Türkçe sesler">
                {sesListesi.filter(v => (v.lang || '').toLowerCase().startsWith('tr')).map(v => (
                  <option key={v.name} value={v.name}>
                    {v.name} {sesCinsiyeti(v) === 'kadin' ? '(kadın)' : sesCinsiyeti(v) === 'erkek' ? '(erkek)' : ''}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Diğer diller (Türkçe telaffuz bozuk olabilir)">
                {sesListesi.filter(v => !(v.lang || '').toLowerCase().startsWith('tr')).map(v => (
                  <option key={v.name} value={v.name}>
                    {v.name} - {v.lang} {sesCinsiyeti(v) === 'kadin' ? '(kadın)' : sesCinsiyeti(v) === 'erkek' ? '(erkek)' : ''}
                  </option>
                ))}
              </optgroup>
            </select>
            <p className="text-gray-500 text-xs mb-4">
              Belirli bir ses seçerseniz cinsiyet tercihi yerine o ses kullanılır. Liste kullanıcının tarayıcısına göre değişebilir.
            </p>

            {/* Kadin sesi yoksa uyari */}
            {sesListesi.length > 0 && !cinsiyetSesiVar('kadin') && (
              <div className="bg-blue-500/10 border border-blue-500/30 rounded-xl p-3.5 mb-6 text-blue-200 text-xs leading-relaxed">
                <strong className="text-white block mb-1">Sisteminizde Türkçe kadın sesi yüklü değil.</strong>
                Kadın sesi seçtiğinizde MUBİS mevcut sesi daha ince tonda okur. Gerçek kadın sesi için:
                <br />• <strong>Microsoft Edge</strong> tarayıcısında "Microsoft Emel Online (Natural) - Turkish" sesi hazır gelir.
                <br />• Windows'ta <em>Ayarlar → Saat ve Dil → Konuşma → Ses ekle</em> ile Türkçe ses paketi kurabilirsiniz.
                <br />• Ya da yukarıdaki listeden farklı dilde bir kadın sesi seçebilirsiniz.
              </div>
            )}

            {/* Hiz ve ton */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-6">
              <div>
                <label className="block text-gray-300 text-sm mb-2">Konuşma Hızı: {Number(sesAyari.hiz).toFixed(2)}x</label>
                <input
                  type="range" min="0.6" max="1.6" step="0.02"
                  value={sesAyari.hiz}
                  onChange={e => setSesAyari(prev => ({ ...prev, hiz: parseFloat(e.target.value) }))}
                  className="w-full accent-yellow-400"
                />
              </div>
              <div>
                <label className="block text-gray-300 text-sm mb-2">Ses Tonu: {Number(sesAyari.ton).toFixed(2)}</label>
                <input
                  type="range" min="0.5" max="1.8" step="0.02"
                  value={sesAyari.ton}
                  onChange={e => setSesAyari(prev => ({ ...prev, ton: parseFloat(e.target.value) }))}
                  className="w-full accent-yellow-400"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => konus('Merhaba, ben MUBİS yapay zekâ asistanı. Vergi ve SGK sorularınızda yanınızdayım.', sesAyari)}
                className="px-5 py-2.5 rounded-xl bg-blue-800/40 border border-blue-700/50 text-white text-sm font-medium hover:bg-blue-800/60 flex items-center gap-2"
              >
                <Play className="w-4 h-4" />
                Sesi Dinle
              </button>
              <button onClick={handleSesSave} disabled={sesLoading} className="btn-gold px-6 py-2.5 flex items-center gap-2 disabled:opacity-50">
                {sesLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Ses Ayarlarını Kaydet
              </button>
            </div>
          </div>
        )}

        {/* KULLANICI YONETIMI (Admin) */}
        {activeTab === 'users' && adminMi && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-white">Kullanici Yonetimi</h2>
              <div className="flex items-center gap-2">
                {selectedIds.size > 0 && (
                  <button onClick={handleBulkDelete} disabled={adminLoading}
                    className="bg-red-600/80 hover:bg-red-500 text-white px-4 py-2 text-sm rounded-xl flex items-center gap-2 disabled:opacity-50">
                    <Trash2 className="w-4 h-4" />
                    Secilenleri Sil ({selectedIds.size})
                  </button>
                )}
                <button onClick={() => { setNewUserForm({ name: '', email: '', password: '', role: 'personel' }); setShowNewUserForm(true) }} className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 text-sm rounded-xl flex items-center gap-2">
                  <Plus className="w-4 h-4" />
                  Personel Ekle
                </button>
                <button onClick={() => setShowNewUserForm(!showNewUserForm)} className="btn-gold px-4 py-2 text-sm flex items-center gap-2">
                  <Plus className="w-4 h-4" />
                  Yeni Kullanici Ekle
                </button>
              </div>
            </div>
            <p className="text-gray-400 text-sm mb-3">Personel ve admin hesaplari ekleyin, sifre durumlarini yonetin. Onay islemlerinde buradaki isim gorunur.</p>
            <div className="bg-blue-900/25 border border-blue-700/40 rounded-xl p-3 mb-6 flex items-start gap-3">
              <Users className="w-4 h-4 text-yellow-400 mt-0.5 flex-shrink-0" />
              <p className="text-gray-300 text-sm">
                Bu bolum sadece <strong className="text-white">personel ve admin</strong> hesaplari icindir.
                Musteri eklemek icin{' '}
                <Link to="/admin/clients/new" className="text-yellow-400 font-semibold hover:underline">Yeni Musteri Ekle</Link>{' '}
                sayfasini kullanin. Musteri kaydedildiginde portal giris hesabi otomatik olusur
                (kullanici adi: VKN/TC, gecici sifre: <strong className="text-white">123456</strong>).
              </p>
            </div>

            {showNewUserForm && (
              <form onSubmit={handleCreateUser} className="bg-blue-900/20 border border-blue-700/30 rounded-xl p-4 mb-6 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="text-gray-400 text-sm block mb-1">Ad (ornegin: Koray, Sinem)</label>
                    <input type="text" required value={newUserForm.name} onChange={e => setNewUserForm({ ...newUserForm, name: e.target.value })}
                      placeholder="Kisa ad"
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white focus:outline-none focus:border-yellow-500" />
                  </div>
                  <div>
                    <label className="text-gray-400 text-sm block mb-1">E-posta</label>
                    <input type="email" required value={newUserForm.email} onChange={e => setNewUserForm({ ...newUserForm, email: e.target.value })}
                      placeholder="ornek@mubis.com"
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white focus:outline-none focus:border-yellow-500" />
                  </div>
                  <div>
                    <label className="text-gray-400 text-sm block mb-1">Gecici Sifre</label>
                    <input type="text" required minLength={6} value={newUserForm.password} onChange={e => setNewUserForm({ ...newUserForm, password: e.target.value })}
                      placeholder="En az 6 karakter"
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white focus:outline-none focus:border-yellow-500" />
                  </div>
                  <div>
                    <label className="text-gray-400 text-sm block mb-1">Rol</label>
                    <select value={newUserForm.role} onChange={e => setNewUserForm({ ...newUserForm, role: e.target.value })}
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white focus:outline-none focus:border-yellow-500">
                      <option value="personel">Personel</option>
                      <option value="admin">Admin</option>
                    </select>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <button type="submit" disabled={createLoading} className="btn-gold px-6 py-2.5 flex items-center gap-2 disabled:opacity-50">
                    {createLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    Kullanici Olustur
                  </button>
                  <button type="button" onClick={() => setShowNewUserForm(false)} className="text-gray-400 hover:text-white text-sm px-3 py-2">
                    Vazgec
                  </button>
                </div>
                <p className="text-gray-500 text-xs">Kullanici ilk giriste sifresini degistirmek zorunda kalir. Admin ve personel admin paneline kendi e-posta ve sifresiyle girer.</p>
              </form>
            )}

            {adminMsg && (
              <div className="bg-green-500/20 border border-green-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-green-400" />
                <span className="text-green-300 text-sm">{adminMsg}</span>
              </div>
            )}
            {adminErr && (
              <div className="bg-red-500/20 border border-red-500/50 rounded-xl p-3 mb-4 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-red-400" />
                <span className="text-red-300 text-sm">{adminErr}</span>
              </div>
            )}

            <div className="space-y-3">
              {users.filter(u => u.id !== user.id).length > 0 && (
                <label className="flex items-center gap-2 px-1 text-gray-400 text-xs cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={selectedIds.size > 0 && selectedIds.size === users.filter(u => u.id !== user.id).length}
                    onChange={toggleSelectAll}
                    className="w-4 h-4 rounded accent-yellow-500"
                  />
                  Tumunu Sec
                </label>
              )}
              {users.map(u => (
                <div key={u.id} className={`flex items-center justify-between p-3 rounded-xl border transition-all cursor-pointer ${
                  selectedUser?.id === u.id ? 'border-yellow-500/50 bg-yellow-500/10' : 'border-blue-700/30 bg-blue-900/20 hover:bg-blue-800/30'
                }`} onClick={() => setSelectedUser(u)}>
                  <div className="flex items-center gap-3">
                    {u.id !== user.id && (
                      <input
                        type="checkbox"
                        checked={selectedIds.has(u.id)}
                        onChange={() => toggleSelectUser(u.id)}
                        onClick={(e) => e.stopPropagation()}
                        className="w-4 h-4 rounded accent-yellow-500 cursor-pointer"
                      />
                    )}
                    <div>
                      <div className="text-white text-sm font-medium">{u.name || u.email}</div>
                      <div className="text-gray-400 text-xs">{u.email} - {u.role}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {u.temp_password && (
                      <span className="bg-orange-500/20 text-orange-400 px-2 py-0.5 rounded text-xs">Gecici Sifre</span>
                    )}
                    <span className={`px-2 py-0.5 rounded text-xs ${
                      u.role === 'admin' ? 'bg-yellow-500/20 text-yellow-400' : u.role === 'client' ? 'bg-blue-500/20 text-blue-400' : 'bg-gray-500/20 text-gray-400'
                    }`}>{u.role}</span>
                    <button
                      onClick={(e) => { e.stopPropagation(); openEditUser(u) }}
                      className="text-blue-400 hover:text-blue-300 p-1.5 rounded-lg hover:bg-blue-500/20"
                      title="Kullaniciyi duzenle"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    {u.id !== user.id && (
                      <button
                        onClick={(e) => { e.stopPropagation(); handleDeleteUser(u) }}
                        className="text-red-400 hover:text-red-300 p-1.5 rounded-lg hover:bg-red-500/20"
                        title="Kullaniciyi sil"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {editingUser && (
              <form onSubmit={handleUpdateUser} className="mt-6 p-4 bg-blue-900/20 rounded-xl border border-blue-700/30 space-y-3">
                <h3 className="text-white text-sm font-medium">{editingUser.name || editingUser.email} - Duzenle</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <input type="text" required value={editForm.name} onChange={e => setEditForm({ ...editForm, name: e.target.value })}
                    placeholder="Ad"
                    className="bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white text-sm focus:outline-none focus:border-yellow-500" />
                  <input type="email" required value={editForm.email} onChange={e => setEditForm({ ...editForm, email: e.target.value })}
                    placeholder="E-posta"
                    className="bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white text-sm focus:outline-none focus:border-yellow-500" />
                  <select value={editForm.role} onChange={e => setEditForm({ ...editForm, role: e.target.value })}
                    className="bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white text-sm focus:outline-none focus:border-yellow-500">
                    <option value="personel">Personel</option>
                    <option value="admin">Admin</option>
                    <option value="musteri">Müşteri</option>
                  </select>
                </div>
                {editForm.role !== 'client' && editForm.role !== 'musteri' && (
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className="text-gray-300 text-sm">Mükellef</span>
                    <div className="flex rounded-xl overflow-hidden border border-blue-700/50">
                      <button type="button" onClick={() => setEditForm({ ...editForm, mukellef: true })}
                        className={`px-4 py-2 text-sm transition-colors ${editForm.mukellef ? 'bg-green-600/80 text-white font-medium' : 'bg-blue-900/30 text-gray-400 hover:bg-blue-800/40'}`}>
                        Evet
                      </button>
                      <button type="button" onClick={() => setEditForm({ ...editForm, mukellef: false })}
                        className={`px-4 py-2 text-sm transition-colors ${!editForm.mukellef ? 'bg-red-600/70 text-white font-medium' : 'bg-blue-900/30 text-gray-400 hover:bg-blue-800/40'}`}>
                        Hayır
                      </button>
                    </div>
                    <span className="text-gray-500 text-xs">Evet ise sol menüde kendi mükellef klasörü görünür</span>
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <button type="submit" disabled={adminLoading} className="btn-gold px-5 py-2 text-sm flex items-center gap-2 disabled:opacity-50">
                    {adminLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    Kaydet
                  </button>
                  <button type="button" onClick={() => setEditingUser(null)} className="text-gray-400 hover:text-white text-sm px-3 py-2">
                    Vazgec
                  </button>
                </div>
              </form>
            )}

            {selectedUser && selectedUser.id !== user.id && (
              <div className="mt-6 p-4 bg-blue-900/20 rounded-xl border border-blue-700/30">
                <h3 className="text-white text-sm font-medium mb-3">
                  {selectedUser.name || selectedUser.email} - Sifre Islemleri
                </h3>
                <div className="flex items-end gap-3">
                  <div className="flex-1 max-w-xs">
                    <label className="text-gray-400 text-xs block mb-1">Gecici Sifre</label>
                    <input
                      type="text"
                      value={newUserPassword}
                      onChange={(e) => setNewUserPassword(e.target.value)}
                      placeholder="En az 6 karakter"
                      className="w-full bg-blue-900/30 border border-blue-700/50 rounded-xl py-2.5 px-4 text-white text-sm focus:outline-none focus:border-yellow-500"
                    />
                  </div>
                  <button onClick={handleResetUserPassword} disabled={adminLoading || newUserPassword.length < 6}
                    className="btn-gold px-4 py-2.5 text-sm flex items-center gap-2 disabled:opacity-50">
                    {adminLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                    Gecici Sifre Ata
                  </button>
                </div>
                <p className="text-gray-500 text-xs mt-2">Kullanici bu sifreyle girer ve bir sonraki giriste sifresini degistirmek zorunda kalir.</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

