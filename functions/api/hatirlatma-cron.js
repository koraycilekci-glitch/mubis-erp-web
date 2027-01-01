// MUBİS - Otomatik Vergi Takvimi + Tecilli Ödeme Hatırlatmaları
//
// Plan: app_settings.hatirlatma_cron_v1
//   { aktif, zamanlar:[{ mod:'gunluk'|'haftalik', gunler_ay:[1..31], hafta_gunleri:[1..7], saat:'09:00' }],
//     secili:[clientId,...], eimzaAktif:true|false,
//     son_dilimler:{ 'YYYY-MM-DD_i0': iso }, son_calisma, son_sonuc }
// secili: otomatik gönderimin YAPILACAĞI mükellef listesi. Boşsa otomatik gönderim yapılmaz.
// eimzaAktif: açıksa her sabah 09:00'dan sonra, e-imza/mali mühür bitişine 30/15/7 gün kalan
//   seçili mükelleflere (kapanmış/devir giden hariç) tercih ettiği kanaldan hatırlatma gider.
// Mükellef bazlı ayarlar: app_settings.hatirlatma_musteri_v1
//   { '2006': { tecilli: true } }
// Günlük otomatik gönderim kaydı: app_settings.hatirlatma_log_v1
//
// Uçlar:
//   GET  (JWT admin)                    -> plan + mükellef ayarları + bugün gönderilenler + mükellef listesi
//   POST (JWT admin) {aksiyon:'plan'}   -> plan kaydet
//   POST (JWT admin) {aksiyon:'sil-plan'}
//   POST (JWT admin) {aksiyon:'tecilli-ayar', clientId, aktif}
//   POST (JWT admin) {aksiyon:'gonder', hedef:'hepsi'|[clientId], tur:'hepsi'|'vergi'|'tecilli'}
//   POST ?calistir=1 (x-mubis-key)      -> VPS her dakika tetikler; plan gün/saati geldiyse gönderir
//
// Gönderim: WhatsApp -> VPS yardımcısındaki WhatsApp Web (whatsapp-web-gonder),
//           E-posta  -> nodemailer (app_settings SMTP)
// Kanal: mükellef bilgisindeki "Tahakkuk Gönderim Şekli" (beyan_durumlari.tahakkukGonderim):
//        whatsapp | mail | ikisi | yok (yok ise hatırlatma gönderilmez)
import nodemailer from 'nodemailer'
import { json, supabaseAdmin, normalizePhone, whatsappNumaralari, epostaAdresleri } from './_lib.js'
import { planJsonOku, planJsonYaz, zamanlariNormalize } from './plan-store.js'
import { duyuruOtomatikCalistir, VARSAYILAN_IMZA } from './_duyuru-otomatik.js'

const PLAN_KEY = 'hatirlatma_cron_v1'
const MUSTERI_KEY = 'hatirlatma_musteri_v1'
const LOG_KEY = 'hatirlatma_log_v1'

const AY_ADLARI = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']

// ---- Tatil / iş günü yardımcıları (src/utils/dateUtils.js + AylikBeyanTakip ile aynı) ----
const RESMI_TATILLER = {
  '2025-01-01': 1, '2025-03-30': 1, '2025-03-31': 1, '2025-04-01': 1, '2025-04-23': 1,
  '2025-05-01': 1, '2025-05-19': 1, '2025-06-06': 1, '2025-06-07': 1, '2025-06-08': 1, '2025-06-09': 1,
  '2025-07-15': 1, '2025-08-30': 1, '2025-10-29': 1,
  '2026-01-01': 1, '2026-03-20': 1, '2026-03-21': 1, '2026-03-22': 1, '2026-04-23': 1,
  '2026-05-01': 1, '2026-05-19': 1, '2026-05-27': 1, '2026-05-28': 1, '2026-05-29': 1, '2026-05-30': 1,
  '2026-07-15': 1, '2026-08-30': 1, '2026-10-29': 1,
  '2027-01-01': 1, '2027-03-10': 1, '2027-03-11': 1, '2027-03-12': 1, '2027-04-23': 1,
  '2027-05-01': 1, '2027-05-16': 1, '2027-05-17': 1, '2027-05-18': 1, '2027-05-19': 1,
  '2027-07-15': 1, '2027-08-30': 1, '2027-10-29': 1
}
const vergiHaftaSonu = (d) => d.getDay() === 0 || d.getDay() === 6
const tatil = (d) => {
  const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), g = String(d.getDate()).padStart(2, '0')
  return RESMI_TATILLER[`${y}-${m}-${g}`] !== undefined
}
const beyanSonGunu = (y, m, gun) => {
  const d = new Date(y, m, gun)
  while (vergiHaftaSonu(d) || tatil(d)) d.setDate(d.getDate() + 1)
  return d
}
const sgkOdemeGunu = (y, m) => {
  const d = new Date(y, m + 1, 0)
  while (vergiHaftaSonu(d) || tatil(d)) d.setDate(d.getDate() + 1)
  return d
}
const isoGun = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const trTarihD = (d) => `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`
const trTarihIso = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''))
  return m ? `${m[3]}.${m[2]}.${m[1]}` : String(iso || '')
}

