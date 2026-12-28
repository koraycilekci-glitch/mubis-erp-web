import { json, supabaseAdmin, whatsappNumaralari } from './_lib.js'

async function anahtarDogrula(beklenen, gelen) {
  if (typeof beklenen !== 'string' || beklenen.length < 32 || typeof gelen !== 'string' || !gelen || gelen.length > 512) return false
  const encoder = new TextEncoder()
  const [ilk, ikinci] = await Promise.all([beklenen, gelen].map(value => crypto.subtle.digest('SHA-256', encoder.encode(value))))
  const a = new Uint8Array(ilk)
  const b = new Uint8Array(ikinci)
  let fark = 0
  for (let index = 0; index < a.length; index++) fark |= a[index] ^ b[index]
  return fark === 0
}

export async function onRequest({ env, request }) {
  const supabase = supabaseAdmin(env)
  const officeId = String(env?.YARDIMCI_OFFICE_ID || '').trim()
  if (!supabase || !/^[1-9]\d*$/.test(officeId)) return json({ error: 'Sunucu yapılandırması eksik' }, 503, { 'Cache-Control': 'no-store' })
  const url = new URL(request.url)
  const sunucu = request.method === 'PATCH' || (request.method === 'GET' && url.searchParams.get('sunucu') === '1' && !url.searchParams.has('ui'))
  // 2.8.423: ETEBLIGAT_CRON_ENABLED yalnızca OTOMATİK ÇALIŞMAYI (sunucu/VPS
  // poller) durdurur. Admin arayüzünden plan kaydetme/silme/okuma her zaman
  // çalışmalıdır; aksi halde "Plan kaydedilemedi: güvenlik çalışması..."
  // hatası alınıyordu ve plan hiç kaydedilemiyordu.
  if (sunucu && env?.ETEBLIGAT_CRON_ENABLED !== 'true') {
    return new Response(JSON.stringify({ error: 'e-Tebligat otomatik sorgusu güvenlik çalışması nedeniyle geçici olarak durduruldu.', durduruldu: true }), {
      status: 503,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
    })
  }
  if (sunucu) {
    if (!await anahtarDogrula(env.ETEBLIGAT_CRON_KEY, request.headers.get('x-etebligat-cron-key'))) return json({ error: 'Yetkisiz' }, 401, { 'Cache-Control': 'no-store' })
  } else {
    if (!['GET', 'POST', 'DELETE'].includes(request.method) || (request.method === 'GET' && (url.searchParams.get('ui') !== '1' || url.searchParams.has('sunucu')))) return json({ error: 'Yöntem desteklenmiyor' }, 405, { 'Cache-Control': 'no-store' })
    const token = (request.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1]
    if (!token) return json({ error: 'Oturum gerekli' }, 401, { 'Cache-Control': 'no-store' })
    try {
      const { data, error } = await supabase.auth.getUser(token)
      if (error || !data?.user) return json({ error: 'Oturum geçersiz' }, 401, { 'Cache-Control': 'no-store' })
      const { data: profile, error: profileError } = await supabase.from('profiles').select('role,office_id').eq('id', data.user.id).maybeSingle()
      if (profileError) return json({ error: 'Yetki doğrulanamadı' }, 503, { 'Cache-Control': 'no-store' })
      if (!profile || !['super_admin', 'admin', 'personel'].includes(profile.role) || (profile.role !== 'super_admin' && String(profile.office_id) !== officeId)) return json({ error: 'Yetkisiz' }, 403, { 'Cache-Control': 'no-store' })
    } catch {
      return json({ error: 'Yetki doğrulanamadı' }, 503, { 'Cache-Control': 'no-store' })
    }
  }
  const handlers = { GET: onRequestGet, POST: onRequestPost, PATCH: onRequestPatch, DELETE: onRequestDelete }
  const handler = handlers[request.method]
  if (!handler) return json({ error: 'Yöntem desteklenmiyor' }, 405, { 'Cache-Control': 'no-store' })
  const response = await handler({ env, request, supabase, officeId })
  response.headers.set('Cache-Control', 'no-store')
  return response
}

async function ofisMusterileri(supabase, officeId, alanlar) {
  const musteriler = []
  for (let baslangic = 0; ; baslangic += 1000) {
    const { data, error } = await supabase.from('clients').select(alanlar).eq('office_id', officeId).range(baslangic, baslangic + 999)
    if (error || !Array.isArray(data)) throw new Error('Müşteri yetkileri doğrulanamadı')
    musteriler.push(...data)
    if (data.length < 1000) return musteriler
  }
}

