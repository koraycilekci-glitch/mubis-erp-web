// MUBIS - Tami hosted (linkli) odeme olusturma
// POST /api/tami-payment
// Body: { amount, clientId, customerName?, customerPhone?, description? }
// Yanit: { success, paymentUrl, orderId }
//
// GEREKLI ORTAM DEGISKENLERI (Cloudflare Pages > Settings > Variables and Secrets):
//   TAMI_MERCHANT_NUMBER, TAMI_TERMINAL_NUMBER, TAMI_SECRET_KEY
//   TAMI_ENV = "production" (canli) | "sandbox" (test, varsayilan)
//
// NOT: Tami hosted odeme TELEFON NUMARASI zorunlu tutar (905XXXXXXXXX).
// Musteri kartinda telefon yoksa istek net hata doner.
import { json, supabaseAdmin, normalizePhone } from './_lib.js'
import { tamiOrtakOdemeTokeni } from './_tami.js'

const CALLBACK_URL = 'https://mubiserp.com/api/tami-callback'

function tamiAyarlari(env) {
  const ortam = String(env?.TAMI_ENV || 'sandbox').trim().toLowerCase() === 'production' ? 'production' : 'sandbox'
  return {
    ortam,
    merchantNumber: String(env?.TAMI_MERCHANT_NUMBER || '').trim(),
    terminalNumber: String(env?.TAMI_TERMINAL_NUMBER || '').trim(),
    secretKey: String(env?.TAMI_SECRET_KEY || '').trim()
  }
}

// Tami: 1-36 karakter, basta/sonda alfanumerik, cift ayirici yok
function siparisNo(clientId) {
  const temiz = String(clientId ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 12) || '0'
  return `MUBIS${temiz}-${Date.now()}`
}

export async function onRequestPost({ request, env }) {
  try {
    const govde = await request.json().catch(() => ({}))
    const tutar = Number(govde?.amount)
    const clientId = govde?.clientId

    if (!Number.isFinite(tutar) || tutar <= 0) return json({ error: 'Gecersiz tutar' }, 400)
    if (!Number.isSafeInteger(Math.round(tutar * 100)) || Math.abs(tutar * 100 - Math.round(tutar * 100)) > 1e-7) {
      return json({ error: 'Tutar en fazla iki ondalikli olmalidir' }, 400)
    }

    const ayar = tamiAyarlari(env)
    if (!ayar.merchantNumber || !ayar.terminalNumber || !ayar.secretKey) {
      return json({
        error: 'Tami isyeri bilgileri tanimli degil (TAMI_MERCHANT_NUMBER, TAMI_TERMINAL_NUMBER, TAMI_SECRET_KEY).'
      }, 500)
    }

    // Telefon: istekte yoksa musteri kartindan al (Tami telefonu zorunlu tutuyor)
    let telefon = normalizePhone(govde?.customerPhone)
    if (!/^905\d{9}$/.test(telefon) && clientId != null) {
      try {
        const supabase = supabaseAdmin(env)
        if (supabase) {
          const { data } = await supabase
            .from('clients')
            .select('phone, whatsapp')
            .eq('id', clientId)
            .maybeSingle()
          telefon = normalizePhone(data?.whatsapp || data?.phone)
        }
      } catch { /* telefon bulunamadi */ }
    }
    if (!/^905\d{9}$/.test(telefon)) {
      return json({ error: 'Musterinin telefon numarasi yok veya gecersiz. Tami odemesi icin 5XXXXXXXXX formatinda telefon gerekir.' }, 400)
    }

    const orderId = siparisNo(clientId)
    const { paymentUrl } = await tamiOrtakOdemeTokeni({
      ortam: ayar.ortam,
      merchantNumber: ayar.merchantNumber,
      terminalNumber: ayar.terminalNumber,
      secretKey: ayar.secretKey,
      amount: tutar,
      orderId,
      mobilePhoneNumber: telefon,
      callbackUrl: CALLBACK_URL
    })

    return json({ success: true, paymentUrl, orderId, ortam: ayar.ortam })
  } catch (hata) {
    return json({ error: hata?.message || 'Tami odeme baglantisi olusturulamadi' }, 502)
  }
}

export async function onRequestOptions() {
  return json({ ok: true })
}