function trZaman() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(new Date())
  const al = (t) => Number(parts.find(p => p.type === t).value)
  const yil = al('year'), ay = al('month'), gun = al('day')
  const wd = new Date(Date.UTC(yil, ay - 1, gun)).getUTCDay()
  const haftaGunu = wd === 0 ? 7 : wd // 1=Pzt ... 7=Paz
  return {
    yil, ay, gun, haftaGunu,
    ayIdx: ay - 1,
    saat: `${String(al('hour')).padStart(2, '0')}:${String(al('minute')).padStart(2, '0')}`,
    tarih: `${String(gun).padStart(2, '0')}.${String(ay).padStart(2, '0')}.${yil}`,
    anahtar: `${yil}-${String(ay).padStart(2, '0')}-${String(gun).padStart(2, '0')}`
  }
}

const safeObj = (v) => {
  if (v && typeof v === 'object') return v
  if (typeof v === 'string' && v.trim()) {
    try { const p = JSON.parse(v); return p && typeof p === 'object' ? p : {} } catch { return {} }
  }
  return {}
}
const profilAcik = (profile, tur, belongM) => {
  const p = profile?.[tur]?.[belongM]
  if (!p) return { active: true, period: 'aylik' }
  return { active: p.active !== false && p.period !== 'yok', period: p.period || 'aylik' }
}
const TAMAMLANMIS = ['yapildi', 'onaylandi', 'gonderildi', 'tahakkuk_gonderildi', 'yuklendi']

// Bu ay (verilme ayı F) için mükellefin vereceği beyanlar + SGK ödeme günü.
// AylikBeyanTakip / beyan-hatirlatma kurallarıyla aynı; e-Defter mali müşavir işi olduğu için hariç.
function buAyinYukumlulukleri(client, Y, F) {
  const items = []
  const profile = safeObj(client.beyan_profile)
  const dm = safeObj(client.beyan_durumlari)
  const M = (F + 11) % 12
  const MY = F === 0 ? Y - 1 : Y
  const sahis = client.type === 'individual'
  const edefterRaw = client.edefer ?? client.edefter
  const edefterBayrak = edefterRaw === true || edefterRaw === 1 || (typeof edefterRaw === 'string' && edefterRaw.trim().toLowerCase() === 'true')
  const edefterPeriod = String(client.edefter_period ?? profile.edefter?.[0]?.period ?? 'aylik').toLowerCase().replace(/[\s_-]/g, '')
  const uc3Aylik = edefterPeriod === '3aylik' || edefterPeriod === 'ucaylik' || edefterPeriod === '3ay'

  const ekle = (tur, etiket, belongM, belongY, gunTarihi) => {
    const key = `${belongY}_${belongM}_${tur}`
    if (TAMAMLANMIS.includes(dm[key])) return
    items.push({ tur, etiket, gun: gunTarihi })
  }

  if (profilAcik(profile, 'kdv', M).active) ekle('kdv', 'KDV Beyannamesi', M, MY, beyanSonGunu(Y, F, 28))
  if (profilAcik(profile, 'kdv2', M).active) ekle('kdv2', 'KDV-2 Beyannamesi', M, MY, beyanSonGunu(Y, F, 25))
  if (profilAcik(profile, 'sgk', M).active) {
    ekle('sgk', 'SGK Bildirgesi', M, MY, beyanSonGunu(Y, F, 26))
    const sgkOdeme = sgkOdemeGunu(Y, F)
    items.push({ tur: 'sgk_odeme', etiket: 'SGK Primi', gun: sgkOdeme })
  }
  // BAGKUR: muhasebeci isyeri acmaz; ay sonu primi ayri hatirlatilir
  // (musteri kartinda BAGKUR = Var ise, SGK beyanindan bagimsiz).
  const bagkurAcik = dm._bagkur === true || dm._bagkur === 'var' || String(dm._bagkur).toLowerCase() === 'true'
  if (bagkurAcik) items.push({ tur: 'bagkur_odeme', etiket: 'Bağ-Kur Primi', gun: sgkOdemeGunu(Y, F) })
  const muht = profilAcik(profile, 'muhtasar', M)
  if (muht.active && muht.period === 'aylik') ekle('muhtasar', 'Muhtasar Beyannamesi', M, MY, beyanSonGunu(Y, F, 26))

  if ([0, 3, 6, 9].includes(F)) {
    const qStart = M - 2
    const qMonths = [qStart, qStart + 1, qStart + 2]
    const has3 = qMonths.some(m => {
      const mc = profilAcik(profile, 'muhtasar', m)
      return mc.active && mc.period === '3aylik'
    })
    if (has3) ekle('muhtasar_3aylik', 'Muhtasar (3 Aylık) Beyannamesi', qStart, MY, beyanSonGunu(Y, F, 26))
    // Poşet / GEKAP (3 aylık): profilde çeyrek SON ayı (M = F-1),
    // son ödeme izleyen ayın son günü (tatilde ileri iş günü).
    const posetMd = profile.poset?.[M]
    if (posetMd && posetMd.active !== false && (posetMd.period === '3aylik' || posetMd.period === 'aylik')) {
      ekle('poset', 'Poşet / GEKAP (3 Aylık) Beyannamesi', M, MY, sgkOdemeGunu(MY, M))
    }
  }

  const geciciDonemler = {
    1: { donem: 4, qMonths: [9, 10, 11] },
    4: { donem: 1, qMonths: [0, 1, 2] },
    7: { donem: 2, qMonths: [3, 4, 5] },
    10: { donem: 3, qMonths: [6, 7, 8] }
  }
  if (geciciDonemler[F]) {
    const gd = geciciDonemler[F]
    if (profilAcik(profile, 'gecici_vergi', gd.qMonths[2]).active) {
      ekle('gecici_vergi', `Geçici Vergi (${gd.donem}. Dönem) Beyannamesi`, gd.qMonths[0], Y, beyanSonGunu(Y, F, 17))
    }
  }

  if (F === 2 && sahis && profilAcik(profile, 'gelir_vergi', 0).active) ekle('gelir_vergi', 'Gelir Vergisi Beyannamesi', 0, Y - 1, beyanSonGunu(Y, F, 31))
  if (F === 3 && !sahis && profilAcik(profile, 'kurumlar_vergi', 0).active) ekle('kurumlar_vergi', 'Kurumlar Vergisi Beyannamesi', 0, Y - 1, beyanSonGunu(Y, F, 30))

  return items
}

