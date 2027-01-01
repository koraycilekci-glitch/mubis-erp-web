// MUBIS - ILAN/REKLAM + CEVRE TEMIZLIK VERGISI hatirlatmasi (Cloudflare Pages Function)
// VPS gunluk gorev listesi her gun saat 10:00'dan sonra POST ile tetikler
// (gib-yardimci-sunucu GUNLUK_GOREVLER — "ilanCevre").
//
// Takvim (Türkiye saati):
//   * Ilan/Reklam Vergisi        : hatirlatma 15 Ocak ve 30 Ocak  — son odeme 31 Ocak
//   * Cevre Temizlik 1. taksit   : hatirlatma 15 Mayis ve 29 Mayis — son odeme 31 Mayis
//   * Cevre Temizlik 2. taksit   : hatirlatma 15 Kasim ve 29 Kasim — son odeme 30 Kasim
//   * Tecilli Tahsilat/Yapilandirma: her ayin 20'si ve ay sonundan 1 gun once —
//     son gun ayin son gunu (hafta sonu/tatilse ilk is gunu). Mustik anahtari
//     beyan_durumlari.tecilliHatirlatma — VARSAYILAN KAPALI (acikca true ise gonderilir).
// Son odeme hafta sonu/resmî tatile denk gelirse "takip eden ilk is günü" yazilir.
//
// Kanal: musterinin "Tahakkuk Gonderim Sekli" (clients.beyan_durumlari.tahakkukGonderim:
// whatsapp | mail | ikisi | yok; secilmemisse varsayilan whatsapp). WhatsApp VPS
// yarimcisi uzerinden, e-posta SMTP ile gonderilir (hatirlatma-cron.js ile ayni yontem).
// Mustik baglama anahtarlari: clients.beyan_durumlari.ilanReklamHatirlatma /
// .cevreTemizlikHatirlatma — VARSAYILAN ACIK (false yapilmadikca gonderilir).
// Mukerrer engeli: beyan_durumlari._ilanCevreGonderildi dizi-
//   ornek: "ilan-2027-15", "cevre1-2027-29"
import nodemailer from 'nodemailer'
import { json, supabaseAdmin, normalizePhone, whatsappNumaralari, epostaAdresleri } from './_lib.js'

const IMZA = 'SMMM Aziz Koray Çilekci'
const AY_ADLARI = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
// Resmî tatiller (sabit tarihli) — hafta sonu ile birlikte son ödeme kaymasinda dikkate alinir
const RESMI_TATILLER = ['01-01', '04-23', '05-01', '07-15', '08-30', '10-28', '10-29']

function trZaman() {
  const parcalar = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date())
  const al = (t) => (parcalar.find(p => p.type === t)?.value || '')
  return { yil: Number(al('year')), ay: Number(al('month')), gun: Number(al('day')), saat: Number(al('hour')) }
}

function gunTR(d) {
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`
}

// Baz son odeme tarihini hafta sonu / resmî tatil degilse aynen, degilse takip
// eden ilk is gunune kaydirarak dondurur. { tarih, kaydidi }
function sonOdemeKaydir(yil, ayIdx, gun) {
  const d = new Date(Date.UTC(yil, ayIdx, gun))
  let kaydidi = false
  for (let i = 0; i < 10; i++) {
    const mmdd = `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
    const haftaSonu = d.getUTCDay() === 0 || d.getUTCDay() === 6
    if (!haftaSonu && !RESMI_TATILLER.includes(mmdd)) break
    d.setUTCDate(d.getUTCDate() + 1)
    kaydidi = true
  }
  return { tarih: new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()), kaydidi }
}

