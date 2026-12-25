// Oda / Dernek yıllık aidat hatırlatması
//
// Kural:
//   * Ticaret Odası (ve Sanayi/Esnaf Odası) → Haziran ve Ekim aylarında
//     ayın 20 ve 30'unda "ticaret odası aidatınızı ödemeyi unutmayın"
//   * Dernek → Ocak ayında ayın 20 ve 30'unda
//     "dernek yıllık ödemenizi unutmayın"
//
// Gönderim: müşteri kartındaki WA işaretli TÜM numaralara WhatsApp (VPS/yerel
// yardımcı üzerinden). oda_hatirlatma=true olan müşterilere gönderilir.
// Aynı müşteriye aynı yıl+ay için tekrar mesaj gitmez (oda_hatirlatma_log).

export const ODA_TURU_ETIKET = {
  ticaret_odasi: 'Ticaret Odası',
  sanayi_odasi: 'Sanayi Odası',
  esnaf_odasi: 'Esnaf / Sanatkarlar Odası',
  ismmm: 'İSMMMO',
  ismmmo: 'İSMMMO',
  baro: 'Baro',
  mimarlar_muhendisler_odasi: 'Mimarlar / Mühendisler Odası',
  dernek: 'Dernek',
  yok: 'Yok'
}

// Hangi ay(lar)da hangi tür hatırlatma gider (0-based ay indeksi).
// Her kurumun GERÇEK ödeme takvimi:
//   İSMMMO : Maktu aidat → Ocak  |  Nispi 1. taksit → Mayıs  |  Nispi 2. taksit → Ekim
//   Baro   : 1. taksit → Ocak    |  2. taksit → Temmuz
//   Mimarlar/Mühendisler Odası : Ocak sonu (yıllık)
//   Ticaret/Sanayi/Esnaf : Haziran & Ekim
//   Dernek : Ocak
export const ODA_HATIRLATMA_AYLARI = {
  ticaret_odasi: [5, 9], // Haziran, Ekim
  sanayi_odasi: [5, 9],
  esnaf_odasi: [5, 9],
  mimarlar_muhendisler_odasi: [0], // Ocak sonu (yıllık aidat)
  ismmm: [0, 4, 9], // Ocak (maktu), Mayıs (nispi 1), Ekim (nispi 2)
  ismmmo: [0, 4, 9],
  baro: [0, 6], // Ocak (1. taksit), Temmuz (2. taksit)
  dernek: [0] // Ocak
}

export const ODA_HATIRLATMA_GUNLERI = [20, 30]

export function odaTuruBelirle(client) {
  const secili = String(client?.odaDernek || client?.oda_dernek || '').trim()
  if (secili) return secili
  // Seçim yapılmamışsa türden türet (şirket → ticaret odası, diğer → dernek)
  const tip = String(client?.type || '').toLowerCase()
  return ['company', 'adi_ortaklik'].includes(tip) ? 'ticaret_odasi' : 'dernek'
}

