import { supabase } from '../lib/supabase'
import { requireMoneyInput } from '../utils/numberFormat'
import { getMyOfficeId } from './officeService'
import { getSettings } from './settingsService'
import { aylikDonem } from '../utils/muhasebeUcretleri'
export { hesaplaBorcOzeti } from '../utils/muhasebeUcretleri'
export { normalizeDonem } from '../utils/muhasebeUcretleri'

export async function getActivePaymentProvider() {
  try {
    const settings = await getSettings()
    let enabled = ['paytr']
    try {
      const parsed = typeof settings.payment_providers_enabled === 'string'
        ? JSON.parse(settings.payment_providers_enabled)
        : settings.payment_providers_enabled
      if (Array.isArray(parsed)) enabled = parsed
    } catch { /* varsayilan */ }
    if (enabled.length === 0) return 'eft'
    const provider = settings.payment_provider || enabled[0]
    if (provider === 'eft') return 'eft'
    if (enabled.includes(provider)) return provider
    return enabled[0]
  } catch (err) {
    console.error('Odeme saglayicisi okuma hatasi:', err)
    return 'paytr'
  }
}

export const normalizePaymentData = (paymentData = {}) => ({
  ...paymentData,
  tutar: requireMoneyInput(paymentData.tutar),
})


export const preparePaymentForDatabase = normalizePaymentData

// ============ MUHASEBE UCRETLERI ============

export async function getAccountingFee(clientId) {
  const { data, error } = await supabase
    .from('accounting_fees')
    .select('*')
    .eq('client_id', clientId)
    .single()
  if (error && error.code !== 'PGRST116') throw error
  return data || null
}

export async function saveAccountingFee(clientId, feeData) {
  const args = { p_client_id: clientId }
  if (feeData.aylik_ucret !== undefined && feeData.aylik_ucret !== '') {
    args.p_aylik_donem = aylikDonem(Number(feeData.baslangic_yil), Number(feeData.baslangic_ay))
    args.p_aylik = requireMoneyInput(feeData.aylik_ucret, 'Aylık ücret')
  }
  if (feeData.defter_tasdik_ucreti !== undefined && feeData.defter_tasdik_ucreti !== '') {
    args.p_tasdik_yili = Number(feeData.tasdik_yili)
    args.p_tasdik = requireMoneyInput(feeData.defter_tasdik_ucreti, 'Defter tasdik ücreti')
  }
  if (feeData.onceki_donem_borc !== undefined) {
    args.p_onceki = feeData.onceki_donem_borc === '' ? 0 : requireMoneyInput(feeData.onceki_donem_borc)
  }
  if (feeData.notlar !== undefined) args.p_notlar = feeData.notlar
  if (feeData.muhasebe_ucreti_var !== undefined) args.p_ucret_var = feeData.muhasebe_ucreti_var
  const { data, error } = await supabase.rpc('muhasebe_tarifesi_kaydet', args)
  if (error) throw error
  return data
}

export async function savePreviousYearDebt(clientId, year, amount) {
  const { data, error } = await supabase.rpc('onceki_yil_borcu_kaydet', {
    p_client_id: clientId,
    p_yil: Number(year),
    p_tutar: requireMoneyInput(amount, 'Önceki yıl borcu')
  })
  if (error) throw error
  return data
}

