const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

let oturumIstegi
let sorguIstegi
const modul = { exports: {} }
const kaynak = fs.readFileSync('gib-yardimci-sunucu/edefter-vps-sorgu.js', 'utf8')
vm.runInNewContext(kaynak, {
  module: modul,
  exports: modul.exports,
  require: id => {
    if (id === './edefter-oturum') return { edefterOturumuOlustur: async istek => {
      oturumIstegi = istek
      return { girisYap: () => istek.dvsGirisYap({ ad: 'temsili-sayfa' }) }
    } }
    if (id === './edefter-sorgu-yurut') return { edefterSorgusuYurut: async istek => {
      sorguIstegi = istek
      const context = await istek.browser.createBrowserContext()
      const oturum = await istek.oturumOlustur(context)
      const kimlik = await oturum.girisYap()
      await context.close()
      return { musteriId: istek.musteriId, yil: istek.yil, tercih: 'aylik', kimlik, sonuclar: [] }
    } }
    throw new Error(`Beklenmeyen modül: ${id}`)
  },
})

const { edefterVpsSorgula } = modul.exports
const musteri = { id: 7, vkn: '1234567890' }
let kapandi = 0
const browser = { createBrowserContext: async () => ({ close: async () => { kapandi += 1 } }) }

async function main() {
  const sonuc = await edefterVpsSorgula({
    musteri,
    musteriler: [musteri],
    yil: 2026,
    aylar: [3, 1, 3],
    kullaniciKodu: 'temsili-kullanici',
    parola: 'temsili-parola',
  }, {
    tarayiciAl: async () => browser,
    dvsGirisYap: async (sayfa, kullanici, parola) => {
      assert.equal(sayfa.ad, 'temsili-sayfa')
      assert.equal(kullanici, 'temsili-kullanici')
      assert.equal(parola, 'temsili-parola')
      return '1234567890'
    },
  })
  assert.equal(sonuc.musteriId, 7)
  assert.equal(sonuc.kimlik, '1234567890')
  assert.equal(kapandi, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(sorguIstegi.aylar)), [1, 3])
  assert.equal(sorguIstegi.parola, undefined)
  assert.equal(sorguIstegi.kullaniciKodu, undefined)
  assert.equal(oturumIstegi.context != null, true)
  await assert.rejects(edefterVpsSorgula({ musteri, musteriler: [musteri], yil: 2026, aylar: [1] }, { tarayiciAl: async () => browser, dvsGirisYap: async () => '' }), /kullanıcı adı ve parolası/)

  const index = fs.readFileSync('gib-yardimci-sunucu/index.js', 'utf8')
  assert.match(index, /"edefter-sorgula": async \(p\) =>/)
  assert.match(index, /p\.is === "edefter-sorgula"\)/)
  assert.match(index, /if \(!SUNUCU_MODU\) throw new Error\('e-Defter paket sorgusu/)

  const sayfa = fs.readFileSync('src/pages/EDefterGonderimListesi.jsx', 'utf8')
  assert.match(sayfa, /ad\.slice\(0, 19\)/)
  assert.match(sayfa, /onClick=\{sorgula\}/)
  assert.match(sayfa, /edefterSorgusuBaslat/)
  assert.match(sayfa, /edefterSorgusuBekle/)
  assert.doesNotMatch(sayfa, /Sorgulama henüz etkin değil/)
  console.log('e-Defter VPS kaydı, güvenli parametre aktarımı ve etkin sorgu arayüzü kontrolleri başarılı.')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