// Bugunun hatirlatma gunu mu? -> { tur, yil, bazAy, bazGun, taksit, baslik, konu } | null
function slotBul(z) {
  if (z.ay === 1 && (z.gun === 15 || z.gun === 30)) {
    return { tur: 'ilan', anahtar: `ilan-${z.yil}-${z.gun}`, yil: z.yil, bazAy: 0, bazGun: 31, taksit: null, baslik: 'İlan ve Reklam Vergisi', konu: `İlan ve Reklam Vergisi Hatırlatması - ${z.yil}` }
  }
  if (z.ay === 5 && (z.gun === 15 || z.gun === 29)) {
    return { tur: 'cevre1', anahtar: `cevre1-${z.yil}-${z.gun}`, yil: z.yil, bazAy: 4, bazGun: 31, taksit: '1. taksitini', baslik: 'Çevre Temizlik Vergisi (1. Taksit)', konu: `Çevre Temizlik Vergisi 1. Taksit Hatırlatması - ${z.yil}` }
  }
  if (z.ay === 11 && (z.gun === 15 || z.gun === 29)) {
    return { tur: 'cevre2', anahtar: `cevre2-${z.yil}-${z.gun}`, yil: z.yil, bazAy: 10, bazGun: 30, taksit: '2. taksitini', baslik: 'Çevre Temizlik Vergisi (2. Taksit)', konu: `Çevre Temizlik Vergisi 2. Taksit Hatırlatması - ${z.yil}` }
  }
  // Tecilli Tahsilat ve Yapilandirma: her ayin 20'si ve ayin son gununden
  // 1 gun once (31 cekse 30, 30 cekse 29, 28 cekse 27). Son gun = ay sonu.
  const aySonu = new Date(Date.UTC(z.yil, z.ay, 0)).getUTCDate()
  if (z.gun === 20 || z.gun === aySonu - 1) {
    return { tur: 'tecilli', anahtar: `tecilli-${z.yil}-${String(z.ay).padStart(2, '0')}-${z.gun}`, yil: z.yil, bazAy: z.ay - 1, bazGun: aySonu, taksit: null, baslik: 'Tecilli Tahsilat ve Yapılandırma', konu: `Tecilli Tahsilat ve Yapılandırma Hatırlatması - ${AY_ADLARI[z.ay - 1]} ${z.yil}` }
  }
  return null
}

function mesajUret(slot, ad) {
  // Son odeme hafta sonu/tatile denk geliyorsa tarih zaten ilk is gunune kaydirildi;
  // mesajda yalnizca kaydirilmis tarih yazilir (parantezli aciklama kullanilmaz).
  const { tarih } = sonOdemeKaydir(slot.yil, slot.bazAy, slot.bazGun)
  const sonTr = gunTR(tarih)
  if (slot.tur === 'tecilli') {
    return `Sayın ${ad},\nTecilli Tahsilat ve Yapılandırma ödemenizi unutmayınız.\nSon gün ${sonTr}.\n${IMZA} MUBİSERP`
  }
  const govde = slot.tur === 'ilan'
    ? `Sayın ${ad},\n${slot.yil} yılına ait ilgili belediyeye ödenecek ilan/reklam vergisi ödemenizi unutmayın.\nSon ödeme ${sonTr}.`
    : `Sayın ${ad},\n${slot.yil} yılına ait çevre temizlik vergisi ${slot.taksit} ${sonTr} tarihine kadar ilgili belediyeye ödemeyi unutmayınız.`
  return `${govde}\n${IMZA}`
}

function musteriAktifMi(c) {
  // Kapanis/devir karsilastirmasi Turkiye tarihine gore (Cloudflare UTC calisir)
  const bugun = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date())
  const kapanis = String(c.close_date || '').slice(0, 10)
  if (kapanis && kapanis <= bugun) return false
  const devir = String(c.transfer_out_date || '').slice(0, 10)
  if (devir && devir <= bugun) return false
  return true
}

const safeDizi = (v) => Array.isArray(v) ? v : []