async function onRequestGet({ request, supabase, officeId }) {
  const url = new URL(request.url)
  const sunucuIstegi = url.searchParams.get('sunucu') === '1'
  let clientSatirlari
  try {
    clientSatirlari = await ofisMusterileri(supabase, officeId, sunucuIstegi ? 'id,name,dvs_username,dvs_password' : 'id,name')
  } catch { return json({ error: 'Müşteri yetkileri doğrulanamadı' }, 503) }
  if (!clientSatirlari.length) return json({ ok: true, planlar: [] })
  const { data: planSatirlari, error } = await supabase.from('etebligat_cron').select('id,client_id,gunler,saat,tekrar,aktif,son_calisma').in('client_id', clientSatirlari.map(client => client.id)).order('id', { ascending: true })
  if (error) return json({ error: 'Planlar alınamadı' }, 503)
  const clientMap = new Map((clientSatirlari || []).map(c => [String(c.id), c]))
  const planlar = (planSatirlari || []).map(p => {
    const c = clientMap.get(String(p.client_id)) || {}
    return {
      id: p.id,
      client_id: p.client_id,
      client_name: c.name || '',
      dvs_username: sunucuIstegi ? (c.dvs_username || '') : '',
      dvs_password: sunucuIstegi ? (c.dvs_password || '') : '',
      gunler: Array.isArray(p.gunler) ? p.gunler : [],
      saat: p.saat || '09:00',
      tekrar: p.tekrar !== false,
      aktif: p.aktif !== false,
      son_calisma: p.son_calisma || null
    }
  })
  return json({ ok: true, planlar })
}

async function onRequestPost({ request, supabase, officeId }) {
  let body = {}
  try { body = await request.json() } catch { return json({ error: 'gecersiz govde' }, 400) }
  const clientIds = Array.isArray(body.client_ids) ? [...new Set(body.client_ids.map(Number))] : []
  const gunler = Array.isArray(body.gunler) ? [...new Set(body.gunler.map(Number))] : []
  const saat = String(body.saat || '09:00')
  const tekrar = body.tekrar !== false
  if (!clientIds.length || clientIds.some(id => !Number.isSafeInteger(id) || id <= 0)) return json({ error: 'gecersiz musteri secimi' }, 400)
  if (!gunler.length || gunler.some(gun => !Number.isInteger(gun) || gun < 0 || gun > 6)) return json({ error: 'gecersiz gun secimi' }, 400)
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(saat)) return json({ error: 'gecersiz saat' }, 400)
  const { data: clients, error: clientError } = await supabase.from('clients').select('id').eq('office_id', officeId).in('id', clientIds)
  if (clientError || !Array.isArray(clients)) return json({ error: 'Müşteri yetkileri doğrulanamadı' }, 503)
  if (clients.length !== clientIds.length) return json({ error: 'Müşteri için yetkiniz yok' }, 403)
  // 2.8.1: Yeni plan bugun "calismis" sayilir — aksi halde kayit saati
  // plan saatinden sonraysa yardimci HEMEN baslatir. Ilk calisma bir
  // sonraki secilen gunde, belirtilen saatte yapilir.
  const satirlar = clientIds.map(cid => ({ client_id: cid, gunler, saat, tekrar, aktif: true, son_calisma: new Date().toISOString() }))
  const { data, error } = await supabase.from('etebligat_cron').insert(satirlar).select()
  if (error) return json({ error: error.message }, 500)
  return json({ ok: true, eklenen: (data || []).length })
}