export function odaHatirlatmaMetni(odaTuru, { yil, donemEtiket, ay }) {
  const etiket = ODA_TURU_ETIKET[odaTuru] || 'Oda/Dernek'
  // Ay indeksi (0-based) taksit metnini belirler
  const m = typeof ay === 'number' ? (ay > 11 ? ay - 1 : ay) : new Date().getMonth()

  if (odaTuru === 'dernek') {
    return `Sayın üyemiz, ${yil} yılı ${etiket} yıllık ödemenizi unutmayınız. ` +
      'Ödemenizi son ödeme tarihine kadar yapmanızı rica ederiz. İyi günler dileriz.'
  }
  if (odaTuru === 'ismmmo' || odaTuru === 'ismmm') {
    const taksit = m === 0 ? 'maktu aidatınızı (Ocak ayı sonuna kadar)'
      : m === 4 ? 'nispi aidat 1. taksitini (Mayıs ayı)'
        : m === 9 ? 'nispi aidat 2. taksitini (Ekim ayı)'
          : 'aidatınızı'
    return `Sayın üyemiz, ${yil} yılı İSMMMO ${taksit} ödemeyi unutmayınız. ` +
      'Ödemenizi son ödeme tarihine kadar yapmanızı rica ederiz. İyi günler dileriz.'
  }
  if (odaTuru === 'baro') {
    const taksit = m === 0 ? '1. taksitini (31 Ocak)' : m === 6 ? '2. taksitini (31 Temmuz)' : 'aidat taksitinizi'
    return `Sayın üyemiz, ${yil} yılı Baro aidat ${taksit} ödemeyi unutmayınız. ` +
      'Ödemenizi son ödeme tarihine kadar yapmanızı rica ederiz. İyi günler dileriz.'
  }
  if (odaTuru === 'mimarlar_muhendisler_odasi') {
    return `Sayın üyemiz, ${yil} yılı ${etiket} yıllık aidatınızı (Ocak ayı sonuna kadar) ödemeyi unutmayınız. ` +
      'Ödemenizi son ödeme tarihine kadar yapmanızı rica ederiz. İyi günler dileriz.'
  }
  return `Sayın üyemiz, ${yil} yılı ${etiket} aidatınızı ödemeyi unutmayınız. ` +
    'Ödemenizi son ödeme tarihine kadar yapmanızı rica ederiz. İyi günler dileriz.'
}

// Verilen tarihte (varsayılan bugün) gönderilecek hatırlatmaları döndürür.
// DB'den oda_hatirlatma=true müşterileri çekip ay/gün kuralına göre filtreler.
export async function odaHatirlatmaListesi(supabase, tarih = new Date()) {
  const yil = tarih.getFullYear()
  const ay = tarih.getMonth() + 1 // 1-12
  const gun = tarih.getDate()

  if (!ODA_HATIRLATMA_GUNLERI.includes(gun)) {
    return { yil, ay, gun, uygunGun: false, liste: [] }
  }

  const { data, error } = await supabase
    .from('clients')
    .select('id,name,company,short_name,type,oda_dernek,oda_hatirlatma,phone,whatsapp,phonenumbers,close_date,transfer_out_date')
    .eq('oda_hatirlatma', true)
    .limit(2000)
  if (error) throw new Error('Müşteri listesi okunamadı: ' + error.message)

  const liste = []
  for (const c of (data || [])) {
    // Kapalı / devir giden müşteriye hatırlatma gönderilmez
    if (c.close_date || c.transfer_out_date) continue
    const tur = odaTuruBelirle(c)
    if (tur === 'yok') continue
    const aylar = ODA_HATIRLATMA_AYLARI[tur] || []
    if (!aylar.includes(ay - 1)) continue
    liste.push({ ...c, odaTuru: tur })
  }
  return { yil, ay, gun, uygunGun: true, liste }
}

// Müşteri kartındaki WA işaretli tüm numaralar (tekrarsız).
export function odaWhatsAppNumaralari(client) {
  const normalize = (p) => {
    let t = String(p || '').replace(/\D/g, '')
    if (t.startsWith('0')) t = t.slice(1)
    if (t && !t.startsWith('90')) t = '90' + t
    return t
  }
  const gorulen = new Set()
  const sonuc = []
  const ekle = (p) => {
    const n = normalize(p)
    if (!n || n.length < 12 || gorulen.has(n)) return
    gorulen.add(n)
    sonuc.push(n)
  }
  const liste = Array.isArray(client?.phonenumbers) ? client.phonenumbers : []
  for (const kisi of liste) {
    if (!kisi || typeof kisi !== 'object') continue
    if (kisi.isWhatsapp === false) continue
    ekle(kisi.phone)
  }
  if (client?.phone) ekle(client.phone)
  if (client?.whatsapp) ekle(client.whatsapp)
  return sonuc
}