export async function deletePreviousYearDebt(clientId, year) {
  const yil = Number(year)
  const payload = { p_client_id: clientId, p_yil: yil }
  const { data, error } = await supabase.rpc('onceki_yil_borcu_sil', payload)
  if (!error) return data

  const mesaj = String(error?.message || '')
  const fallbackGerekli = error?.code === 'PGRST202' || error?.code === '42501' || /yetkisi yok|function .* does not exist/i.test(mesaj)
  if (!fallbackGerekli) throw error

  const donem = `Onceki Donem ${yil}`
  const { data: odemeler, error: odemeErr } = await supabase
    .from('payments')
    .select('id, donem, odeme_tarihi, durum')
    .eq('client_id', clientId)
  if (odemeErr) throw odemeErr
  const odemeVar = (odemeler || []).some(p => p?.durum !== 'reddedildi' && String(p?.donem || '') === donem)
  if (odemeVar) throw new Error('Bu yıla ait önceki dönem ödemesi bulunduğu için borç silinemez.')

  const { data: fee, error: feeErr } = await supabase
    .from('accounting_fees')
    .select('id, client_id, onceki_borc_yillari, onceki_donem_borc, baslangic_yil')
    .eq('client_id', clientId)
    .maybeSingle()
  if (feeErr) throw feeErr
  if (!fee) throw new Error('Önceki dönem borcu kaydı bulunamadı.')

  const oncekiBorcYillari = { ...(fee.onceki_borc_yillari || {}) }
  delete oncekiBorcYillari[String(yil)]
  delete oncekiBorcYillari[yil]
  const patch = { onceki_borc_yillari: oncekiBorcYillari, updated_at: new Date().toISOString() }
  // Eski model uyumu: tek alanı yalnız bu yıl/tek-alan modeli temsil ediyorsa sıfırla.
  if (!fee.onceki_borc_yillari || Object.keys(oncekiBorcYillari).length === 0) {
    patch.onceki_donem_borc = 0
  }

  const { data: updated, error: upErr } = await supabase
    .from('accounting_fees')
    .update(patch)
    .eq('client_id', clientId)
    .select('*')
    .single()
  if (upErr) throw upErr
  return updated
}

export async function deleteDefterTasdikFee(clientId, year) {
  const yil = Number(year)
  const payload = { p_client_id: clientId, p_yil: yil }
  const { data, error } = await supabase.rpc('defter_tasdik_ucreti_sil', payload)
  if (!error) return data

  // RPC yoksa / yetki kontrolu super_admin'i disarida birakiyorsa guvenli istemci fallback'i.
  const mesaj = String(error?.message || '')
  const fallbackGerekli = error?.code === 'PGRST202' || error?.code === '42501' || /yetkisi yok|function .* does not exist/i.test(mesaj)
  if (!fallbackGerekli) throw error

  const donem = `Defter Tasdik ${yil}`
  const { data: odemeler, error: odemeErr } = await supabase
    .from('payments')
    .select('id, donem, odeme_tarihi, durum')
    .eq('client_id', clientId)
  if (odemeErr) throw odemeErr
  const odemeVar = (odemeler || []).some(p => {
    if (p?.durum === 'reddedildi') return false
    const d = String(p?.donem || '')
    if (d === donem) return true
    if (d === 'Defter Tasdik') {
      const odemeYil = String(p?.odeme_tarihi || '').match(/^([1-9]\d{3})-/)?.[1]
      return Number(odemeYil) === yil
    }
    return false
  })
  if (odemeVar) throw new Error('Bu yıla ait defter tasdik ödemesi bulunduğu için ücret silinemez.')

  const { data: fee, error: feeErr } = await supabase
    .from('accounting_fees')
    .select('id, client_id, defter_tasdik_ucreti, tasdik_tarifeleri, baslangic_yil')
    .eq('client_id', clientId)
    .maybeSingle()
  if (feeErr) throw feeErr
  if (!fee) throw new Error('Defter tasdik ücreti kaydı bulunamadı.')

  const tasdikTarifeleri = { ...(fee.tasdik_tarifeleri || {}) }
  delete tasdikTarifeleri[String(yil)]
  delete tasdikTarifeleri[yil]
  const patch = { tasdik_tarifeleri: tasdikTarifeleri, updated_at: new Date().toISOString() }
  // Eski model: tek alan baslangic_yil yilina aittir.
  if (Number(fee.baslangic_yil) === yil) {
    patch.defter_tasdik_ucreti = 0
  }

  const { data: updated, error: upErr } = await supabase
    .from('accounting_fees')
    .update(patch)
    .eq('client_id', clientId)
    .select('*')
    .single()
  if (upErr) throw upErr
  return updated
}