export async function onRequestGet({ request, env }) {
  // Tarayicidan kontrol: ?test=<GGAA|ilan|cevre1|cevre2> — gondermeden mesaj onizleme
  const u = new URL(request.url)
  const z = trZaman()
  const test = u.searchParams.get('test')
  const slot = slotBul(z) || (test ? (test === 'tecilli'
    ? { tur: 'tecilli', anahtar: `test-${z.yil}-${z.gun}`, yil: z.yil, bazAy: z.ay - 1, bazGun: new Date(Date.UTC(z.yil, z.ay, 0)).getUTCDate() }
    : {
      tur: test === 'ilan' ? 'ilan' : (test === 'cevre2' ? 'cevre2' : 'cevre1'),
      anahtar: `test-${z.yil}-${z.gun}`, yil: z.yil,
      bazAy: test === 'ilan' ? 0 : (test === 'cevre2' ? 10 : 4),
      bazGun: test === 'ilan' ? 31 : (test === 'cevre2' ? 30 : 31),
      taksit: test === 'cevre2' ? '2. taksitini' : (test === 'ilan' ? null : '1. taksitini')
    }) : null)
  return json({
    ok: true, trTarih: `${z.gun}.${z.ay}.${z.yil} ${z.saat}:00`,
    aktifSlot: slot ? { tur: slot.tur, anahtar: slot.anahtar } : null,
    onizleme: slot ? mesajUret(slot, 'Örnek Müşteri') : null,
    anahtarCheck: Boolean(env?.YARDIMCI_URL && env?.MUBIS_SUNUCU_ANAHTARI)
  })
}