export const _test = { buAyinYukumlulukleri, beyanSonGunu, sgkOdemeGunu, profilAcik }

function vergiMesaji(client, Y, F) {
  const items = buAyinYukumlulukleri(client, Y, F)
  if (!items.length) return null
  const sirali = items.slice().sort((a, b) => a.gun - b.gun)
  const satirlar = sirali.map(i => {
    const gunAy = `${i.gun.getDate()} ${AY_ADLARI[i.gun.getMonth()].toLocaleLowerCase('tr-TR')}`
    return `• ${gunAy} ${i.etiket}`
  })
  return [
    `Sayın ${client.name || client.company || 'Müşterimiz'},`,
    `${AY_ADLARI[F]} ${Y} ayına ait vergi takviminiz:`,
    ...satirlar,
    '',
    'Beyan ve ödemelerinizi zamanında yapmanızı hatırlatırız.',
    'Saygılarımızla, MUBiS ERP'
  ].join('\n')
}

function tecilliMesaji(client, Y, F) {
  const plan = Array.isArray(client.tecilli_plan) ? client.tecilli_plan : safeObj(client.tecilli_plan)
  const belgeler = Array.isArray(plan) ? plan : []
  if (!belgeler.length) return null
  const ayKey = `${Y}-${String(F + 1).padStart(2, '0')}`
  const para = (n) => Number(n).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  // Plani "belge" (tecil dosyasi) bazinda grupla: her planin o aya ait
  // taksitleri ayri baslik altinda yazilir, odenen taksitler hatirlatilmaz.
  const gruplar = []
  let genelToplam = 0
  for (const belge of belgeler) {
    const taksitler = Array.isArray(belge?.taksitler) ? belge.taksitler : []
    const buAy = taksitler.filter(t => String(t?.vade || '').startsWith(ayKey) && t?.odenen !== true)
    if (!buAy.length) continue
    const araToplam = buAy.reduce((s, t) => s + (Number(t.toplam ?? t.tutar ?? 0) || 0), 0)
    genelToplam += araToplam
    gruplar.push({ belge, taksitler: buAy, araToplam })
  }
  if (!gruplar.length) return null
  const satirlar = []
  gruplar.forEach((g, i) => {
    const daire = String(g.belge.vergiDairesi || '').trim()
    const baslik = [daire, g.belge.belgeNo ? `Belge No: ${g.belge.belgeNo}` : ''].filter(Boolean).join(' — ')
    satirlar.push('')
    satirlar.push(gruplar.length > 1 ? `${i + 1}) ${baslik}` : (baslik || 'Ödeme Planınız:'))
    for (const t of g.taksitler) {
      const tutar = Number(t.toplam ?? t.tutar ?? 0) || 0
      satirlar.push(`• ${t.no}. taksit: ${para(tutar)} TL — son ödeme: ${trTarihIso(t.vade)}`)
    }
  })
  return [
    `Sayın ${client.name || client.company || 'Müşterimiz'},`,
    `${AY_ADLARI[F]} ${Y} ayına ait tecilli tahsilat ödeme planınız:`,
    ...satirlar,
    '',
    `Bu aya ait toplam ödemeniz: ${para(genelToplam)} TL`,
    '',
    'Son ödeme tarihine kadar ödemenizi hatırlatırız.',
    'Saygılarımızla, MUBiS ERP'
  ].join('\n')
}

function musteriAktifMi(c, zaman) {
  const bugunIso = zaman.anahtar
  const kapanis = String(c.close_date || '').slice(0, 10)
  if (kapanis && kapanis <= bugunIso) return false
  const devir = String(c.transfer_out_date || '').slice(0, 10)
  if (devir && devir <= bugunIso) return false
  return true
}