export async function deleteAylikUcretTarifesi(clientId, donem) {
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(String(donem || ''))) {
    throw new Error('Geçerli bir tarife dönemi seçin')
  }
  const { data: kayit, error: fetchError } = await supabase
    .from('accounting_fees')
    .select('client_id, aylik_tarifeler, baslangic_yil, baslangic_ay, aylik_ucret')
    .eq('client_id', clientId)
    .single()
  if (fetchError) throw fetchError
  const tarifeler = { ...(kayit?.aylik_tarifeler || {}) }
  const temelAnahtar = Number.isFinite(Number(kayit?.baslangic_yil)) && Number(kayit?.baslangic_ay) >= 1
    ? `${Number(kayit.baslangic_yil)}-${String(Number(kayit.baslangic_ay)).padStart(2, '0')}`
    : null
  const temelMi = temelAnahtar === donem
  if (!temelMi && !(donem in tarifeler)) {
    throw new Error('Bu dönem için aylık ücret tarifesi bulunamadı')
  }
  delete tarifeler[donem]
  const guncelle = { aylik_tarifeler: tarifeler, updated_at: new Date().toISOString() }
  if (temelMi) guncelle.aylik_ucret = 0
  const { data, error } = await supabase
    .from('accounting_fees')
    .update(guncelle)
    .eq('client_id', clientId)
    .select('*')
    .single()
  if (error) throw error
  return data
}

export async function addPreviousYearPayment(clientId, year, paymentData) {
  const normalized = normalizePaymentData(paymentData)
  if (normalized.tutar <= 0) throw new Error('Ödeme tutarı sıfırdan büyük olmalıdır.')
  const { data, error } = await supabase.rpc('onceki_yil_odemesi_kaydet', {
    p_client_id: clientId,
    p_yil: Number(year),
    p_tutar: normalized.tutar,
    p_odeme_tipi: normalized.odeme_tipi || 'nakit',
    p_odeme_tarihi: normalized.odeme_tarihi || new Date().toISOString().split('T')[0],
    p_aciklama: normalized.aciklama || ''
  })
  if (error) throw error
  return data
}

export async function clearPreviousPeriodDebt(clientId) {
  const { data, error } = await supabase
    .from('accounting_fees')
    .update({ onceki_donem_borc: 0, updated_at: new Date().toISOString() })
    .eq('client_id', clientId)
    .select('client_id, onceki_donem_borc')
    .single()
  if (error) throw error
  if (!data) throw new Error('Önceki dönem borcu silinemedi (yetki veya kayıt bulunamadı).')
  return data
}

export async function getAllAccountingFees() {
  const { data, error } = await supabase
    .from('accounting_fees')
    .select('*')
  if (error) throw error
  return data || []
}

// ============ ODEMELER ============

export async function getPayments(clientId, opts = {}) {
  let query = supabase
    .from('payments')
    .select('*')
    .eq('client_id', clientId)
    .order('odeme_tarihi', { ascending: false })
  if (opts.durum) query = query.eq('durum', opts.durum)
  const { data, error } = await query
  if (error) throw error
  return data || []
}

export async function approvePayment(paymentId, makbuzUrl = '') {
  const { data, error } = await supabase
    .from('payments')
    .update({ durum: 'onaylandi', makbuz_url: makbuzUrl || null, red_sebebi: null })
    .eq('id', paymentId)
    .select()
    .single()
  if (error) throw error
  return data
}

export async function rejectPayment(paymentId, reason = '') {
  const { data, error } = await supabase
    .from('payments')
    .update({ durum: 'reddedildi', red_sebebi: reason || null })
    .eq('id', paymentId)
    .select()
    .single()
  if (error) throw error
  return data
}

