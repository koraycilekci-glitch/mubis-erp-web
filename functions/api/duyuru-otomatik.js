// MUBIS - Duyuru Merkezi > Otomatik Mesaj (admin/personel ucu)
//   GET  -> ayar + bu ayin hatirlatma takvimi (vade gruplari, musteri listeleri, mesaj onizlemeleri, son gonderimler)
//   POST {aksiyon:'ayar', aktif?, secili?, imza?} -> ayari kaydet
//   POST {aksiyon:'gonder'} -> bugunun hatirlatmalarini (son gunu YARIN olan) secili musterilere simdi gonder
//   POST {aksiyon:'sifirla'} -> gonderim kayitlarini temizle (test sonrasi tekrar gonderebilmek icin)
//   POST {aksiyon:'tecilli-eslestir', vkns:[]} -> VKN/TCKN -> musteri eslestirme
//   POST {aksiyon:'musteri-ara', q} -> elle eslestirme icin musteri aramasi
//   POST {aksiyon:'tecilli-plan-kaydet', kayitlar:[{clientId,belgeler,pdf?}]} -> plani (+PDF'i Storage'a) kaydet
//   POST {aksiyon:'tecilli-pdf-url', clientId, belgeNo} -> kayitli plan PDF'i icin gecici gosterim baglantisi
//   POST {aksiyon:'tecilli-gonder', clientId, kanal, belgeNo?} -> plan PDF'lerini WhatsApp/e-posta ile gonder
//
// Otomatik gonderim VPS yardimcisinin her dakika cagirdigi
// /api/hatirlatma-cron?calistir=1 uzerinden _duyuru-otomatik.js icindeki
// duyuruOtomatikCalistir ile yapilir.
import { json, supabaseAdmin, normalizePhone, whatsappNumaralari } from './_lib.js'
import nodemailer from 'nodemailer'
import {
  ayarOku, ayarYaz, duyuruOtomatikDurum, duyuruOtomatikSimdiGonder,
  duyuruOtomatikJwtProfili, duyuruAdminMi, trZaman, DUYURU_LOG_KEY
} from './_duyuru-otomatik.js'
import { planJsonYaz } from './plan-store.js'

async function yetkili(env, request) {
  const supabase = supabaseAdmin(env)
  if (!supabase) return { hata: json({ ok: false, error: 'Supabase kimlik bilgileri eksik' }, 500) }
  const prof = await duyuruOtomatikJwtProfili(supabase, request)
  if (!duyuruAdminMi(prof)) return { hata: json({ ok: false, error: 'yetkisiz' }, 401) }
  return { supabase, prof }
}

export async function onRequestGet({ env, request }) {
  const { supabase, hata } = await yetkili(env, request)
  if (hata) return hata
  const durum = await duyuruOtomatikDurum(supabase, trZaman())
  return json(durum, durum.ok ? 200 : 500)
}

