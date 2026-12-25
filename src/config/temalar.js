// MUBiS ERP — Özel Günler Tema Sistemi: tema kataloğu
// ------------------------------------------------------------
// Tüm temalar veri odaklıdır: yeni bir tema eklemek için buraya bir kayıt
// eklemek yeterlidir (bileşenler bu kaydı okur). Hiçbir tema kodda kalıcı
// olarak açık değildir; Ayarlar > Özel Günler Teması bölümünden açılıp
// kapatılır (admin / personel). Varsayılan durum: tüm temalar kapalıdır.
//
// Alanlar:
//   id          benzersiz anahtar
//   ad / kisa   görünen ad
//   ikon        emoji ikon (menü, rozet)
//   ton         renk paleti anahtarı: 'altin' | 'kirmizi' | 'siyah'
//   baslik      büyük banner başlığı (web sitesi / karşılama)
//   mesaj       karşılama mesajı (müşteri + personel)
//   selamlama   yönetici banner selamlaması ("2027'ye Merhaba" vb.)
//   altYazi     banner altındaki sıcak kapanış cümlesi
//   donem       varsayılan tarih aralığı (her yıl) — [ay, gün] başlangıç/bitiş
//   efektler    { kar, parilti, fisek, sapka, konfeti, bayrak, isik }
//   yil         varsayılan sene (görselde büyük yazı olarak kullanılır)
//   ulusal      resmi gün bayrağı kullanılsın mı (ay-yıldız şeridi)

export const TEMA_AYLARI = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'
]

export const TEMA_TONLARI = {
  altin: {
    cerceve: 'rgba(251, 191, 36, 0.55)',
    parlak: '#fde68a',
    vurgu: '#fbbf24',
    buz: '#7dd3fc',
    banner: 'linear-gradient(115deg, #071a3a 0%, #0c2f63 42%, #123c78 68%, #0a1f4a 100%)',
    parilti: 'rgba(253, 224, 71, 0.85)'
  },
  kirmizi: {
    cerceve: 'rgba(248, 113, 113, 0.55)',
    parlak: '#fecaca',
    vurgu: '#ef4444',
    buz: '#fca5a5',
    banner: 'linear-gradient(115deg, #3b0a0f 0%, #7f1d1d 45%, #991b1b 70%, #3b0a0f 100%)',
    parilti: 'rgba(254, 202, 202, 0.8)'
  },
  siyah: {
    cerceve: 'rgba(203, 213, 225, 0.4)',
    parlak: '#e2e8f0',
    vurgu: '#94a3b8',
    buz: '#cbd5e1',
    banner: 'linear-gradient(115deg, #0b1220 0%, #1e293b 50%, #0b1220 100%)',
    parilti: 'rgba(226, 232, 240, 0.6)'
  }
}

// Her tema için gösterilebilecek efektler
export const TEMA_EFEKTLERI = [
  { id: 'kar', ad: 'Hafif kar yağışı', aciklama: 'Üç ekranın tamamında (web, yönetici, müşteri)' },
  { id: 'parilti', ad: 'Altın parıltılar', aciklama: 'Karşılama alanlarında' },
  { id: 'fisek', ad: 'Havai fişek / 2027 animasyonu', aciklama: 'Üst banner' },
  { id: 'sapka', ad: 'Yılbaşı şapkası', aciklama: 'MUBİS kalem karakteri ve asistan' },
  { id: 'konfeti', ad: 'Konfeti animasyonu', aciklama: 'Sadece 31 Aralık ve 1 Ocak' },
  { id: 'bayrak', ad: 'Bayrak / ay-yıldız şeridi', aciklama: 'Resmi günlerde banner süsü' },
  { id: 'isik', ad: 'Altın ışık efektleri', aciklama: 'Yönetici paneli kart parlamaları' }
]

