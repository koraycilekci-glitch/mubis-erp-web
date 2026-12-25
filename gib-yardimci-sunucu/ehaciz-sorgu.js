'use strict'

const { hacizListesiniCoz } = require('./ehaciz-liste')
const { hacizSonucunuDogrula } = require('./ehaciz-sonuc')
const { DvsDogrulamaGerekliHatasi } = require('./ehaciz-dvs-giris')

async function ehacizSorgula({ surucu, kimlik, durduruldu = () => false }) {
  if (typeof durduruldu !== 'function') throw new Error('Durdurma kontrolü hazır değil.')
  const durdurmayiKontrolEt = () => {
    if (durduruldu()) throw new Error('e-Haciz sorgusu durduruldu.')
  }
  const beklenenKimlik = String(kimlik || '').trim()
  if (!/^\d{10,11}$/.test(beklenenKimlik)) throw new Error('Mükellef kimliği doğrulanamadı.')
  if (!surucu || ['baslat', 'kimlikOku', 'internetVergiDairesiAc', 'turAc', 'listeOku', 'detayOku', 'kapat'].some(ad => typeof surucu[ad] !== 'function')) throw new Error('Haciz sorgu sürücüsü hazır değil.')
  const sonuclar = {}
  let sorguHatasi = null
  let sorguBasarisiz = false
  let kapanisHatasi = false
  try {
    durdurmayiKontrolEt()
    await surucu.baslat()
    durdurmayiKontrolEt()
    if (String(await surucu.kimlikOku('dvs') || '').trim() !== beklenenKimlik) throw new Error('Mükellef kimliği doğrulanamadı.')
    durdurmayiKontrolEt()
    await surucu.internetVergiDairesiAc()
    durdurmayiKontrolEt()
    if (String(await surucu.kimlikOku('internet') || '').trim() !== beklenenKimlik) throw new Error('Mükellef kimliği doğrulanamadı.')
    for (const tur of ['arac', 'banka']) {
      durdurmayiKontrolEt()
      try {
        await surucu.turAc(tur)
        durdurmayiKontrolEt()
        const liste = hacizListesiniCoz(tur, await surucu.listeOku(tur))
        const kayitlar = []
        for (const kayit of liste.kayitlar) {
          durdurmayiKontrolEt()
          const detaylar = await surucu.detayOku(tur, kayit.bildiriNo)
          durdurmayiKontrolEt()
          kayitlar.push({ ...kayit, detaylar })
        }
        durdurmayiKontrolEt()
        const sonuc = hacizSonucunuDogrula(tur, { ...liste, kayitlar, dogrulandi: true, kimlikDogrulandi: true })
        sonuclar[tur] = { ok: true, dogrulandi: true, kimlikDogrulandi: true, ...sonuc }
      } catch {
        durdurmayiKontrolEt()
        sonuclar[tur] = { ok: false, hata: 'Haciz sorgusu doğrulanamadı.' }
      }
    }
  } catch (error) {
    sorguBasarisiz = true
    sorguHatasi = error
  } finally {
    try { await surucu.kapat() } catch { kapanisHatasi = true }
  }
  if (kapanisHatasi) throw new Error('GİB oturumu güvenli biçimde kapatılamadı.')
  if (sorguHatasi instanceof DvsDogrulamaGerekliHatasi) throw new DvsDogrulamaGerekliHatasi()
  if (sorguHatasi?.message === 'Mükellef kimliği doğrulanamadı.' || sorguHatasi?.message === 'e-Haciz sorgusu durduruldu.') throw sorguHatasi
  if (sorguBasarisiz) throw new Error('GİB oturumu veya yönlendirmesi doğrulanamadı.')
  return sonuclar
}

module.exports = { ehacizSorgula }