// Online odemeyi secilen borc kalemine isle (durum -> 'uygulandi')
export async function applyPaymentToDebt(paymentId, borcKalemi = '') {
  const { data, error } = await supabase
    .from('payments')
    .update({ durum: 'uygulandi', donem: borcKalemi || '', red_sebebi: null })
    .eq('id', paymentId)
    .select()
    .single()
  if (error) throw error
  return data
}

export async function getAllPayments() {
  const { data, error } = await supabase
    .from('payments')
    .select('*')
    .order('odeme_tarihi', { ascending: false })
  if (error) throw error
  return data || []
}

export async function addPayment(paymentData) {
  const normalized = normalizePaymentData(paymentData)
  const { data, error } = await supabase
    .from('payments')
    .insert({
      client_id: normalized.client_id,
      tutar: normalized.tutar,
      odeme_tipi: normalized.odeme_tipi || 'eft',
      odeme_kanali: normalized.odeme_kanali || 'manuel',
      durum: normalized.durum || 'onaylandi',
      aciklama: normalized.aciklama || '',
      donem: normalized.donem || '',
      gateway_ref: normalized.gateway_ref || '',
      odeme_tarihi: normalized.odeme_tarihi || new Date().toISOString().split('T')[0]
    })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function deletePayment(id) {
  const { data, error } = await supabase.from('payments').delete().eq('id', id).select('id')
  if (error) throw error
  if (!data || !data.length) throw new Error('Ödeme kaydı silinemedi (yetki veya kayıt bulunamadı).')
}

// Odemenin borc kalemini (donem) veya tutar/tarih/aciklama alanlarini duzelt.
export async function updatePayment(id, updates = {}) {
  const { data, error } = await supabase.from('payments').update(updates).eq('id', id).select()
  if (error) throw error
  // RLS guncellemeyi sessizce engellerse hata donmez; sahte basari gostermemek icin kontrol et.
  if (!data || !data.length) throw new Error('Ödeme kaydı güncellenemedi (yetki veya kayıt bulunamadı).')
  return data[0]
}

// ============ BORC BILDIRIM MESAJI ============
// Odeme linki aciklamasi ve toplu borc bildirimi icin ortak detayli mesaj
const AY_ADLARI = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']

export function buildBorcMesaji({ clientName = '', ozet = {}, bankInfo = null, bankAccounts = null, linkUrl = '', imza = true }) {
  const fmtTL = (n) => Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2 })
  const yil = ozet.yil ?? new Date().getFullYear()
  const sonrakiYil = yil + 1
  const aylikKalan = Number(ozet?.aylikKalan) || 0
  const oncekiKalan = Number(ozet?.oncekiKalan) || 0
  const kalanBorc = Number(ozet?.kalanBorc) || 0
  const odenmeyenAylar = ozet?.odenmeyenAylar || []

  // 2.8.483: Mesaj DÜZENLİ bloklar hâlinde yazılır (başlık / borç kalemleri /
  // toplam / bilgilendirme / banka / imza). Bloklar arası boş satır, kalemler
  // madde işaretiyle alt alta görünür.
  const bloklar = []
  const ekle = (satir) => bloklar.push(satir)

  ekle(`Sayın ${clientName || 'Değerli Müşterimiz'},`)

  // Gecerli aylık ücret bilgisi (o yil icin son gecerli tarife)
  const aylikUcret = Number(ozet?.aylikUcret) || 0
  if (aylikUcret > 0) ekle(`${yil} yılı muhasebe ücretiniz aylık ${fmtTL(aylikUcret)} TL'dir.`)

  // Borç kalemleri (yalniz odenmeyen kisimlar yazilir; odenenler girmez)
  const kalemler = []
  if (aylikKalan > 0) {
    const ayListesi = odenmeyenAylar.map(m => AY_ADLARI[m - 1]).join(', ')
    kalemler.push(`• ${yil} Yılı Muhasebe Ücreti (Ödenmeyen Aylar: ${ayListesi}): ${fmtTL(aylikKalan)} TL`)
  }
  // Geçmiş yılların kalanı: aylık borçlar ve elle girilen toplamlar (tasdik
  // kalemleri yıl satırlarında ayrıca yazıldığı için mükerrer olmasın diye hariç).
  const gecmisTasdikKalan = (ozet?.gecmisYillar || []).reduce((toplam, kayit) =>
    toplam + (kayit.tasdikKalemleri || []).reduce((t, tasdik) => t + (Number(tasdik.kalan) || 0), 0), 0)
  const oncekiAylikKalan = oncekiKalan - gecmisTasdikKalan
  if (oncekiAylikKalan > 0) {
    const gecmisYillar = (ozet?.gecmisYillar || []).map(kayit => ({
      yil: kayit.yil,
      kalan: kayit.kalan - (kayit.tasdikKalemleri || []).reduce((t, tasdik) => t + (Number(tasdik.kalan) || 0), 0)
    })).filter(kayit => kayit.kalan > 0)
    const dokum = gecmisYillar.length ? ` (${gecmisYillar.map(kayit => `${kayit.yil}: ${fmtTL(kayit.kalan)} TL`).join(', ')})` : ''
    kalemler.push(`• Önceki Yıllardan Kalan: ${fmtTL(oncekiAylikKalan)} TL${dokum}`)
  }
  // Defter tasdik: yıl yıl yazılır — geçmiş yıllar, güncel yıl ve gelecek yıl
  // (ör. 2027 ücreti 2026 mesajında) kalan tutarlarıyla ayrı satır olur.
  for (const kayit of (ozet?.tasdikYillari || [])) {
    if (kayit.kalan > 0) kalemler.push(`• Dijital Dönüşüm Katkı Payı ${kayit.yil}: ${fmtTL(kayit.kalan)} TL`)
  }
  if (kalemler.length) {
    ekle('')
    ekle('Ödemeleriniz:')
    ekle(kalemler.join('\n'))
  }
  ekle('')
  ekle(`Toplam Borcunuz: ${fmtTL(kalanBorc)} TL'dir.`)

  // Sonraki yılın aylık ücreti ve bilgilendirme (tarife girildiyse)
  const sonrakiYilUcret = Number(ozet?.sonrakiYilAylikUcret) || 0
  const bilgiler = []
  if (sonrakiYilUcret > 0) bilgiler.push(`${sonrakiYil} yılı muhasebe ücretiniz aylık ${fmtTL(sonrakiYilUcret)} TL'dir.`)
  if ((ozet?.tasdikYillari || []).some(kayit => Number(kayit.yil) === sonrakiYil && Number(kayit.kalan) > 0)) {
    bilgiler.push(`${sonrakiYil} yılı dijital dönüşüm katkı payının ve geçmiş dönem borçlarının 31.12.${yil} tarihine kadar ödenmesi gerekmektedir.`)
    bilgiler.push('Ödeme yapılmaması durumunda doğacak cezalardan mali müşavir sorumlu değildir.')
  }
  if (bilgiler.length) {
    ekle('')
    ekle(bilgiler.join('\n'))
  }
  ekle('')
  ekle('Ödemelerinizi düzenli olarak yapmanızı rica ederiz.')

  // Coklu banka: tum hesaplar satir satir yazilir; eski tek bankInfo da desteklenir
  const hesaplar = (Array.isArray(bankAccounts) && bankAccounts.length)
    ? bankAccounts
    : (bankInfo?.iban || bankInfo?.hesapSahibi) ? [bankInfo] : []
  const bankaSatirlari = []
  for (const h of hesaplar) {
    if (!h?.iban && !h?.hesapSahibi) continue
    bankaSatirlari.push(`Banka Bilgileri: ${[h.hesapSahibi, h.iban, h.banka ? `(${h.banka})` : ''].filter(Boolean).join(' ')}`.trim())
  }
  if (linkUrl) {
    bankaSatirlari.push('Kredi Kartı ile ödeme yapmak için linke tıklayın:')
    bankaSatirlari.push(linkUrl)
  }
  if (bankaSatirlari.length) {
    ekle('')
    ekle(bankaSatirlari.join('\n'))
  }
  if (imza) {
    const imzaAdi = hesaplar[0]?.hesapSahibi || BANKA_BILGILERI.hesapSahibi
    ekle('')
    ekle('Saygılarımızla,')
    ekle(`Smmm ${imzaAdi}`)
    ekle('MUBİS ERP')
  }
  return bloklar.join('\n')
}