export const VARSAYILAN_TEMALAR = [
  {
    id: 'yilbasi',
    ad: 'Yılbaşı',
    kisa: 'Yılbaşı',
    ikon: '🎄',
    ton: 'altin',
    yil: 2027,
    donem: { bas: [12, 20], bit: [1, 6] },
    efektler: { kar: true, parilti: true, fisek: true, sapka: true, konfeti: true, bayrak: false, isik: true },
    baslik: "2027'de Dijital Dönüşüm Devam Ediyor!",
    selamlama: "2027'ye Merhaba",
    mesaj: 'Yeni bir yıl, yeni umutlar ve birlikte daha güçlü bir gelecek...',
    altYazi: 'MUBİS ailesi olarak mutlu, sağlıklı ve başarılı bir yıl dileriz.'
  },
  {
    id: 'nisan23',
    ad: '23 Nisan Ulusal Egemenlik ve Çocuk Bayramı',
    kisa: '23 Nisan',
    ikon: '🎈',
    ton: 'kirmizi',
    yil: null,
    donem: { bas: [4, 23], bit: [4, 23] },
    efektler: { kar: false, parilti: true, fisek: false, sapka: false, konfeti: true, bayrak: true, isik: true },
    baslik: '23 Nisan Ulusal Egemenlik ve Çocuk Bayramımız Kutlu Olsun!',
    selamlama: '23 Nisan Kutlu Olsun',
    mesaj: 'Ulusal egemenliğimizin ve çocuklarımızın bayramı kutlu olsun.',
    altYazi: 'MUBİS ailesi olarak 23 Nisan Ulusal Egemenlik ve Çocuk Bayramını kutlarız.'
  },
  {
    id: 'mayis19',
    ad: "19 Mayıs Atatürk'ü Anma, Gençlik ve Spor Bayramı",
    kisa: '19 Mayıs',
    ikon: '🇹🇷',
    ton: 'kirmizi',
    yil: null,
    donem: { bas: [5, 19], bit: [5, 19] },
    efektler: { kar: false, parilti: true, fisek: false, sapka: false, konfeti: false, bayrak: true, isik: true },
    baslik: "19 Mayıs Atatürk'ü Anma, Gençlik ve Spor Bayramımız Kutlu Olsun!",
    selamlama: '19 Mayıs Kutlu Olsun',
    mesaj: 'Samsun’dan başlayan bağımsızlık yolculuğunu gençlerimizle sürdürüyoruz.',
    altYazi: 'MUBİS ailesi olarak 19 Mayıs Atatürk’ü Anma, Gençlik ve Spor Bayramını kutlarız.'
  },
  {
    id: 'agustos30',
    ad: '30 Ağustos Zafer Bayramı',
    kisa: '30 Ağustos',
    ikon: '🏅',
    ton: 'kirmizi',
    yil: null,
    donem: { bas: [8, 30], bit: [8, 30] },
    efektler: { kar: false, parilti: true, fisek: false, sapka: false, konfeti: false, bayrak: true, isik: true },
    baslik: '30 Ağustos Zafer Bayramımız Kutlu Olsun!',
    selamlama: '30 Ağustos Kutlu Olsun',
    mesaj: 'Zaferin ve bağımsızlığın gururunu birlikte yaşıyoruz.',
    altYazi: 'MUBİS ailesi olarak 30 Ağustos Zafer Bayramını kutlarız.'
  },
  {
    id: 'ekim29',
    ad: '29 Ekim Cumhuriyet Bayramı',
    kisa: '29 Ekim',
    ikon: '⭐',
    ton: 'kirmizi',
    yil: null,
    donem: { bas: [10, 29], bit: [10, 29] },
    efektler: { kar: false, parilti: true, fisek: false, sapka: false, konfeti: false, bayrak: true, isik: true },
    baslik: '29 Ekim Cumhuriyet Bayramımız Kutlu Olsun!',
    selamlama: '29 Ekim Kutlu Olsun',
    mesaj: 'Cumhuriyetin ışığında, birlikte daha aydınlık yarınlara.',
    altYazi: 'MUBİS ailesi olarak 29 Ekim Cumhuriyet Bayramını kutlarız.'
  },
  {
    id: 'kasim10',
    ad: '10 Kasım Atatürk’ü Anma Günü',
    kisa: '10 Kasım',
    ikon: '🕊️',
    ton: 'siyah',
    yil: null,
    donem: { bas: [11, 10], bit: [11, 10] },
    efektler: { kar: false, parilti: false, fisek: false, sapka: false, konfeti: false, bayrak: false, isik: false },
    baslik: '10 Kasım 1938 — Sonsuz Saygı ve Özlemle Anıyoruz.',
    selamlama: '10 Kasım',
    mesaj: 'Cumhuriyetimizin kurucusu Gazi Mustafa Kemal Atatürk’ü saygı, minnet ve rahmetle anıyoruz.',
    altYazi: 'MUBiS ailesi olarak Atatürk’ü saygı ve özlemle anıyoruz.'
  }
]

