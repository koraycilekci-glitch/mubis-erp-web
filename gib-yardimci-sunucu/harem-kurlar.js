'use strict'
// Harem Altın canlı fiyat köprüsü.
// ---------------------------------------------------------------------------
// canlipiyasalar.haremaltin.com fiyatları Socket.IO (WebSocket) üzerinden
// yayınlar; HTTP üzerinden JSON veren bir uç noktası yoktur ve Cloudflare
// Workers dışarıya WebSocket açamaz. Bu yüzden kalıcı bağlantı VPS'te kurulur,
// son fiyatlar bellekte tutulur ve /harem-kurlar ucu ile JSON olarak sunulur.
//
// Bağlantı koptuğunda üstel geri çekilmeyle yeniden bağlanır; son başarılı
// fiyatlar her zaman elde kalır (ekran boş kalmaz).

const WebSocket = require('ws')

const SOCKET_URL = 'wss://hrmsocketonly.haremaltin.com/socket.io/?EIO=4&transport=websocket'
const ORIGIN = 'https://canlipiyasalar.haremaltin.com'

// Ekranda gösterilecek altın türleri → Harem Altın fiyat kodu
const ALTIN_ESLEME = [
  { kod: 'gram', ad: 'Gram', harem: 'ALTIN' },
  { kod: 'ceyrek', ad: 'Çeyrek', harem: 'CEYREK_YENI' },
  { kod: 'yarim', ad: 'Yarım', harem: 'YARIM_YENI' },
  { kod: 'cumhuriyet', ad: 'Cumhuriyet', harem: 'ATA_YENI' },
  { kod: 'ons', ad: 'Ons (USD)', harem: 'ONS', para: 'USD' },
]

const durum = {
  fiyatlar: {},          // { ALTIN: { alis, satis, kapanis, tarih }, ... }
  sonPaket: null,        // son veri zamanı (ISO)
  bagli: false,
  sonHata: null,
  deneme: 0,
  basladi: false,
  socket: null,
}

const sayi = (deger) => {
  if (deger == null || deger === '') return null
  const n = Number(String(deger).replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

const yuzde = (yeni, onceki) => {
  if (yeni == null || onceki == null || !onceki) return null
  return Math.round(((yeni - onceki) / onceki) * 10000) / 100
}

function fiyatlariIsle(veri) {
  if (!veri || typeof veri !== 'object') return
  const simdi = Date.now()
  let degisti = false
  for (const [kod, kayit] of Object.entries(veri)) {
    if (!kayit || typeof kayit !== 'object') continue
    durum.fiyatlar[kod] = {
      alis: sayi(kayit.alis),
      satis: sayi(kayit.satis),
      kapanis: sayi(kayit.kapanis),
      tarih: kayit.tarih || null,
    }
    degisti = true
  }
  if (degisti) {
    durum.sonPaket = new Date(simdi).toISOString()
    durum.sonHata = null
  }
}

function baglan() {
  if (durum.socket) {
    try { durum.socket.removeAllListeners(); durum.socket.terminate() } catch { /* yoksay */ }
    durum.socket = null
  }
  let ws
  try {
    ws = new WebSocket(SOCKET_URL, {
      headers: { Origin: ORIGIN, 'User-Agent': 'Mozilla/5.0 (MUBiS kurlar koprusu)' },
      handshakeTimeout: 20000,
    })
  } catch (hata) {
    durum.sonHata = String(hata?.message || hata)
    yenidenDene()
    return
  }
  durum.socket = ws

  ws.on('open', () => {
    durum.bagli = true
    durum.deneme = 0
    durum.sonHata = null
    console.log('[harem-kurlar] baglanti kuruldu')
  })

  ws.on('message', (ham) => {
    const metin = Buffer.isBuffer(ham) ? ham.toString('utf8') : String(ham)
    // Engine.IO: "0{...}" el sıkışma, "2" ping, "3" pong, "42[...]" Socket.IO olayı
    if (metin.startsWith('0')) {
      try { ws.send('40') } catch { /* yoksay */ }
      return
    }
    if (metin === '2') {
      try { ws.send('3') } catch { /* yoksay */ }
      return
    }
    if (!metin.startsWith('42')) return
    try {
      const paket = JSON.parse(metin.slice(2))
      const olay = paket?.[0]
      if (olay !== 'price_changed') return
      fiyatlariIsle(paket?.[1]?.data)
    } catch { /* bozuk paket: yoksay */ }
  })

  ws.on('close', () => {
    durum.bagli = false
    yenidenDene()
  })

  ws.on('error', (hata) => {
    durum.bagli = false
    durum.sonHata = String(hata?.message || hata)
  })
}

function yenidenDene() {
  if (!durum.basladi) return
  durum.deneme += 1
  const bekle = Math.min(30000, 1000 * 2 ** Math.min(durum.deneme, 5))
  setTimeout(() => {
    if (!durum.basladi || durum.bagli) return
    baglan()
  }, bekle).unref?.()
}

function baslat() {
  if (durum.basladi) return
  durum.basladi = true
  baglan()
  // Emniyet: bağlantı sessizce ölmüşse 2 dakikada bir yeniden kur.
  setInterval(() => {
    if (durum.bagli) return
    baglan()
  }, 120000).unref?.()
}

// /harem-kurlar yanıtı: UI'nin beklediği sade yapı.
function haremKurlarJson() {
  const altin = ALTIN_ESLEME.map((esleme) => {
    const f = durum.fiyatlar[esleme.harem] || {}
    const fiyat = f.satis ?? f.alis ?? null
    return {
      kod: esleme.kod,
      ad: esleme.ad,
      para: esleme.para || 'TRY',
      alis: f.alis ?? null,
      satis: f.satis ?? null,
      fiyat,
      degisim: yuzde(fiyat, f.kapanis),
      tarih: f.tarih || null,
    }
  }).filter((a) => a.fiyat != null)

  return {
    ok: altin.length > 0,
    kaynak: 'Harem Altın',
    bagli: durum.bagli,
    guncelleme: durum.sonPaket || new Date().toISOString(),
    sonHata: durum.sonHata,
    altin,
  }
}

module.exports = { baslat, haremKurlarJson }