// Mükellefler için güncel hatırlatma listesini üretir (gönderim yapmaz).
function hatirlatmalariHazirla(clients, musteriAyarlar, zaman, { tur = 'hepsi', hedef = 'hepsi' } = {}) {
  const Y = zaman.yil, F = zaman.ayIdx
  const hedefSet = Array.isArray(hedef) ? new Set(hedef.map(String)) : null
  const gonderimler = []
  for (const c of clients) {
    if (!musteriAktifMi(c, zaman)) continue
    if (hedefSet && !hedefSet.has(String(c.id))) continue
    const dm = safeObj(c.beyan_durumlari)
    const tercih = ['whatsapp', 'mail', 'ikisi', 'yok'].includes(dm.tahakkukGonderim) ? dm.tahakkukGonderim : 'whatsapp'
    if (tercih === 'yok') continue
    // Kanal yalnızca mükellef bilgisindeki "Tahakkuk Gönderim Şekli"ne göre belirlenir
    // (tahakkuk gönderimiyle aynı kural). Otomatik bildirim opt-out bayrakları burada uygulanmaz.
    const telefonlar = whatsappNumaralari(c)
    const epostalar = epostaAdresleri(c)
    const waKullan = tercih === 'whatsapp' || tercih === 'ikisi'
    const mailKullan = tercih === 'mail' || tercih === 'ikisi'
    if (waKullan && !telefonlar.length && !(mailKullan && epostalar.length)) continue
    if (mailKullan && !epostalar.length && !(waKullan && telefonlar.length)) continue
    const ad = c.company || c.name || c.short_name || 'Müşterimiz'

    if (tur === 'hepsi' || tur === 'vergi') {
      const mesaj = vergiMesaji(c, Y, F)
      if (mesaj) {
        gonderimler.push({
          key: `vergi:${c.id}`, clientId: c.id, ad, tur: 'vergi', kanal: tercih,
          telefonlar, epostalar,
          konu: `Vergi Takvimi Hatırlatması - ${AY_ADLARI[F]} ${Y}`,
          mesaj
        })
      }
    }
    if (tur === 'hepsi' || tur === 'tecilli') {
      const ayar = safeObj(musteriAyarlar)[String(c.id)]
      const tecilliAcik = ayar?.tecilli === true
      const tahsilatAcik = c.tecilli_tahsilat !== false
      if (tecilliAcik && tahsilatAcik) {
        const mesaj = tecilliMesaji(c, Y, F)
        if (mesaj) {
          gonderimler.push({
            key: `tecilli:${c.id}`, clientId: c.id, ad, tur: 'tecilli', kanal: tercih,
            telefonlar, epostalar,
            konu: `Tecilli Ödeme Planı Hatırlatması - ${AY_ADLARI[F]} ${Y}`,
            mesaj
          })
        }
      }
    }
  }
  return gonderimler
}

async function ayarlariYukle(supabase, anahtarlar) {
  const { data } = await supabase.from('app_settings').select('key, value').in('key', anahtarlar)
  const ayar = {}
  ;(data || []).forEach(r => {
    if (r.value === null || r.value === undefined || r.value === '') return
    ayar[r.key] = r.value
  })
  return ayar
}

async function gonderimYap(env, supabase, ayar, g) {
  const yapilan = []
  const eksikler = []
  let waGonderilen = 0
  let mailGonderilen = 0
  const simdi = new Date()
  const yil = simdi.getFullYear()
  const waKullan = g.kanal === 'whatsapp' || g.kanal === 'ikisi'
  const mailKullan = g.kanal === 'mail' || g.kanal === 'ikisi'

  if (waKullan && g.telefonlar.length) {
    const hedef = String(env?.YARDIMCI_URL || '').replace(/\/+$/, '')
    const anahtar = String(env?.MUBIS_SUNUCU_ANAHTARI || '')
    if (!hedef || !anahtar) throw new Error('VPS yardımcı adresi yapılandırılmamış')
    let sonHata = ''
    for (const tel of g.telefonlar) {
      try {
        const r = await fetch(`${hedef}/is`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-mubis-key': anahtar },
          body: JSON.stringify({ is: 'whatsapp-web-gonder', telefon: normalizePhone(tel), mesaj: g.mesaj }),
          signal: AbortSignal.timeout(5 * 60 * 1000)
        })
        const j = await r.json().catch(() => ({}))
        const basarili = j?.success && j?.ok !== false
        await supabase.from('whatsapp_logs').insert({
          client_id: g.clientId, beyan_type: 'hatirlatma', year: yil, month: simdi.getMonth() + 1,
          document_type: `hatirlatma_${g.tur}`, phone: normalizePhone(tel), email: '', channel: 'whatsapp',
          message_id: '', status: basarili ? 'sent' : 'failed', sent_at: new Date().toISOString()
        }).then(() => null, () => null)
        if (basarili) { waGonderilen++ }
        else sonHata = j?.error || j?.reason || j?.not || `WhatsApp hata (${r.status})`
      } catch (e) {
        sonHata = e?.message || 'WhatsApp gönderilemedi'
      }
    }
    if (waGonderilen) yapilan.push('WhatsApp')
    else if (sonHata) throw new Error(sonHata)
  } else if (waKullan) {
    eksikler.push('telefon yok')
  }

  if (mailKullan && g.epostalar.length) {
    const host = ayar.smtp_host, user = ayar.smtp_user, pass = ayar.smtp_pass
    if (!host || !user || !pass) throw new Error('SMTP ayarları eksik')
    const port = parseInt(ayar.smtp_port || '587', 10)
    const transporter = nodemailer.createTransport({
      host, port,
      secure: String(ayar.smtp_secure) === 'true' || port === 465,
      auth: { user, pass }
    })
    let sonHata = ''
    for (const adres of g.epostalar) {
      try {
        await transporter.sendMail({
          from: ayar.smtp_from || user,
          to: adres,
          subject: g.konu,
          text: g.mesaj,
          html: `<p>${String(g.mesaj).replace(/\n/g, '<br/>')}</p>`
        })
        mailGonderilen++
        await supabase.from('whatsapp_logs').insert({
          client_id: g.clientId, beyan_type: 'hatirlatma', year: yil, month: simdi.getMonth() + 1,
          document_type: `hatirlatma_${g.tur}`, phone: '', email: adres, channel: 'email',
          message_id: '', status: 'sent', sent_at: new Date().toISOString()
        }).then(() => null, () => null)
      } catch (e) {
        sonHata = e?.message || 'E-posta gönderilemedi'
      }
    }
    if (mailGonderilen) yapilan.push('e-posta')
    else if (sonHata) throw new Error(sonHata)
  } else if (mailKullan) {
    eksikler.push('e-posta yok')
  }

  if (!yapilan.length) throw new Error(eksikler.join(', ') || 'gönderim yapılamadı')
  return { yapilan, eksikler, waGonderilen, mailGonderilen }
}