// ============ BANKA BILGILERI ============
export const BANKA_BILGILERI = {
  banka: 'Garanti Bankası',
  hesapSahibi: 'Aziz Koray Çilekci',
  iban: 'TR04 0006 2000 1350 0006 6215 82'
}

// Coklu banka destegi (2.7.150): app_settings 'banka_bilgileri' degeri artık
// { bankalar: [{banka, hesapSahibi, iban}] } olarak saklanir. Eski tek-kayit
// formati ({banka, hesapSahibi, iban}) okunurken otomatik listeye cevrilir.
export async function getBankAccounts() {
  try {
    let ofisId = null
    try { ofisId = await getMyOfficeId() } catch { /* yoksa filtreleme */ }
    let sorgu = supabase
      .from('app_settings')
      .select('value')
      .eq('key', 'banka_bilgileri')
    if (ofisId) sorgu = sorgu.eq('office_id', ofisId)
    const { data, error } = await sorgu.maybeSingle()
    if (error) throw error
    if (!data?.value) return [{ ...BANKA_BILGILERI }]
    const parsed = JSON.parse(data.value)
    if (Array.isArray(parsed?.bankalar) && parsed.bankalar.length) {
      return parsed.bankalar.map(b => ({
        banka: b.banka || '',
        hesapSahibi: b.hesapSahibi || '',
        iban: b.iban || ''
      }))
    }
    // Eski format (tek kayit) -> listeye cevir
    if (parsed?.banka || parsed?.iban || parsed?.hesapSahibi) {
      return [{ banka: parsed.banka || '', hesapSahibi: parsed.hesapSahibi || '', iban: parsed.iban || '' }]
    }
    return [{ ...BANKA_BILGILERI }]
  } catch (err) {
    console.error('Banka hesaplari okuma hatasi:', err)
    return [{ ...BANKA_BILGILERI }]
  }
}

