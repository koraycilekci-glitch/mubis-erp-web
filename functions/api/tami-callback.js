// MUBIS - Tami hosted odeme donus sayfasi
// Tami, odeme bitince musteriye successCallbackUrl / failCallbackUrl adresini acar.
// Burada gateway'e GUVENMEYIZ: sonuc, Tami islem sorgu API'si ile DOGRULANIR
// (tamiIslemSorgula). Boylece "basarili" ekranini taklit eden bir istek odeme
// kaydi olusturamaz.
//
// GEREKLI ORTAM DEGISKENLERI:
//   TAMI_MERCHANT_NUMBER, TAMI_TERMINAL_NUMBER, TAMI_SECRET_KEY
//   TAMI_KID, TAMI_K          (islem sorgulama imzasi icin)
//   TAMI_ENV = production | sandbox
import { json, supabaseAdmin } from './_lib.js'
import { tamiIslemSorgula } from './_tami-query.js'

function tamiAyarlari(env) {
  return {
    ortam: String(env?.TAMI_ENV || 'sandbox').trim().toLowerCase() === 'production' ? 'production' : 'sandbox',
    merchantNumber: String(env?.TAMI_MERCHANT_NUMBER || '').trim(),
    terminalNumber: String(env?.TAMI_TERMINAL_NUMBER || '').trim(),
    secretKey: String(env?.TAMI_SECRET_KEY || '').trim(),
    kid: String(env?.TAMI_KID || '').trim(),
    k: String(env?.TAMI_K || '').trim()
  }
}

function sayfa(baslik, mesaj, renk = '#16a34a') {
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${baslik} — MUBiS ERP</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#0b2537;color:#e2e8f0;padding:24px}
.kart{background:#10314a;border:1px solid #1e4a6b;border-radius:20px;padding:32px;max-width:520px;width:100%;text-align:center;
box-shadow:0 20px 60px rgba(0,0,0,.35)}
.ikon{width:64px;height:64px;border-radius:50%;margin:0 auto 18px;display:flex;align-items:center;justify-content:center;
background:${renk}22;border:2px solid ${renk};font-size:30px;color:${renk}}
h1{font-size:20px;margin:0 0 10px;color:#fff}p{font-size:14px;line-height:1.6;color:#a9c2d6;margin:0}
.detay{margin-top:18px;padding:12px;border-radius:10px;background:#0b2537;border:1px solid #1e4a6b;
font-size:12px;color:#7c99b0;font-family:ui-monospace,monospace;word-break:break-all}
</style></head><body><div class="kart">
<div class="ikon">${renk === '#16a34a' ? '✓' : '!'}</div>
<h1>${baslik}</h1><p>${mesaj}</p>
<p style="margin-top:18px;font-size:12px;color:#5f7d94">Bu sayfayı kapatabilirsiniz.</p>
</div></body></html>`
  return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } })
}

// Siparis numarasindan musteri id'sini cikar: MUBIS<clientId>-<zaman>
function musteriIdCoz(orderId) {
  const m = /^MUBIS([0-9]{1,12})-/.exec(String(orderId || ''))
  return m ? Number(m[1]) : null
}

async function islemYap(request, env) {
  const url = new URL(request.url)
  let govde = {}
  if (request.method === 'POST') {
    const ct = request.headers.get('content-type') || ''
    try {
      if (ct.includes('application/json')) govde = await request.json()
      else {
        const t = await request.text()
        try { govde = JSON.parse(t) } catch { govde = Object.fromEntries(new URLSearchParams(t)) }
      }
    } catch { govde = {} }
  }
  const orderId = govde.orderId || govde.orderID || url.searchParams.get('orderId') || url.searchParams.get('orderid') || ''
  const tutar = Number(govde.amount || url.searchParams.get('amount'))
  const tutarGecerli = Number.isFinite(tutar) && tutar > 0

  if (!orderId) {
    return sayfa('Ödeme bilgisi alınamadı', 'Sipariş numarası bulunamadı. Ödemeniz alındıysa muhasebecinizle iletişime geçin.', '#dc2626')
  }
  if (!tutarGecerli) {
    return sayfa('Ödeme doğrulanamadı', 'Tutar bilgisi alınamadığı için işlem doğrulanamadı. Ödemeniz alındıysa muhasebecinizle iletişime geçin.', '#d97706')
  }

  const ayar = tamiAyarlari(env)
  if (!ayar.merchantNumber || !ayar.terminalNumber || !ayar.secretKey || !ayar.kid || !ayar.k) {
    return sayfa('Doğrulama yapılamadı', 'Sunucuda Tami doğrulama bilgileri eksik. Ödemeniz alındıysa muhasebecinizle iletişime geçin.', '#d97706')
  }

  let sonuc
  try {
    sonuc = await tamiIslemSorgula({
      ortam: ayar.ortam,
      merchantNumber: ayar.merchantNumber,
      terminalNumber: ayar.terminalNumber,
      secretKey: ayar.secretKey,
      kid: ayar.kid,
      k: ayar.k,
      orderId,
      expectedAmount: Number(tutarHam) > 0 ? Number(tutarHam) : undefined
    })
  } catch (hata) {
    return sayfa('Ödeme doğrulanamadı', 'İşlem sorgusu tamamlanamadı. Ödemeniz alındıysa muhasebecinizle iletişime geçin.', '#d97706')
  }

  const basarili = sonuc?.status === 'dogrulandi'
  const clientId = musteriIdCoz(orderId)

  if (basarili) {
    // Odeme kaydini best-effort olarak isle (mukerrer korumali)
    try {
      const supabase = supabaseAdmin(env)
      if (supabase && clientId) {
        const { data: mevcut } = await supabase
          .from('payments')
          .select('id')
          .eq('client_id', clientId)
          .eq('aciklama', `Tami online odeme ${orderId}`)
          .maybeSingle()
        if (!mevcut) {
          await supabase.from('payments').insert({
            client_id: clientId,
            tutar: Number(tutarHam) || 0,
            odeme_tipi: 'kredi_karti',
            odeme_kanali: 'tami',
            aciklama: `Tami online odeme ${orderId}`,
            odeme_tarihi: new Date().toISOString().slice(0, 10)
          })
        }
        await supabase.from('notifications').insert({
          audience: 'admin',
          type: 'odeme',
          title: 'Tami online ödeme alındı',
          message: `Sipariş ${orderId} — ${Number(tutarHam) || 0} TL`,
          route: `/admin/odeme-takip`,
          metadata: { orderId, kaynak: 'tami' },
          is_read: false
        })
      }
    } catch { /* kayit kritik degil */ }
    return sayfa('Ödeme başarılı', 'Ödemeniz alındı. Teşekkür ederiz.')
  }

  return sayfa(
    'Ödeme tamamlanmadı',
    `İşlem durumu: ${sonuc?.orderStatus || '-'} / ${sonuc?.paymentStatus || '-'}. Ödemeniz alındıysa muhasebecinizle iletişime geçin.`,
    '#dc2626'
  )
}

export async function onRequestGet({ request, env }) { return islemYap(request, env) }
export async function onRequestPost({ request, env }) { return islemYap(request, env) }