async function musteriListesiYukle(supabase, ids = null) {
  let q = supabase.from('clients').select('id, name, short_name, company, type, email, emails, phone, phonenumbers, whatsapp_opt_out, email_opt_out, close_date, transfer_out_date, edefter, edefter_period, beyan_profile, beyan_durumlari, tecilli_tahsilat, tecilli_plan, eimza_end')
  const { data, error } = await q
  if (error) throw error
  let liste = data || []
  if (Array.isArray(ids) && ids.length) {
    const set = new Set(ids.map(String))
    liste = liste.filter(c => set.has(String(c.id)))
  }
  return liste
}

function adminMi(p) {
  return p && ['admin', 'personel', 'super_admin'].includes(String(p.role || ''))
}

async function jwtProfili(supabase, request) {
  const auth = request.headers.get('Authorization') || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (!token) return null
  const { data } = await supabase.auth.getUser(token)
  if (!data?.user) return null
  const { data: prof } = await supabase.from('profiles').select('id, role, client_id, office_id').eq('id', data.user.id).maybeSingle()
  return prof || { id: data.user.id, role: null, client_id: null }
}

async function planOku(supabase) {
  const ham = await planJsonOku(supabase, PLAN_KEY)
  if (!ham || typeof ham !== 'object' || !ham.guncelleme) {
    // Kayıtlı plan yoksa otomatik gönderim kapalıdır; panel ilk açılışta öneri gösterir.
    return { aktif: false, yok: true, zamanlar: zamanlariNormalize([{ mod: 'gunluk', gunler_ay: [1], saat: '09:00' }]) }
  }
  return {
    ...ham,
    aktif: ham.aktif !== false,
    zamanlar: zamanlariNormalize(ham.zamanlar),
    // secili: otomatik gönderim yapılacak mükellefler (boşsa gönderim yapılmaz)
    secili: Array.isArray(ham.secili) ? ham.secili.map(n => Number(n)).filter(n => Number.isFinite(n)) : [],
    eimzaAktif: ham.eimzaAktif === true
  }
}

const gunlukLogOku = async (supabase, tarih) => {
  const deger = await planJsonOku(supabase, LOG_KEY)
  if (!deger || deger.tarih !== tarih) return { tarih, kayitlar: {} }
  return { tarih, kayitlar: safeObj(deger.kayitlar) }
}

export async function onRequestGet({ env, request }) {
  const supabase = supabaseAdmin(env)
  if (!supabase) return json({ error: 'Supabase kimlik bilgileri eksik' }, 500)
  const prof = await jwtProfili(supabase, request)
  if (!adminMi(prof)) return json({ ok: false, error: 'yetkisiz' }, 401)
  const zaman = trZaman()
  const [plan, musteriAyarlar, log, musteriler] = await Promise.all([
    planOku(supabase),
    planJsonOku(supabase, MUSTERI_KEY),
    gunlukLogOku(supabase, zaman.anahtar),
    supabase.from('clients').select('id, name, short_name, company, close_date, transfer_out_date, tecilli_tahsilat').order('name', { ascending: true }).then(r => r.data || [], () => [])
  ])
  return json({
    ok: true, plan,
    musteriAyarlar: safeObj(musteriAyarlar),
    bugun: { tarih: zaman.anahtar, kayitlar: Object.values(log.kayitlar) },
    musteriler: (musteriler || []).filter(m => musteriAktifMi(m, zaman)).map(m => ({
      id: m.id, ad: m.company || m.name || m.short_name || `Müşteri #${m.id}`, tecilli: m.tecilli_tahsilat !== false
    }))
  })
}