export async function onRequestPost({ env }) {
  const supabase = supabaseAdmin(env)
  if (!supabase) return json({ success: false, error: 'Supabase credentials missing' }, 500)

  const z = trZaman()
  const slot = slotBul(z)
  if (!slot) return json({ success: true, gonderilmedi: 'hatirlatma-gunu-degil', trTarih: `${z.gun}.${z.ay}.${z.yil}` })

  try {
    const { data: ayarSatirlari } = await supabase.from('app_settings').select('key, value')
      .in('key', ['smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_from', 'smtp_secure'])
    const ayar = {}
    ;(ayarSatirlari || []).forEach(r => { if (r.value) ayar[r.key] = r.value })
    let transporter = null
    if (ayar.smtp_host && ayar.smtp_user && ayar.smtp_pass) {
      const port = parseInt(ayar.smtp_port || '587', 10)
      transporter = nodemailer.createTransport({
        host: ayar.smtp_host, port,
        secure: String(ayar.smtp_secure) === 'true' || port === 465,
        auth: { user: ayar.smtp_user, pass: ayar.smtp_pass }
      })
    }

    const { data: clients, error: cErr } = await supabase.from('clients')
      .select('id, name, short_name, company, email, emails, phone, phonenumbers, close_date, transfer_out_date, beyan_durumlari')
    if (cErr) throw cErr

    const yardimci = String(env?.YARDIMCI_URL || '').replace(/\/+$/, '')
    const anahtar = String(env?.MUBIS_SUNUCU_ANAHTARI || '')
    const gonderilen = []
    const hatalar = []
    let atlanan = 0

    for (const c of (clients || [])) {
      if (!musteriAktifMi(c)) { atlanan++; continue }
      const dm = (c.beyan_durumlari && typeof c.beyan_durumlari === 'object') ? c.beyan_durumlari : {}
      // Mustik anahtari — ilan/cevre VARSAYILAN ACIK (false ise kapali);
      // tecilli VARSAYILAN KAPALI (acikca true ise gonderilir).
      const izin = slot.tur === 'tecilli' ? dm.tecilliHatirlatma === true : slot.tur === 'ilan' ? dm.ilanReklamHatirlatma !== false : dm.cevreTemizlikHatirlatma !== false
      if (!izin) { atlanan++; continue }
      // Mukerrer engeli: ayni yil + ayni hatirlatma gunu bir kez gonderilir
      const gonderilenler = safeDizi(dm._ilanCevreGonderildi)
      if (gonderilenler.includes(slot.anahtar)) { atlanan++; continue }

      const tercih = ['whatsapp', 'mail', 'ikisi', 'yok'].includes(dm.tahakkukGonderim) ? dm.tahakkukGonderim : 'whatsapp'
      if (tercih === 'yok') { atlanan++; continue }
      const telefonlar = whatsappNumaralari(c)
      const epostalar = epostaAdresleri(c)
      const waKullan = tercih === 'whatsapp' || tercih === 'ikisi'
      const mailKullan = tercih === 'mail' || tercih === 'ikisi'
      if ((!waKullan || !telefonlar.length) && (!mailKullan || !epostalar.length)) { atlanan++; continue }

      const ad = c.company || c.name || c.short_name || 'Müşterimiz'
      const mesaj = mesajUret(slot, ad)
      const logTuru = slot.tur === 'ilan' ? 'ilan_reklam' : slot.tur === 'tecilli' ? 'tecilli_yapilandirma' : 'cevre_temizlik'
      const logBelgeTuru = slot.tur === 'tecilli' ? 'tecilli_hatirlatma' : 'ilan_cevre_hatirlatma'
      let waDurum = '—', mailDurum = '—'
      let denendi = false

      if (waKullan && telefonlar.length) {
        denendi = true
        let basarili = 0, sonHata = ''
        for (const tel of telefonlar) {
          try {
            const r = await fetch(`${yardimci}/is`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-mubis-key': anahtar },
              body: JSON.stringify({ is: 'whatsapp-web-gonder', telefon: normalizePhone(tel), mesaj }),
              signal: AbortSignal.timeout(5 * 60 * 1000)
            })
            const j = await r.json().catch(() => ({}))
            const ok = j?.success && j?.ok !== false
            await supabase.from('whatsapp_logs').insert({
              client_id: c.id, beyan_type: logTuru,
              year: slot.yil, month: z.ay, document_type: logBelgeTuru,
              phone: normalizePhone(tel), email: '', channel: 'whatsapp',
              message_id: '', status: ok ? 'sent' : 'failed', sent_at: new Date().toISOString()
            }).then(() => null, () => null)
            if (ok) basarili++
            else sonHata = j?.error || j?.reason || j?.not || `WhatsApp hata (${r.status})`
          } catch (e) { sonHata = e?.message || 'WhatsApp gönderilemedi' }
        }
        waDurum = basarili ? 'gonderildi' : `hata: ${sonHata}`
        if (!basarili && sonHata) hatalar.push(`${ad}/wa: ${sonHata}`)
      }

      if (mailKullan && epostalar.length && transporter) {
        denendi = true
        let basarili = 0, sonHata = ''
        for (const adres of epostalar) {
          try {
            await transporter.sendMail({
              from: ayar.smtp_from || ayar.smtp_user, to: adres, subject: slot.konu, text: mesaj,
              html: `<p>${mesaj.replace(/\n/g, '<br/>')}</p>`
            })
            basarili++
            await supabase.from('whatsapp_logs').insert({
              client_id: c.id, beyan_type: logTuru,
              year: slot.yil, month: z.ay, document_type: logBelgeTuru,
              phone: '', email: adres, channel: 'email',
              message_id: '', status: 'sent', sent_at: new Date().toISOString()
            }).then(() => null, () => null)
          } catch (e) { sonHata = e?.message || 'E-posta gönderilemedi' }
        }
        mailDurum = basarili ? 'gonderildi' : `hata: ${sonHata}`
        if (!basarili && sonHata) hatalar.push(`${ad}/mail: ${sonHata}`)
      } else if (mailKullan && epostalar.length && !transporter) {
        mailDurum = 'hata: SMTP ayarları eksik'
      }

      // Bayrak: denendiyse bir daha gonderme (kismen basarisizda tekrar spam olmasin)
      if (denendi) {
        const guncelDm = (c.beyan_durumlari && typeof c.beyan_durumlari === 'object') ? c.beyan_durumlari : {}
        guncelDm._ilanCevreGonderildi = [...safeDizi(guncelDm._ilanCevreGonderildi), slot.anahtar].slice(-12)
        await supabase.from('clients').update({ beyan_durumlari: guncelDm }).eq('id', c.id)
        gonderilen.push({ ad, kanal: tercih, whatsapp: waDurum, mail: mailDurum })
      } else atlanan++
    }

    return json({ success: true, slot: slot.anahtar, trTarih: `${z.gun}.${z.ay}.${z.yil}`, gonderilenSayisi: gonderilen.length, atlanan, gonderilen: gonderilen.slice(0, 50), hatalar: hatalar.slice(0, 10) })
  } catch (err) {
    return json({ success: false, error: err?.message || String(err) }, 500)
  }
}