async function onRequestPatch({ request, supabase, officeId }) {
  let body = {}
  try { body = await request.json() } catch { return json({ error: 'gecersiz govde' }, 400) }
  const id = Number(body.id)
  if (!Number.isSafeInteger(id) || id <= 0) return json({ error: 'gecersiz id' }, 400)
  const { data: plan, error: planError } = await supabase
    .from('etebligat_cron')
    .select('id, client_id, tekrar')
    .eq('id', id)
    .maybeSingle()
  if (planError) return json({ error: 'Plan doğrulanamadı' }, 503)
  if (!plan) return json({ error: 'plan bulunamadi' }, 404)
  const { data: cl, error: clientError } = await supabase
    .from('clients')
    .select('name, company_name')
    .eq('id', plan.client_id)
    .eq('office_id', officeId)
    .maybeSingle()
  if (clientError) return json({ error: 'Müşteri yetkisi doğrulanamadı' }, 503)
  if (!cl) return json({ error: 'plan bulunamadi' }, 404)
  if (body.hata) {
    const { error } = await supabase.from('etebligat_cron').update({ son_calisma: new Date().toISOString() }).eq('id', id).eq('client_id', plan.client_id)
    if (error) return json({ error: 'Plan güncellenemedi' }, 503)
    return json({ ok: false, hata: 'Sorgu tamamlanamadı', yeniler: [] })
  }
  if (!Array.isArray(body.tebligatlar) || body.tebligatlar.some(item => !item || typeof item !== 'object' || Array.isArray(item) || !String(item.belgeNo || item.belge_no || item.tebligTarihi || '').trim())) return json({ error: 'Geçersiz sorgu sonucu' }, 400)
  const musteriAdi = cl?.company_name || cl?.name || 'Müşteri'
  const aktif = plan.tekrar !== false
  const tebligatlar = body.tebligatlar
  let eklenen = 0
  let upsertHata = ''
  let yeniler = []
  if (tebligatlar.length) {
    const satirlar = tebligatlar.map(t => ({
      client_id: plan.client_id,
      kaynak: t.kaynak || 'vergi',
      kurum: t.kurum || '',
      belge_turu: t.belgeTuru || t.belge_turu || '',
      belge_no: String(t.belgeNo || t.belge_no || t.tebligTarihi || '').trim(),
      gonderme_tarihi: t.gondermeTarihi || t.gonderme_tarihi || '',
      teblig_tarihi: t.tebligTarihi || t.teblig_tarihi || '',
      okuma_tarihi: t.okumaTarihi || t.okuma_tarihi || '',
      okundu: !!t.okundu,
      sorgu_ts: new Date().toISOString()
    })).filter(s => s.belge_no)
    if (satirlar.length) {
      // 2.7.455: Otomatik gonderim icin YENI tebligatlari belirle — upsert
      // oncesi tabloda OLMAYAN belge_no'lar yenidir. Yardimci program bu
      // listedeki belgeleri indirip /api/etebligat-gonder'e yollar.
      let oncekiler = []
      let oncekilerDogrulandi = false
      try {
        const { data, error } = await supabase
          .from('etebligatlar')
          .select('belge_no')
          .eq('client_id', plan.client_id)
          .in('belge_no', satirlar.map(s => s.belge_no))
        if (!error && Array.isArray(data)) {
          oncekiler = data.map(r => r.belge_no)
          oncekilerDogrulandi = true
        }
      } catch { }
      yeniler = oncekilerDogrulandi ? satirlar.map(s => s.belge_no).filter(no => !oncekiler.includes(no)) : []
      const { error } = await supabase
        .from('etebligatlar')
        .upsert(satirlar, { onConflict: 'client_id,belge_no' })
      if (!error) eklenen = satirlar.length
      else { upsertHata = error.message; yeniler = [] }
      // Admin ana ekran uyarisi: yeni tebligat geldiyse bildirim kaydet
      if (yeniler.length) {
        await supabase.from('notifications').insert({
          client_id: plan.client_id,
          audience: 'admin',
          type: 'etebligat',
          title: 'Yeni e-Tebligat',
          message: `${musteriAdi} için ${yeniler.length} adet yeni tebligat gelmişti`,
          route: '/admin/etebligatlar',
          metadata: { belge_nolar: yeniler, kaynak: 'otomatik-sorgu' }
        }).then(({ error: nHata }) => {
          if (nHata) console.log('[etebligat-cron] bildirim yazilamadi:', nHata.message)
        })
        // 2.9.x: Musteriye WhatsApp bildirimi — "yeni tebligatiniz var" mesaji
        // (API kanali + opt-out secmemis musteri). Dosya gonderimi etebligat-gonder
        // tarafinda tercih akisindan devam eder; burada yalniz uyari metni gider.
        // 2.9.x: "Musteriye mesaj gonder" kapisi (otomatik gonderim plani) — anahtar
        // KAPALI ise musterisine uyari mesaji gitmez; ACIK ise yalnizca planin mesaj
        // listesindeki musterilere gider. Eski planlarda (alan tanimsiz) eski davranis
        // surer. Admin bildirimleri her durumda kaydedilir.
        let musteriyeMesaj = true
        try {
          const { data: gp } = await supabase.from('app_settings').select('value').eq('key', 'etebligat_gonderim_v1').limit(1).maybeSingle()
          const gplan = gp?.value ? (typeof gp.value === 'string' ? JSON.parse(gp.value) : gp.value) : null
          if (gplan?.musteriMesaj === false) musteriyeMesaj = false
          else if (gplan?.musteriMesaj === true) {
            const ml = Array.isArray(gplan.musteriler) ? gplan.musteriler.map(Number) : []
            if (!ml.includes(Number(plan.client_id))) musteriyeMesaj = false
          }
        } catch { /* plan okunamazsa eski davranis */ }
        if (musteriyeMesaj) try {
          const [{ data: cl2 }, { data: stRows }] = await Promise.all([
            supabase.from('clients').select('name, company_name, phone, phonenumbers, whatsapp_opt_out').eq('id', plan.client_id).maybeSingle(),
            supabase.from('app_settings').select('key, value').in('key', ['whatsapp_channel', 'whatsapp_access_token', 'whatsapp_phone_number_id'])
          ])
          const stMap = {}
          ;(stRows || []).forEach(r => { if (r.value) stMap[r.key] = r.value })
          // 2.8.434: ana numara + iletisim kartindaki TUM WhatsApp numaralari
          const numaralar = whatsappNumaralari(cl2)
          if (stMap.whatsapp_channel !== 'web' && stMap.whatsapp_access_token && stMap.whatsapp_phone_number_id && numaralar.length && !cl2?.whatsapp_opt_out) {
            const waMesaj = `Sayın ${cl2?.company_name || cl2?.name || ''},\n${yeniler.length} adet yeni e-Tebligatınız var. MUBiS portalından inceleyebilirsiniz: https://www.mubiserp.com/portal\nSaygılarımızla, MUBiS ERP`
            for (const tel of numaralar) {
              const r = await fetch(`https://graph.facebook.com/v18.0/${stMap.whatsapp_phone_number_id}/messages`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${stMap.whatsapp_access_token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: tel, type: 'text', text: { body: waMesaj } })
              })
              await supabase.from('whatsapp_logs').insert({
                client_id: plan.client_id, beyan_type: 'etebligat', year: new Date().getFullYear(),
                document_type: 'etebligat_bildirim', phone: tel, email: '', channel: 'whatsapp',
                message_id: '', status: r.ok ? 'sent' : 'failed', sent_at: new Date().toISOString()
              })
            }
          }
        } catch (waErr) {
          console.log('[etebligat-cron] whatsapp bildirimi atlandi:', waErr?.message || waErr)
        }
      }
    }
  }
  if (upsertHata) return json({ error: 'Tebligatlar kaydedilemedi', yeniler: [] }, 503)
  const { error: planUpdateError } = await supabase.from('etebligat_cron').update({ son_calisma: new Date().toISOString(), aktif }).eq('id', id).eq('client_id', plan.client_id)
  if (planUpdateError) return json({ error: 'Plan güncellenemedi', yeniler: [] }, 503)
  return json({
    ok: true,
    islenen: eklenen,
    yeniler,
    client_id: plan.client_id,
    tekrar_aktif: aktif,
    hata: upsertHata || (eklenen ? undefined : 'belge-yok')
  })
}