export async function onRequestPost({ env, request }) {
  const { supabase, hata } = await yetkili(env, request)
  if (hata) return hata
  let govde = {}
  try { govde = await request.json() } catch { govde = {} }
  const aksiyon = String(govde.aksiyon || '')

  if (aksiyon === 'ayar') {
    const mevcut = await ayarOku(supabase)
    const yeni = {
      aktif: govde.aktif !== undefined ? govde.aktif === true : mevcut.aktif,
      secili: Array.isArray(govde.secili) ? govde.secili : mevcut.secili,
      imza: typeof govde.imza === 'string' && govde.imza.trim() ? govde.imza : mevcut.imza,
      gonderimSaati: typeof govde.gonderimSaati === 'string' && govde.gonderimSaati.trim() ? govde.gonderimSaati : mevcut.gonderimSaati
    }
    const yazilan = await ayarYaz(supabase, yeni)
    if (!yazilan) return json({ ok: false, error: 'Ayar kaydedilemedi' }, 500)
    return json({ ok: true, ayar: { aktif: yazilan.aktif, secili: yazilan.secili, imza: yazilan.imza, gonderimSaati: yazilan.gonderimSaati } })
  }

  if (aksiyon === 'gonder') {
    const sonuc = await duyuruOtomatikSimdiGonder(env, supabase, {})
    return json(sonuc, sonuc.ok ? 200 : 500)
  }

  if (aksiyon === 'sifirla') {
    await planJsonYaz(supabase, DUYURU_LOG_KEY, { gonderilen: {}, kayitlar: [], son_calisma: null, son_sonuc: null })
    return json({ ok: true })
  }

  // "Kime Ne Mesaj Gitti?" listesinden kayıt silme (whatsapp_logs, hatirlatma_otomatik).
  // Yalnızca otomatik hatırlatma kayıtları silinebilir; başka log türlerine dokunulmaz.
  if (aksiyon === 'gecmis-sil') {
    const id = Number(govde.id)
    if (!Number.isSafeInteger(id) || id <= 0) return json({ ok: false, error: 'Geçersiz kayıt' }, 400)
    const { data, error } = await supabase
      .from('whatsapp_logs')
      .delete()
      .eq('id', id)
      .eq('document_type', 'hatirlatma_otomatik')
      .select('id')
    if (error) return json({ ok: false, error: 'Kayıt silinemedi: ' + (error.message || 'bilinmeyen hata') }, 500)
    if (!data || !data.length) return json({ ok: false, error: 'Kayıt bulunamadı veya silinemedi' }, 404)
    return json({ ok: true, silinen: data.length })
  }

  if (aksiyon === 'gecmis-temizle') {
    const { data, error } = await supabase
      .from('whatsapp_logs')
      .delete()
      .eq('document_type', 'hatirlatma_otomatik')
      .select('id')
    if (error) return json({ ok: false, error: 'Kayıtlar silinemedi: ' + (error.message || 'bilinmeyen hata') }, 500)
    return json({ ok: true, silinen: (data || []).length })
  }

  // ================= TECILLI TAHSILAT ODEME PLANI =================
  // PDF'ler Storage'ta (client-documents/tecilli-plan/<clientId>/...) tutulur;
  // planin kendisi clients.tecilli_plan alaninda durur (belge basina pdfYol).
  if (aksiyon === 'tecilli-eslestir') {
    const vkns = [...new Set((Array.isArray(govde.vkns) ? govde.vkns : [])
      .map(v => String(v || '').replace(/\D/g, '')).filter(v => v.length >= 10))].slice(0, 50)
    if (!vkns.length) return json({ ok: false, error: 'VKN listesi boş' }, 400)
    const { data, error } = await supabase.from('clients')
      .select('id,name,company,short_name,vkn,tc')
      .or(`vkn.in.(${vkns.join(',')}),tc.in.(${vkns.join(',')})`)
      .limit(100)
    if (error) return json({ ok: false, error: 'Eşleştirme sorgusu başarısız' }, 500)
    const eslesen = {}
    for (const c of data || []) {
      for (const v of [String(c.vkn || '').replace(/\D/g, ''), String(c.tc || '').replace(/\D/g, '')]) {
        if (v && vkns.includes(v) && !eslesen[v]) eslesen[v] = { clientId: c.id, ad: c.company || c.name || `#${c.id}` }
      }
    }
    return json({ ok: true, eslesen })
  }

  if (aksiyon === 'musteri-ara') {
    const q = String(govde.q || '').trim().replace(/[%_(),]/g, '').slice(0, 60)
    if (q.length < 2) return json({ ok: false, error: 'En az 2 karakter girin' }, 400)
    const { data, error } = await supabase.from('clients')
      .select('id,name,company,vkn,tc,close_date')
      .or(`name.ilike.%${q}%,company.ilike.%${q}%,vkn.like.${q}*,tc.like.${q}*`)
      .order('name', { ascending: true })
      .limit(25)
    if (error) return json({ ok: false, error: 'Arama başarısız' }, 500)
    return json({ ok: true, adaylar: data || [] })
  }

  if (aksiyon === 'tecilli-plan-kaydet') {
    const kayitlar = Array.isArray(govde.kayitlar) ? govde.kayitlar.slice(0, 20) : []
    if (!kayitlar.length) return json({ ok: false, error: 'Kayıt yok' }, 400)
    const sbUrl = String(env?.VITE_SUPABASE_URL || env?.SUPABASE_URL || 'https://gxuqrxmpgoeyykoolmwv.supabase.co').replace(/\/+$/, '')
    const sbKey = String(env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_SERVICE_KEY || '')
    if (!sbKey) return json({ ok: false, error: 'Sunucu yapılandırması eksik' }, 503)
    const sonuclar = []
    const hatalar = []
    for (const k of kayitlar) {
      const clientId = Number(k?.clientId)
      if (!Number.isSafeInteger(clientId) || clientId <= 0) { hatalar.push('geçersiz müşteri'); continue }
      const { data: client, error: cErr } = await supabase.from('clients')
        .select('id,name,company,tecilli_plan').eq('id', clientId).maybeSingle()
      if (cErr || !client) { hatalar.push(`#${clientId} bulunamadı`); continue }
      const ad = client.company || client.name || `#${clientId}`
      const belgeler = (Array.isArray(k.belgeler) ? k.belgeler : []).map(temizleBelge).filter(Boolean).slice(0, 20)
      if (!belgeler.length) { hatalar.push(`${ad}: plan verisi okunamadı`); continue }
      let pdfBilgi = null
      const b64 = String(k?.pdf?.base64 || '')
      if (b64) {
        if (b64.length > 12 * 1024 * 1024) { hatalar.push(`${ad}: PDF çok büyük`); continue }
        let ikili
        try { ikili = Uint8Array.from(atob(b64), ch => ch.charCodeAt(0)) } catch { hatalar.push(`${ad}: PDF verisi bozuk`); continue }
        if (new TextDecoder().decode(ikili.slice(0, 5)) !== '%PDF-' || ikili.length < 500) { hatalar.push(`${ad}: geçerli PDF değil`); continue }
        const adTemiz = guvenliDosyaAdi(k.pdf.ad || 'tecil-odeme-plani')
        const yol = `tecilli-plan/${clientId}/${adTemiz}.pdf`
        const up = await fetch(`${sbUrl}/storage/v1/object/client-documents/${yol}`, {
          method: 'POST',
          headers: { apikey: sbKey, Authorization: 'Bearer ' + sbKey, 'Content-Type': 'application/pdf', 'x-upsert': 'true' },
          body: ikili
        })
        if (!up.ok) { hatalar.push(`${ad}: PDF depolanamadı (HTTP ${up.status})`); continue }
        pdfBilgi = { pdfYol: yol, pdfAd: adTemiz + '.pdf', pdfBoyut: ikili.length, pdfYuklemeTarihi: new Date().toISOString() }
      }
      let mevcut = client.tecilli_plan
      if (typeof mevcut === 'string') { try { mevcut = JSON.parse(mevcut) } catch { mevcut = [] } }
      if (!Array.isArray(mevcut)) mevcut = Array.isArray(mevcut?.belgeler) ? mevcut.belgeler : []
      // "Odendi" isaretli taksitler yenilemede korunur
      const eskiOdenen = new Map()
      for (const b of mevcut) {
        const no = String(b?.belgeNo || '')
        if (!no) continue
        const tm = new Set((Array.isArray(b?.taksitler) ? b.taksitler : []).filter(t => t?.odenen === true).map(t => Number(t.no)))
        if (tm.size) eskiOdenen.set(no, tm)
      }
      for (const b of belgeler) {
        const tm = eskiOdenen.get(b.belgeNo)
        if (tm) for (const t of b.taksitler) if (tm.has(t.no)) t.odenen = true
      }
      const gelenNo = new Set(belgeler.map(b => b.belgeNo))
      const korunan = mevcut.filter(b => { const no = String(b?.belgeNo || ''); return no && !gelenNo.has(no) })
      const birlesik = [...belgeler.map(b => (pdfBilgi ? { ...b, ...pdfBilgi } : b)), ...korunan]
      const { error: uErr } = await supabase.from('clients')
        .update({ tecilli_plan: birlesik, tecilli_tahsilat: true })
        .eq('id', clientId)
      if (uErr) { hatalar.push(`${ad}: kaydedilemedi (${uErr.message})`); continue }
      sonuclar.push({ clientId, ad, belgeAdedi: belgeler.length, taksitAdedi: belgeler.reduce((s, b) => s + b.taksitler.length, 0), pdf: !!pdfBilgi })
    }
    return json({ ok: sonuclar.length > 0, sonuclar, hatalar }, sonuclar.length ? 200 : 500)
  }

  if (aksiyon === 'tecilli-pdf-url') {
    const clientId = Number(govde.clientId)
    if (!Number.isSafeInteger(clientId) || clientId <= 0) return json({ ok: false, error: 'Geçersiz müşteri' }, 400)
    const sbUrl = String(env?.VITE_SUPABASE_URL || env?.SUPABASE_URL || 'https://gxuqrxmpgoeyykoolmwv.supabase.co').replace(/\/+$/, '')
    const sbKey = String(env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_SERVICE_KEY || '')
    if (!sbKey) return json({ ok: false, error: 'Sunucu yapılandırması eksik' }, 503)
    const { data: client } = await supabase.from('clients').select('id,tecilli_plan').eq('id', clientId).maybeSingle()
    const hedef = tecilliPdfBelgeleri(client, govde.belgeNo).belgeler[0]
    if (!hedef?.pdfYol) return json({ ok: false, error: 'Bu müşteride kayıtlı plan PDF’i yok' }, 404)
    const r = await fetch(`${sbUrl}/storage/v1/object/sign/client-documents/${hedef.pdfYol}`, {
      method: 'POST',
      headers: { apikey: sbKey, Authorization: 'Bearer ' + sbKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: 1800 })
    })
    const j = await r.json().catch(() => ({}))
    const imzali = String(j?.signedURL || '')
    if (!r.ok || !imzali) return json({ ok: false, error: 'Belge bağlantısı oluşturulamadı' }, 502)
    return json({ ok: true, url: imzaUrlMutlakla(sbUrl, imzali), ad: hedef.pdfAd || (hedef.belgeNo + '.pdf') })
  }

  // Plandan belge (veya tüm plan) siler; Storage'daki PDF'ler de kaldırılır.
  if (aksiyon === 'tecilli-plan-sil') {
    const clientId = Number(govde.clientId)
    if (!Number.isSafeInteger(clientId) || clientId <= 0) return json({ ok: false, error: 'Geçersiz müşteri' }, 400)
    const belgeNo = String(govde.belgeNo || '').trim()
    const sbUrl = String(env?.VITE_SUPABASE_URL || env?.SUPABASE_URL || 'https://gxuqrxmpgoeyykoolmwv.supabase.co').replace(/\/+$/, '')
    const sbKey = String(env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_SERVICE_KEY || '')
    if (!sbKey) return json({ ok: false, error: 'Sunucu yapılandırması eksik' }, 503)
    const { data: client, error: cErr } = await supabase.from('clients')
      .select('id,name,company,tecilli_plan').eq('id', clientId).maybeSingle()
    if (cErr || !client) return json({ ok: false, error: 'Müşteri bulunamadı' }, 404)
    let mevcut = client.tecilli_plan
    if (typeof mevcut === 'string') { try { mevcut = JSON.parse(mevcut) } catch { mevcut = [] } }
    if (!Array.isArray(mevcut)) mevcut = Array.isArray(mevcut?.belgeler) ? mevcut.belgeler : []
    if (!mevcut.length) return json({ ok: false, error: 'Kayıtlı ödeme planı yok' }, 404)
    const eslesen = (b) => String(b?.belgeNo || '') === belgeNo
    const silinen = belgeNo ? mevcut.filter(eslesen) : mevcut
    if (belgeNo && !silinen.length) return json({ ok: false, error: 'Belge bulunamadı' }, 404)
    const kalan = belgeNo ? mevcut.filter(b => !eslesen(b)) : []
    // Storage PDF'leri de kaldir; basarisizlik silmeyi engellemez (kayit onemli)
    for (const b of silinen) {
      const yol = String(b?.pdfYol || '')
      if (!yol) continue
      await fetch(`${sbUrl}/storage/v1/object/client-documents/${yol}`, {
        method: 'DELETE', headers: { apikey: sbKey, Authorization: 'Bearer ' + sbKey }
      }).catch(() => {})
    }
    const { error: uErr } = await supabase.from('clients').update({ tecilli_plan: kalan }).eq('id', clientId)
    if (uErr) return json({ ok: false, error: 'Kayıt güncellenemedi: ' + uErr.message }, 500)
    return json({ ok: true, silinen: silinen.length, kalan: kalan.length })
  }

  if (aksiyon === 'tecilli-gonder') {
    const clientId = Number(govde.clientId)
    if (!Number.isSafeInteger(clientId) || clientId <= 0) return json({ ok: false, error: 'Geçersiz müşteri' }, 400)
    const kanal = ['whatsapp', 'mail', 'ikisi'].includes(govde.kanal) ? govde.kanal : 'whatsapp'
    const sbUrl = String(env?.VITE_SUPABASE_URL || env?.SUPABASE_URL || 'https://gxuqrxmpgoeyykoolmwv.supabase.co').replace(/\/+$/, '')
    const sbKey = String(env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_SERVICE_KEY || '')
    if (!sbKey) return json({ ok: false, error: 'Sunucu yapılandırması eksik' }, 503)
    const { data: client, error: cErr } = await supabase.from('clients')
      .select('id,name,company,short_name,phone,whatsapp,phonenumbers,email,tecilli_plan').eq('id', clientId).maybeSingle()
    if (cErr || !client) return json({ ok: false, error: 'Müşteri bulunamadı' }, 404)
    const { belgeler: hedefler, uyari } = tecilliPdfBelgeleri(client, govde.belgeNo)
    if (!hedefler.length) return json({ ok: false, error: uyari || 'Kayıtlı ödeme planı PDF’i yok — önce yükleyin' }, 400)
    const ad = client.company || client.name || 'Değerli Müşterimiz'
    const ayar = await ayarOku(supabase)
    const mesaj = `Sayın ${ad},\n\nEkli dosyalarda vergi dairesince taksitlendirilen (tecilli) borçlarınıza ait ödeme planları bilgilerinize sunulmuştur.\nTaksit son ödeme tarihlerini dikkatelemenizi rica ederiz.\n\n${ayar.imza}`

    // Kayitli PDF'leri bir kez oku (hem WhatsApp URL'i hem mail eki icin)
    const pdfVerileri = []
    for (const b of hedefler) {
      const r = await fetch(`${sbUrl}/storage/v1/object/client-documents/${b.pdfYol}`, {
        headers: { apikey: sbKey, Authorization: 'Bearer ' + sbKey }
      })
      if (!r.ok) { pdfVerileri.push({ belge: b, hata: `HTTP ${r.status}` }); continue }
      pdfVerileri.push({ belge: b, buf: new Uint8Array(await r.arrayBuffer()) })
    }
    const okPdf = pdfVerileri.filter(p => p.buf)
    if (!okPdf.length) return json({ ok: false, error: 'Plan PDF’leri okunamadı: ' + pdfVerileri.map(p => p.hata).join(', ') }, 502)

    const yapilan = []
    const gonderimHatalari = []
    const simdi = new Date().toISOString()
    const yil = new Date().getUTCFullYear()
    const ay = new Date().getUTCMonth() + 1
    const logYaz = async (alanlar) => {
      try {
        await supabase.from('whatsapp_logs').insert({
          client_id: clientId, beyan_type: 'tecilli', year: yil, month: ay,
          document_type: 'tecilli_odeme_plani', message_id: '', sent_at: simdi, ...alanlar
        })
      } catch { /* log kritik degil */ }
    }

    if (kanal === 'whatsapp' || kanal === 'ikisi') {
      const hedefUrl = String(env?.YARDIMCI_URL || '').replace(/\/+$/, '')
      const anahtar = String(env?.MUBIS_SUNUCU_ANAHTARI || '')
      const telefonlar = whatsappNumaralari(client)
      if (!hedefUrl || !anahtar) gonderimHatalari.push('VPS yardımcı adresi yapılandırılmamış')
      else if (!telefonlar.length) gonderimHatalari.push('telefon yok')
      else {
        let basarili = 0
        for (const tel of telefonlar) {
          for (const p of okPdf) {
            // VPS dosyayi URL'den indirir: kisa omurlu imzali baglanti
            const sr = await fetch(`${sbUrl}/storage/v1/object/sign/client-documents/${p.belge.pdfYol}`, {
              method: 'POST',
              headers: { apikey: sbKey, Authorization: 'Bearer ' + sbKey, 'Content-Type': 'application/json' },
              body: JSON.stringify({ expiresIn: 1800 })
            })
            const sj = await sr.json().catch(() => ({}))
            let url = String(sj?.signedURL || '')
            if (!sr.ok || !url) { gonderimHatalari.push(`bağlantı hatası (${p.belge.belgeNo})`); continue }
            if (!url.startsWith('http')) url = sbUrl + (/^\/storage\//.test(url) ? '' : '/storage/v1') + url
            try {
              const r = await fetch(`${hedefUrl}/is`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-mubis-key': anahtar },
                body: JSON.stringify({ is: 'whatsapp-web-gonder', telefon: normalizePhone(tel), mesaj, dosya: { url, ad: p.belge.pdfAd || (p.belge.belgeNo + '.pdf') } }),
                signal: AbortSignal.timeout(5 * 60 * 1000)
              })
              const j = await r.json().catch(() => ({}))
              const basariliMi = j?.success && j?.ok !== false
              await logYaz({ phone: normalizePhone(tel), email: '', channel: 'whatsapp', status: basariliMi ? 'sent' : 'failed', error_message: basariliMi ? '' : (j?.error || j?.not || `HTTP ${r.status}`) })
              if (basariliMi) basarili += 1
              else gonderimHatalari.push(j?.error || j?.not || `WhatsApp hata (${r.status})`)
            } catch (e) {
              await logYaz({ phone: normalizePhone(tel), email: '', channel: 'whatsapp', status: 'failed', error_message: e?.message || 'VPS hatası' })
              gonderimHatalari.push(e?.message || 'WhatsApp gönderilemedi')
            }
          }
        }
        if (basarili) yapilan.push('WhatsApp')
      }
    }

    if (kanal === 'mail' || kanal === 'ikisi') {
      const adres = String(client.email || '').trim()
      const smtp = {}
      try {
        const { data } = await supabase.from('app_settings').select('key,value').eq('office_id', 1)
          .in('key', ['smtp_host', 'smtp_port', 'smtp_user', 'smtp_pass', 'smtp_from', 'smtp_secure'])
        ;(data || []).forEach(r => { smtp[r.key] = r.value })
      } catch { /* asagida hata verilir */ }
      if (!adres) gonderimHatalari.push('e-posta adresi yok')
      else if (!smtp.smtp_host || !smtp.smtp_user || !smtp.smtp_pass) gonderimHatalari.push('SMTP ayarları eksik')
      else {
        try {
          const port = parseInt(String(smtp.smtp_port || '587'), 10)
          const transporter = nodemailer.createTransport({
            host: smtp.smtp_host, port,
            secure: String(smtp.smtp_secure) === 'true' || port === 465,
            auth: { user: smtp.smtp_user, pass: smtp.smtp_pass }
          })
          await transporter.sendMail({
            from: smtp.smtp_from || smtp.smtp_user,
            to: adres,
            subject: 'Tecilli Borç Ödeme Planı - MUBiS',
            text: mesaj,
            html: `<p>${mesaj.replace(/\n/g, '<br/>')}</p>`,
            attachments: okPdf.map(p => ({ filename: p.belge.pdfAd || (p.belge.belgeNo + '.pdf'), content: Buffer.from(p.buf), contentType: 'application/pdf' }))
          })
          await logYaz({ phone: '', email: adres, channel: 'email', status: 'sent', error_message: '' })
          yapilan.push('e-posta')
        } catch (e) {
          await logYaz({ phone: '', email: adres, channel: 'email', status: 'failed', error_message: e?.message || 'E-posta hatası' })
          gonderimHatalari.push(e?.message || 'E-posta gönderilemedi')
        }
      }
    }

    if (!yapilan.length) return json({ ok: false, error: gonderimHatalari.join(' | ') || 'gönderim yapılamadı' }, 500)
    return json({ ok: true, yapilan, adet: okPdf.length, hatalar: gonderimHatalari.slice(0, 5) })
  }

  return json({ ok: false, error: 'bilinmeyen aksiyon' }, 400)
}

