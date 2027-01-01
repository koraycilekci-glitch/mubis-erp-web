export const ODEME_TEST_MESAJI = 'MUBİS test mesajı - lütfen dikkate almayın'

export function odemeGonderimAdresleri(client, channel) {
  if (channel === 'whatsapp') {
    // Ödeme ekranındaki gönderimler ELLE yapılır: müşterinin "otomatik
    // WhatsApp bildirimi" izni (whatsapp_opt_out) burada DİKKATE ALINMAZ.
    // Bu izin yalnızca otomatik hatırlatma cron'larında (beyan/ödeme/e-Tebligat)
    // uygulanır.
    // 2.8.434: ANA numara + iletişim kartındaki TÜM WhatsApp numaraları.
    // WA işareti kaldırılmamış (isWhatsapp !== false) her numara gönderilir.
    const extra = client?.phoneNumbers || client?.phonenumbers
    const adaylar = [
      client?.phone || client?.whatsapp,
      ...(Array.isArray(extra) ? extra : []).map((item) => {
        if (!item) return ''
        if (typeof item === 'string') return item
        return item.isWhatsapp === false ? '' : (item.phone || item.number || '')
      })
    ]
    const temiz = adaylar
      .map((number) => String(number || '').trim())
      .filter((number) => number.replace(/\D/g, '').length >= 10)
    // Aynı numaranın 0532... / 90532... / +90 532... yazımları tekilleşsin.
    const gorulen = new Set()
    const sonuc = []
    for (const numara of temiz) {
      const anahtar = numara.replace(/\D/g, '').replace(/^0/, '').replace(/^90/, '')
      if (anahtar.length < 10 || gorulen.has(anahtar)) continue
      gorulen.add(anahtar)
      sonuc.push(numara)
    }
    return sonuc
  }
  const extras = Array.isArray(client?.emails) ? client.emails : []
  const adaylar = [
    client?.email,
    ...extras.map((item) => (typeof item === 'string' ? item : item?.email))
  ]
  const gorulen = new Set()
  const sonuc = []
  for (const aday of adaylar) {
    const adres = String(aday || '').trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adres)) continue
    const anahtar = adres.toLowerCase()
    if (gorulen.has(anahtar)) continue
    gorulen.add(anahtar)
    sonuc.push(adres)
  }
  return sonuc
}

// 2.8.485: Müşteri kartındaki "Tahakkuk WhatsApp Grubu" + "Sadece gruba gönder /
// Müşteri + grup" seçimi BORÇ HATIRLATMA mesajında da geçerli.
//  - mod 'sadece' -> YALNIZ grup sohbetine gider (müşteri numaralarına GİTMEZ).
//  - mod 'ek'     -> müşteri numaraları + grup birlikte.
// grup adı boşsa eski davranış: yalnız numaralar.
export function whatsappBorcHedefleri(client) {
  const grupAdi = String(
    client?.beyanDurumlari?._whatsapp_grup || client?.beyan_durumlari?._whatsapp_grup || ''
  ).replace(/\s+/g, ' ').trim()
  const mod = String(
    client?.beyanDurumlari?._whatsapp_grup_mod || client?.beyan_durumlari?._whatsapp_grup_mod || 'ek'
  )
  const sadeceGrup = mod === 'sadece'
  const numaralar = odemeGonderimAdresleri(client, 'whatsapp')
  if (sadeceGrup) {
    if (!grupAdi) {
      return { sadeceGrup, grupAdi: '', hedefler: [], hata: 'Sadece gruba gönder seçili ama müşteri kartında WhatsApp grup adı tanımlı değil' }
    }
    return { sadeceGrup, grupAdi, hedefler: [{ grup: grupAdi, etiket: `WhatsApp grup "${grupAdi}"` }] }
  }
  return {
    sadeceGrup,
    grupAdi,
    hedefler: [
      ...numaralar.map(tel => ({ phone: tel, etiket: `WhatsApp ${tel}` })),
      ...(grupAdi ? [{ grup: grupAdi, etiket: `WhatsApp grup "${grupAdi}"` }] : [])
    ]
  }
}

export async function odemeGonderimKuyrugunuCalistir({ liste, otomatik, durduruldu, durumGuncelle, gonder }) {
  const bekle = (ms) => new Promise((r) => setTimeout(r, ms))
  for (let index = 0; index < liste.length; index++) {
    if (durduruldu()) break
    const item = liste[index]
    if (item.durum !== 'bekliyor') continue
    durumGuncelle(index, { durum: 'gonderiliyor', aciklama: '' })
    try {
      const sonuc = await gonder(item, durduruldu)
      durumGuncelle(index, sonuc)
    } catch (error) {
      durumGuncelle(index, { durum: 'hata', aciklama: error?.message || 'Gönderim doğrulanamadı' })
    }
    if (!otomatik) break
    // 2.8.430: Ardisik gonderimler arasinda kisa bekleme. Sifir aralikla
    // pes pese gonderim WhatsApp tarafinda reddedilebiliyor (ilk mesajlar
    // "gonderilemedi" oluyordu).
    if (index < liste.length - 1 && !durduruldu()) {
      await bekle(2500 + Math.floor(Math.random() * 1500))
    }
  }
}