async function onRequestDelete({ request, supabase, officeId }) {
  const url = new URL(request.url)
  const idParam = url.searchParams.get('id')
  const idsParam = url.searchParams.get('ids')
  if (idParam !== null && idsParam !== null) return json({ error: 'Geçersiz plan seçimi' }, 400)
  const secimVar = idParam !== null || idsParam !== null
  const girdi = idsParam !== null ? idsParam : idParam
  if (secimVar && (!girdi || girdi.split(',').some(item => !/^[1-9]\d*$/.test(item.trim())))) return json({ error: 'Geçersiz plan seçimi' }, 400)
  const ids = secimVar ? [...new Set(girdi.split(',').map(Number))] : []
  if (ids.some(id => !Number.isSafeInteger(id) || id <= 0)) return json({ error: 'Geçersiz plan seçimi' }, 400)
  let clients
  try { clients = await ofisMusterileri(supabase, officeId, 'id') } catch { return json({ error: 'Müşteri yetkileri doğrulanamadı' }, 503) }
  if (!clients.length) return json({ ok: true, silinen: 0, tumu: !ids.length })
  let sorgu = supabase.from('etebligat_cron').delete().in('client_id', clients.map(client => client.id))
  if (ids.length) sorgu = sorgu.in('id', ids)
  const { data, error } = await sorgu.select('id')
  if (error) return json({ error: 'Planlar silinemedi' }, 503)
  return json({ ok: true, silinen: (data || []).length, tumu: !ids.length })
}