export async function onRequestPost({ env, request }) {
  const supabase = supabaseAdmin(env)
  if (!supabase) return json({ error: 'Supabase kimlik bilgileri eksik' }, 500)
  const url = new URL(request.url)
  let govde = {}
  try { govde = await request.json() } catch { govde = {} }

  // --- VPS tetikleyici ---
  if (url.searchParams.get('calistir') === '1') {
    if (!env?.MUBIS_SUNUCU_ANAHTARI || request.headers.get('x-mubis-key') !== env.MUBIS_SUNUCU_ANAHTARI) {
      return json({ ok: false, error: 'yetkisiz' }, 401)
    }
    // Duyuru Merkezi > Otomatik Mesaj (son odeme gununden 1 gun once hatirlatma).
    // Kendi ayari (duyuru_otomatik_v1) pasifse hemen atlanir; hatirlatma planindan bagimsizdir.
    let duyuruSonuc = null
    try {
      duyuruSonuc = await duyuruOtomatikCalistir(env, supabase)
    } catch (e) {
      duyuruSonuc = { ok: false, error: e?.message || String(e) }
    }
    const anaYanit = await calistir(env, supabase)
    // e-Imza / mali muhur bitis hatirlatmasi (09:00 sonrasi, gunde bir kez; kendi ayari var)
    let eimzaSonuc = null
    try {
      eimzaSonuc = await eimzaHatirlatmaKontrol(env, supabase)
    } catch (e) {
      eimzaSonuc = { ok: false, error: e?.message || String(e) }
    }
    try {
      const govde = await anaYanit.clone().json()
      return json({ ...govde, duyuru: duyuruSonuc, eimza: eimzaSonuc })
    } catch {
      return anaYanit
    }
  }

  // --- Admin UI ---
  const prof = await jwtProfili(supabase, request)
  if (!adminMi(prof)) return json({ ok: false, error: 'yetkisiz' }, 401)
  const aksiyon = String(govde.aksiyon || 'plan')

  if (aksiyon === 'plan') {
    const zamanlar = zamanlariNormalize(govde.zamanlar)
    if (!zamanlar.length) return json({ ok: false, error: 'En az bir gün ve saat girin.' }, 400)
    const eski = await planJsonOku(supabase, PLAN_KEY) || {}
    const plan = {
      ...eski,
      aktif: govde.aktif !== false,
      zamanlar,
      // Otomatik gönderim yalnızca "secili"deki mükelleflere yapılır; boşsa gönderim durur.
      secili: Array.isArray(govde.secili) ? govde.secili.map(n => Number(n)).filter(n => Number.isFinite(n)) : [],
      eimzaAktif: govde.eimzaAktif === true,
      guncelleme: new Date().toISOString()
    }
    const yazildi = await planJsonYaz(supabase, PLAN_KEY, plan)
    if (!yazildi) return json({ ok: false, error: 'Plan kaydedilemedi.' }, 500)
    return json({ ok: true, plan: await planOku(supabase) })
  }

  if (aksiyon === 'sil-plan') {
    await planJsonYaz(supabase, PLAN_KEY, { aktif: false, zamanlar: [] })
    return json({ ok: true })
  }

  if (aksiyon === 'tecilli-ayar') {
    const cid = String(govde.clientId || '')
    if (!cid) return json({ ok: false, error: 'clientId gerekli' }, 400)
    const mevcut = safeObj(await planJsonOku(supabase, MUSTERI_KEY))
    const yeni = { ...mevcut, [cid]: { ...(safeObj(mevcut[cid])), tecilli: govde.aktif === true } }
    const yazildi = await planJsonYaz(supabase, MUSTERI_KEY, yeni)
    if (!yazildi) return json({ ok: false, error: 'Ayar kaydedilemedi.' }, 500)
    return json({ ok: true, tecilli: govde.aktif === true })
  }

  if (aksiyon === 'gonder') {
    const zaman = trZaman()
    const tur = ['vergi', 'tecilli', 'hepsi'].includes(govde.tur) ? govde.tur : 'hepsi'
    let hedef
    if (govde.hedef === 'secili') {
      // Plan altında seçilen mükellefler
      const p = await planOku(supabase)
      hedef = p.secili || []
      if (!hedef.length) return json({ ok: false, error: 'Plan altında seçili mükellef yok. Ayarlar > Hatırlatmalar bölümünden seçin.' }, 400)
    } else {
      hedef = govde.hedef === 'hepsi' || !govde.hedef ? 'hepsi' : (Array.isArray(govde.hedef) ? govde.hedef : [govde.hedef])
    }
    let clients
    try { clients = await musteriListesiYukle(supabase, Array.isArray(hedef) ? hedef : null) } catch (e) { return json({ ok: false, error: e?.message || 'Mükellefler alınamadı' }, 500) }
    const musteriAyarlar = safeObj(await planJsonOku(supabase, MUSTERI_KEY))
    const gonderimler = hatirlatmalariHazirla(clients, musteriAyarlar, zaman, { tur, hedef })
    const ayar = await ayarlariYukle(supabase, ['smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_from', 'smtp_secure'])
    const sonuclar = [], hatalar = []
    for (const g of gonderimler) {
      try {
        const r = await gonderimYap(env, supabase, ayar, g)
        sonuclar.push({ key: g.key, clientId: g.clientId, ad: g.ad, tur: g.tur, kanal: g.kanal, yapilan: r.yapilan, eksikler: r.eksikler })
      } catch (e) {
        hatalar.push(`${g.ad}: ${e?.message || e}`)
      }
    }
    return json({ ok: true, gonderilen: sonuclar.length, toplam: gonderimler.length, sonuclar: sonuclar.slice(0, 50), hatalar: hatalar.slice(0, 20) })
  }

  return json({ ok: false, error: 'bilinmeyen aksiyon' }, 400)
}