export async function saveBankAccounts(bankalar) {
  const temiz = (bankalar || [])
    .map(b => ({ banka: (b.banka || '').trim(), hesapSahibi: (b.hesapSahibi || '').trim(), iban: (b.iban || '').trim() }))
    .filter(b => b.banka || b.hesapSahibi || b.iban)
  if (!temiz.length) throw new Error('En az bir banka hesabi gerekli')
  let ofisId = null
  try { ofisId = await getMyOfficeId() } catch { /* yoksa null */ }
  const { error } = await supabase
    .from('app_settings')
    .upsert({
      key: 'banka_bilgileri',
      office_id: ofisId,
      value: JSON.stringify({ bankalar: temiz })
    }, { onConflict: 'office_id,key' })
  if (error) throw error
  return true
}

export async function getBankInfo() {
  // Coklu formatla uyumlu: ilk hesabi dondurur (geriye donuk uyum)
  try {
    const hesaplar = await getBankAccounts()
    const ilk = hesaplar[0]
    if (ilk && (ilk.banka || ilk.hesapSahibi || ilk.iban)) return ilk
    return BANKA_BILGILERI
  } catch (err) {
    console.error('Banka bilgisi okuma hatasi:', err)
    return BANKA_BILGILERI
  }
}

export async function saveBankInfo(bankaBilgileri) {
  let ofisId = null
  try { ofisId = await getMyOfficeId() } catch { /* yoksa null */ }
  const { error } = await supabase
    .from('app_settings')
    .upsert({
      key: 'banka_bilgileri',
      office_id: ofisId,
      value: JSON.stringify({
        banka: bankaBilgileri.banka || '',
        hesapSahibi: bankaBilgileri.hesapSahibi || '',
        iban: bankaBilgileri.iban || ''
      })
    }, { onConflict: 'office_id,key' })
  if (error) throw error
  return true
}