// ---- Tecilli plan yardimcilari (duyuru-otomatik icine ozel) ----
// Supabase imzali baglanti ya tam URL ya da "/object/sign/..." ya da
// "/storage/v1/object/sign/..." seklinde donebilir; hepsini mutlak URL yapar.
function imzaUrlMutlakla(sbUrl, imzali) {
  const s = String(imzali || '')
  if (!s) return ''
  if (/^https?:\/\//i.test(s)) return s
  if (/^\/storage\//.test(s)) return sbUrl + s
  return sbUrl + '/storage/v1' + (s.startsWith('/') ? '' : '/') + s
}

function guvenliDosyaAdi(metin) {
  const tr = { ğ: 'g', Ğ: 'g', ı: 'i', İ: 'i', ş: 's', Ş: 's', ö: 'o', Ö: 'o', ü: 'u', Ü: 'u', ç: 'c', Ç: 'c' }
  const cevrilmis = String(metin || '').replace(/[ğĞıİşŞöÖüÜçÇ]/g, ch => tr[ch] || ch)
  const temiz = cevrilmis.replace(/\.pdf$/i, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '').slice(0, 100)
  return temiz || 'tecil-odeme-plani'
}

function temizleTaksit(t) {
  const no = Number(t?.no)
  const vade = String(t?.vade || '')
  if (!Number.isSafeInteger(no) || no <= 0 || no > 240 || !/^\d{4}-\d{2}-\d{2}$/.test(vade)) return null
  const sayi = (v) => Math.max(0, Math.min(1e12, Number(v) || 0))
  const asil = sayi(t?.asil)
  const faiz = sayi(t?.faiz)
  const toplam = sayi(t?.toplam ?? t?.tutar) || asil + faiz
  const taksit = { no, vade, asil, faiz, toplam, tutar: toplam }
  if (t?.ay) taksit.ay = String(t.ay).replace(/[^\w/ÇĞİÖŞÜçğıöşü ]/g, '').slice(0, 20)
  if (t?.odenen === true) taksit.odenen = true
  return taksit
}

function temizleBelge(b) {
  const belgeNo = String(b?.belgeNo || '').replace(/[^\w.-]/g, '').slice(0, 40)
  const taksitler = (Array.isArray(b?.taksitler) ? b.taksitler : []).map(temizleTaksit).filter(Boolean).slice(0, 240)
  if (!belgeNo || !taksitler.length) return null
  const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n)
  return {
    belgeNo,
    vergiDairesi: str(b?.vergiDairesi, 80),
    borcluUnvan: str(b?.borcluUnvan, 160),
    vkn: String(b?.vkn || '').replace(/\D/g, '').slice(0, 11),
    tecilMüracaatTarihi: str(b?.tecilMüracaatTarihi, 10),
    anaBorc: Math.max(0, Math.min(1e13, Number(b?.anaBorc) || 0)),
    taksitSayisi: taksitler.length,
    toplamTutar: taksitler.reduce((s, t) => s + t.toplam, 0),
    kaynak: str(b?.kaynak, 40) || 'manuel',
    taksitler
  }
}

// Musterinin planindan PDF'i olan belgeleri (istege bagli belgeNo filtresiyle) dondurur.
function tecilliPdfBelgeleri(client, belgeNoFiltre) {
  let arr = client?.tecilli_plan
  if (typeof arr === 'string') { try { arr = JSON.parse(arr) } catch { arr = [] } }
  if (!Array.isArray(arr)) arr = Array.isArray(arr?.belgeler) ? arr.belgeler : []
  let belgeler = arr.filter(b => b && String(b?.pdfYol || '').startsWith('tecilli-plan/'))
  const filtre = String(belgeNoFiltre || '').trim()
  if (filtre) belgeler = belgeler.filter(b => String(b?.belgeNo || '') === filtre)
  const uyari = !arr.length ? 'Ödeme planı kaydı yok — önce yükleyin'
    : !belgeler.length ? (filtre ? 'Bu belgenin PDF’i kayıtlı değil' : 'Planlarda PDF yok — önce ödeme planı PDF’lerini yükleyin')
    : ''
  return { belgeler, uyari }
}