async function calistir(env, supabase) {
  const zaman = trZaman()
  const plan = await planOku(supabase)
  if (!plan.aktif) return json({ ok: true, atlandi: 'plan-pasif' })
  const zamanlar = plan.zamanlar || []
  if (!zamanlar.length) return json({ ok: true, atlandi: 'zaman-yok' })
  // Otomatik gönderim yalnızca Ayarlar > Hatırlatmalar altında seçilen mükelleflere yapılır.
  const secili = Array.isArray(plan.secili) ? plan.secili : []
  if (!secili.length) return json({ ok: true, atlandi: 'secili-yok' })
  const son = safeObj(plan.son_dilimler)
  // bugün koşan dilimler
  const vadesiGelenler = []
  for (let i = 0; i < zamanlar.length; i++) {
    const z = zamanlar[i]
    if (String(z.saat || '09:00') > zaman.saat) continue
    if (z.mod === 'haftalik') {
      if (!Array.isArray(z.hafta_gunleri) || !z.hafta_gunleri.includes(zaman.haftaGunu)) continue
    } else {
      if (!Array.isArray(z.gunler_ay) || !z.gunler_ay.includes(zaman.gun)) continue
    }
    const anahtar = `${zaman.anahtar}_i${i}`
    if (son[anahtar]) continue
    vadesiGelenler.push({ i, anahtar, z })
  }
  if (!vadesiGelenler.length) return json({ ok: true, atlandi: 'vade-degil', gun: zaman.gun, haftaGunu: zaman.haftaGunu, saat: zaman.saat })

  // Önce işaretle (aynı dilim/gün içinde ikinci kez tetiklenmesin)
  const bugununSonlari = {}
  for (const [k, v] of Object.entries(son)) if (k.startsWith(zaman.anahtar + '_')) bugununSonlari[k] = v
  for (const v of vadesiGelenler) bugununSonlari[v.anahtar] = new Date().toISOString()
  const yeniPlan = { ...plan, son_dilimler: bugununSonlari, son_calisma: new Date().toISOString() }
  await planJsonYaz(supabase, PLAN_KEY, yeniPlan)

  let clients
  try { clients = await musteriListesiYukle(supabase) } catch (e) { return json({ ok: false, error: e?.message || 'Mükellefler alınamadı' }, 500) }
  const musteriAyarlar = safeObj(await planJsonOku(supabase, MUSTERI_KEY))
  const log = await gunlukLogOku(supabase, zaman.anahtar)
  const gonderimler = hatirlatmalariHazirla(clients, musteriAyarlar, zaman, { tur: 'hepsi', hedef: secili })
  // Bugün aynı hatırlatma gönderildiyse tekrar gönderme (gün içinde birden fazla dilim olabilir)
  const bekleyen = gonderimler.filter(g => !log.kayitlar[g.key])
  if (!bekleyen.length) {
    await planJsonYaz(supabase, PLAN_KEY, { ...yeniPlan, son_sonuc: { tarih: zaman.tarih, saat: zaman.saat, gonderilen: 0, hatalar: [], not: 'bugün gönderilecek yeni hatırlatma yok' } })
    return json({ ok: true, gonderilen: 0, atlandi: 'bugun-gonderildi' })
  }

  const ayar = await ayarlariYukle(supabase, ['smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_from', 'smtp_secure', 'whatsapp_channel', 'whatsapp_phone_number_id', 'whatsapp_access_token'])
  const waChannel = ayar.whatsapp_channel === 'web' ? 'web' : 'api'
  const sonuclar = [], hatalar = []
  for (const g of bekleyen) {
    try {
      // WhatsApp API kanalı seçiliyse (Web değil) Meta API ile gönder
      if (waChannel === 'api' && (g.kanal === 'whatsapp' || g.kanal === 'ikisi') && g.telefonlar.length && ayar.whatsapp_phone_number_id && ayar.whatsapp_access_token) {
        let ok = 0
        for (const to of g.telefonlar) {
          try {
            const r = await fetch(`https://graph.facebook.com/v18.0/${ayar.whatsapp_phone_number_id}/messages`, {
              method: 'POST', headers: { Authorization: `Bearer ${ayar.whatsapp_access_token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body: g.mesaj } })
            })
            if (r.ok) ok++
          } catch { /* sonraki */ }
        }
        if (ok) sonuclar.push({ key: g.key, clientId: g.clientId, ad: g.ad, tur: g.tur, kanal: g.kanal, yapilan: ['WhatsApp'] })
        else hatalar.push(`${g.ad}: WhatsApp API gönderilemedi`)
        continue
      }
      const r = await gonderimYap(env, supabase, ayar, g)
      sonuclar.push({ key: g.key, clientId: g.clientId, ad: g.ad, tur: g.tur, kanal: g.kanal, yapilan: r.yapilan, eksikler: r.eksikler })
      log.kayitlar[g.key] = { key: g.key, clientId: g.clientId, ad: g.ad, tur: g.tur, kanal: g.kanal, yapilan: r.yapilan, saat: zaman.saat }
    } catch (e) {
      hatalar.push(`${g.ad}: ${e?.message || e}`)
    }
  }
  await planJsonYaz(supabase, LOG_KEY, { tarih: zaman.anahtar, kayitlar: log.kayitlar })
  await planJsonYaz(supabase, PLAN_KEY, {
    ...yeniPlan,
    son_sonuc: { tarih: zaman.tarih, saat: zaman.saat, gonderilen: sonuclar.length, hatalar: hatalar.slice(0, 10) }
  })

  try {
    if (sonuclar.length || hatalar.length) {
      await supabase.from('notifications').insert({
        audience: 'admin',
        type: 'hatirlatma_otomatik',
        title: 'Otomatik vergi takvimi hatırlatması',
        message: `${zaman.tarih} ${zaman.saat}: ${sonuclar.length} mükellefe hatırlatma gönderildi` + (hatalar.length ? `, ${hatalar.length} hata.` : '.'),
        route: '/admin/ayarlar?tab=otomatik&alt=hatirlatma'
      })
    }
  } catch { /* yoksay */ }

  return json({ ok: true, tarih: zaman.anahtar, saat: zaman.saat, gonderilen: sonuclar.length, hatalar: hatalar.slice(0, 10) })
}

// ---- e-Imza / Mali Muhur bitis hatirlatmasi ----
// Plan.eimzaAktif aciksa, her gun 09:00'dan sonraki ilk tetiklemede (VPS dakikada
// bir cagirmaktadir; gunluk log anahtariyla yinelenme engellenir) plan.secili'deki
// mukelleflerden e-imza/mali muhur bitisine 30/15/7 gun kalanlara, tercih ettigi
// kanaldan (beyan_durumlari.tahakkukGonderim) hatirlatma gonderilir.
// Kapanmis veya devir giden musterilere gonderilmez.
const EIMZA_KALAN_GUNLER = [30, 15, 7]
const gunFarki = (bitisIso, bugunIso) => Math.round((Date.parse(`${bitisIso}T00:00:00Z`) - Date.parse(`${bugunIso}T00:00:00Z`)) / 86400000)

async function eimzaHatirlatmaKontrol(env, supabase) {
  const zaman = trZaman()
  if (zaman.saat < '09:00') return { ok: true, atlandi: 'saat-erkendi' }
  const plan = await planOku(supabase)
  if (!plan.aktif || !plan.eimzaAktif) return { ok: true, atlandi: 'eimza-kapali' }
  const secili = Array.isArray(plan.secili) ? plan.secili : []
  if (!secili.length) return { ok: true, atlandi: 'secili-yok' }
  let clients
  try { clients = await musteriListesiYukle(supabase, secili) } catch (e) { return { ok: false, error: e?.message || 'Mükellefler alınamadı' } }
  const log = await gunlukLogOku(supabase, zaman.anahtar)
  const gonderimler = []
  for (const c of clients) {
    if (!musteriAktifMi(c, zaman)) continue // firma kapali / devir giden -> gonderilmez
    const bitis = String(c.eimza_end || '').slice(0, 10)
    if (!bitis) continue
    const kalan = gunFarki(bitis, zaman.anahtar)
    if (!EIMZA_KALAN_GUNLER.includes(kalan)) continue
    if (log.kayitlar[`eimza:${c.id}`]) continue // bugun zaten gonderildi
    const dm = safeObj(c.beyan_durumlari)
    const tercih = ['whatsapp', 'mail', 'ikisi', 'yok'].includes(dm.tahakkukGonderim) ? dm.tahakkukGonderim : 'whatsapp'
    if (tercih === 'yok') continue
    const telefonlar = whatsappNumaralari(c)
    const epostalar = epostaAdresleri(c)
    const waKullan = tercih === 'whatsapp' || tercih === 'ikisi'
    const mailKullan = tercih === 'mail' || tercih === 'ikisi'
    if (waKullan && !telefonlar.length && !(mailKullan && epostalar.length)) continue
    if (mailKullan && !epostalar.length && !(waKullan && telefonlar.length)) continue
    const ad = c.company || c.name || c.short_name || 'Müşterimiz'
    const mesaj = [
      `Sayın ${ad}. e-imza/mali mührünüzün bitmesine ${kalan} gün kalmıştır.`,
      'Herhangi bir cezai durumla karşılaşmamak için yenilemeyi unutmayınız.',
      `Son tarih : ${trTarihIso(bitis)}`,
      '',
      VARSAYILAN_IMZA
    ].join('\n')
    gonderimler.push({
      key: `eimza:${c.id}`, clientId: c.id, ad, tur: 'eimza', kanal: tercih,
      telefonlar, epostalar,
      konu: `e-İmza / Mali Mühür Bitiş Hatırlatması — Kalan ${kalan} gün`, mesaj
    })
  }
  if (!gonderimler.length) return { ok: true, gonderilen: 0 }
  const ayar = await ayarlariYukle(supabase, ['smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_from', 'smtp_secure'])
  const sonuclar = [], hatalar = []
  for (const g of gonderimler) {
    try {
      const r = await gonderimYap(env, supabase, ayar, g)
      log.kayitlar[g.key] = { key: g.key, clientId: g.clientId, ad: g.ad, tur: 'eimza', kanal: g.kanal, yapilan: r.yapilan, saat: zaman.saat }
      sonuclar.push({ clientId: g.clientId, ad: g.ad, kanal: g.kanal })
    } catch (e) {
      hatalar.push(`${g.ad}: ${e?.message || e}`)
      // Hata da gunluk loga isaretlenir; ayni gun icerisinde tekrar denenmez (VPS capraz)
      log.kayitlar[g.key] = { key: g.key, clientId: g.clientId, ad: g.ad, tur: 'eimza', kanal: g.kanal, yapilan: [], hata: String(e?.message || e).slice(0, 200), saat: zaman.saat }
    }
  }
  await planJsonYaz(supabase, LOG_KEY, { tarih: zaman.anahtar, kayitlar: log.kayitlar })
  if (sonuclar.length) {
    try {
      await supabase.from('notifications').insert({
        audience: 'admin',
        type: 'eimza_hatirlatma',
        title: 'e-İmza / mali mühür hatırlatması',
        message: `${zaman.tarih} ${zaman.saat}: ${sonuclar.length} mükellefe bitiş hatırlatması gönderildi` + (hatalar.length ? `, ${hatalar.length} hata.` : '.'),
        route: '/admin/ayarlar?tab=otomatik&alt=hatirlatma'
      })
    } catch { /* yoksay */ }
  }
  return { ok: true, gonderilen: sonuclar.length, hatalar: hatalar.slice(0, 10) }
}