export function generateReceiptHtml({ client, payment, office }) {
  const fmt = (n) => Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2 })
  const tarih = payment.odeme_tarihi ? new Date(payment.odeme_tarihi).toLocaleDateString('tr-TR') : new Date().toLocaleDateString('tr-TR')
  const clientName = client?.name || client?.company || 'Musteri'
  const officeName = office?.name || 'MUBiS ERP'

  return `
    <html lang="tr">
      <head>
        <meta charset="UTF-8" />
        <title>Odeme Makbuzu</title>
        <style>
          body { font-family: Arial, sans-serif; background: #f5f5f5; padding: 40px; color: #333; min-height: 100vh; box-sizing: border-box; display: flex; align-items: center; justify-content: center; }
          .receipt { max-width: 860px; margin: 0 auto; background: white; padding: 40px; border-radius: 12px; box-shadow: 0 4px 20px rgba(0,0,0,0.1); }
          .header { text-align: center; border-bottom: 2px solid #1e3a8a; padding-bottom: 20px; margin-bottom: 30px; }
          .header h1 { color: #1e3a8a; margin: 0; font-size: 28px; }
          .header p { color: #666; margin: 8px 0 0; }
          .row { display: flex; justify-content: space-between; padding: 12px 0; border-bottom: 1px solid #eee; }
          .row .label { color: #666; }
          .row .value { font-weight: 600; }
          .amount { background: #f0f9ff; border-radius: 8px; padding: 20px; text-align: center; margin: 30px 0; }
          .amount .number { font-size: 36px; font-weight: 700; color: #1e3a8a; }
          .footer { text-align: center; margin-top: 40px; color: #888; font-size: 12px; }
          .status { display: inline-block; padding: 4px 12px; border-radius: 20px; font-size: 12px; font-weight: 600; text-transform: uppercase; }
          .status.onaylandi { background: #dcfce7; color: #166534; }
          .status.uygulandi { background: #dcfce7; color: #166534; }
          .status.alindi { background: #dbeafe; color: #1e40af; }
          .status.bekliyor { background: #fef3c7; color: #92400e; }
          .status.reddedildi { background: #fee2e2; color: #991b1b; }
          @media print { body { background: white; padding: 0; display: block; min-height: 0; } .no-print { display: none; } }
        </style>
      </head>
      <body>
        <div class="receipt">
          <div class="header">
            <h1>ODEME MAKBUZU</h1>
            <p>${officeName}</p>
          </div>
          <div class="row">
            <span class="label">Musteri</span>
            <span class="value">${clientName}</span>
          </div>
          <div class="row">
            <span class="label">Odeme Tarihi</span>
            <span class="value">${tarih}</span>
          </div>
          <div class="row">
            <span class="label">Odeme Kanali</span>
            <span class="value">${payment.odeme_kanali === 'paytr' ? 'PayTR - Kredi Karti' : payment.odeme_kanali === 'odeal' ? 'Odeal - Kredi Karti' : payment.odeme_tipi === 'eft' ? 'EFT/Havale' : 'Online Odeme'}</span>
          </div>
          <div class="row">
            <span class="label">Referans No</span>
            <span class="value">${payment.gateway_ref || payment.id || '-'}</span>
          </div>
          <div class="row">
            <span class="label">Durum</span>
            <span class="value"><span class="status ${payment.durum || 'bekliyor'}">${payment.durum === 'uygulandi' ? 'Borctan Dusuldu' : payment.durum === 'onaylandi' ? 'Onaylandi' : payment.durum === 'alindi' ? 'Odeme Alindi' : payment.durum === 'reddedildi' ? 'Reddedildi' : 'Onay Bekliyor'}</span></span>
          </div>
          <div class="amount">
            <div class="label">Odeme Tutari</div>
            <div class="number">${fmt(payment.tutar)} TL</div>
          </div>
          ${payment.aciklama ? `<div class="row"><span class="label">Aciklama</span><span class="value">${payment.aciklama}</span></div>` : ''}
          <div class="footer">
            <p>Bu belge elektronik olarak duzenlenmistir.</p>
            <button class="no-print" onclick="window.print()" style="margin-top:20px;padding:10px 20px;background:#1e3a8a;color:white;border:none;border-radius:6px;cursor:pointer;">Yazdir / PDF Kaydet</button>
          </div>
        </div>
      </body>
    </html>
  `
}