// Tema kaydını "yönetim biçimi"ne çevirir: { aktif, zamanli, bas, bit, efektler }
// `bas` / `bit`: { ay, gun } (her yıl tekrarlayan aralık) ya da null.
export function temaAyarlari(kayit, katalogKaydi) {
  const k = katalogKaydi || VARSAYILAN_TEMALAR.find(t => t.id === kayit?.id) || {}
  const efe = { ...(k.efektler || {}) }
  for (const e of TEMA_EFEKTLERI) {
    if (kayit?.efektler && typeof kayit.efektler[e.id] === 'boolean') efe[e.id] = kayit.efektler[e.id]
  }
  return {
    id: kayit?.id || k.id,
    aktif: kayit?.aktif === true,
    zamanli: kayit?.zamanli !== false,
    bas: kayit?.bas || (k.donem ? { ay: k.donem.bas[0], gun: k.donem.bas[1] } : null),
    bit: kayit?.bit || (k.donem ? { ay: k.donem.bit[0], gun: k.donem.bit[1] } : null),
    efektler: efe
  }
}

// Salt tarih karşılaştırması (saat dilimi kayması olmasın diye ay/gün sayıları)
const gunSeri = (ay, gun) => (Number(ay) || 1) * 100 + (Number(gun) || 1)

// Verilen tarihin (Date) tema penceresinde olup olmadığı.
// Aralık Ocak'a taşabilir (ör. 20 Aralık – 6 Ocak): bas > bit ise sarmalı.
export function temaPenceresinde(ayar, tarih = new Date()) {
  if (!ayar?.bas?.ay || !ayar?.bas?.gun || !ayar?.bit?.ay || !ayar?.bit?.gun) return true
  const bugun = gunSeri(tarih.getMonth() + 1, tarih.getDate())
  const bas = gunSeri(ayar.bas.ay, ayar.bas.gun)
  const bit = gunSeri(ayar.bit.ay, ayar.bit.gun)
  if (bas <= bit) return bugun >= bas && bugun <= bit
  return bugun >= bas || bugun <= bit
}

// Yönetim listesini (app_settings `ozel_gun_temalari` JSON) katalogla birleştirir.
export function temaListesiniCoz(raw) {
  let kayitlar = []
  try {
    const j = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (j && Array.isArray(j.temalar)) kayitlar = j.temalar
  } catch { kayitlar = [] }
  return VARSAYILAN_TEMALAR.map(k => {
    const kayit = kayitlar.find(t => t && t.id === k.id)
    return { ...k, ...temaAyarlari(kayit || { id: k.id }, k) }
  })
}

// Hangi tema şu anda görünür? Öncelik: zamanlı + penceresinde olan aktif tema.
// `konfetiGunu`: 31 Aralık veya 1 Ocak (yalnızca yılbaşı teması için değil,
// konfeti efekti açık olan herhangi bir temada sadece bu iki günde çalışır).
export function aktifTemayiBul(liste, tarih = new Date()) {
  const aktifler = (liste || []).filter(t => t.aktif)
  if (!aktifler.length) return null
  const zamanli = aktifler.filter(t => t.zamanli && temaPenceresinde(t, tarih))
  if (zamanli.length) return zamanli[0]
  // Zamanlı aktif tema pencerede değilse "elle açık" temalar (zamanlama kapalı)
  const elle = aktifler.filter(t => !t.zamanli)
  return elle[0] || null
}

export function konfetiGunuMu(tarih = new Date()) {
  const ay = tarih.getMonth() + 1
  const gun = tarih.getDate()
  return (ay === 12 && gun === 31) || (ay === 1 && gun === 1)
}

// Ayarı birleştir: hem `temalar` listesi hem de `aktif` özet bayrağı tutulur.
export function temaAyarlariJson(liste) {
  const temalar = (liste || []).map(t => ({
    id: t.id,
    aktif: t.aktif === true,
    zamanli: t.zamanli !== false,
    bas: t.bas || null,
    bit: t.bit || null,
    efektler: t.efektler || {}
  }))
  const aktifIdler = temalar.filter(t => t.aktif).map(t => t.id)
  return JSON.stringify({ aktif: aktifIdler.length > 0, aktifIdler, temalar })
}

export function temaBul(id, liste) {
  return (liste || []).find(t => t.id === id) || null
}