export function openReceipt(payment, client, office) {
  const html = generateReceiptHtml({ client, payment, office })
  // GORUNUR uygulama ici pencere: popup engelleyicisi, gizli iframe baski
  // engelleri, bos sekme yazimi sansurleri — hicbiri devreye giremez.
  // Kullanici makbuzu gorur; Yazdir dugmesi ile dogrudan baski/PDF alir.
  try {
    const eski = document.getElementById('mubis-makbuz-pencere')
    if (eski) eski.remove()

    const karart = document.createElement('div')
    karart.id = 'mubis-makbuz-pencere'
    karart.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,0.65);display:flex;align-items:center;justify-content:center;padding:24px;'

    const panel = document.createElement('div')
    panel.style.cssText = 'background:#fff;border-radius:12px;width:100%;max-width:1080px;height:94vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,0.4);'

    const cubuk = document.createElement('div')
    cubuk.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:10px 14px;background:#1e3a8a;color:#fff;flex-shrink:0;'
    const baslik = document.createElement('span')
    baslik.textContent = 'ODEME MAKBUZU'
    baslik.style.cssText = 'font-weight:700;font-size:14px;letter-spacing:0.5px;'
    const dugmeler = document.createElement('div')
    dugmeler.style.cssText = 'display:flex;gap:8px;'
    const yazdir = document.createElement('button')
    yazdir.textContent = 'Yazdir / PDF Kaydet'
    yazdir.style.cssText = 'padding:7px 14px;background:#facc15;color:#1e3a8a;border:none;border-radius:6px;font-weight:700;font-size:13px;cursor:pointer;'
    const kapat = document.createElement('button')
    kapat.textContent = 'Kapat'
    kapat.style.cssText = 'padding:7px 14px;background:rgba(255,255,255,0.15);color:#fff;border:none;border-radius:6px;font-size:13px;cursor:pointer;'
    dugmeler.appendChild(yazdir)
    dugmeler.appendChild(kapat)
    cubuk.appendChild(baslik)
    cubuk.appendChild(dugmeler)

    const cerceve = document.createElement('iframe')
    cerceve.srcdoc = html
    cerceve.title = 'Odeme Makbuzu'
    cerceve.style.cssText = 'flex:1;border:0;width:100%;'

    yazdir.onclick = () => {
      try { cerceve.contentWindow.focus(); cerceve.contentWindow.print() } catch (e) { console.error('Baski hatasi:', e) }
    }
    kapat.onclick = () => karart.remove()

    panel.appendChild(cubuk)
    panel.appendChild(cerceve)
    karart.appendChild(panel)
    document.body.appendChild(karart)
  } catch (e) {
    console.error('Makbuz penceresi acilamadi:', e)
    alert('Makbuz gosterilemedi: ' + ((e && e.message) || e))
  }
}
