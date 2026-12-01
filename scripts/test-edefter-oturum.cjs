const assert = require('node:assert/strict')
const { edefterOturumuOlustur } = require('../gib-yardimci-sunucu/edefter-oturum')
const { dvsEdefterGecis, edefterProfilOku } = require('../gib-yardimci-sunucu/edefter-dvs-portal')

function kur({ identity = '1234567890', ikiSayfa = false, gecisYok = false, profilHata = false } = {}) {
  let popup = false
  let adres = 'about:blank'
  const defter = {
    url: () => adres,
    goto: async url => { adres = url },
    evaluate: async fn => {
      if (fn === edefterProfilOku && !profilHata) return { identity, value: 'Aylık' }
      throw new Error('okunamadı')
    },
    waitForResponse: async () => {},
  }
  let dvsAdres = 'about:blank'
  const dvs = {
    url: () => dvsAdres,
    goto: async url => { dvsAdres = url },
    evaluate: async fn => {
      assert.equal(fn, dvsEdefterGecis)
      if (!gecisYok) { popup = true; adres = 'https://edefter.gib.gov.tr/default/home' }
      return 'gecis-baslatildi'
    },
  }
  const context = { newPage: async () => dvs, pages: async () => popup ? [dvs, defter, ...(ikiSayfa ? [defter] : [])] : [dvs] }
  return edefterOturumuOlustur({ context, dvsGirisYap: async () => identity, bekle: async () => {} })
}
async function main() {
  const oturum = kur()
  assert.equal(await oturum.girisYap(), '1234567890')
  assert.deepEqual(await oturum.profilOku(), { identity: '1234567890', value: 'Aylık' })
  const paket = await oturum.paketSayfasiniAc()
  assert.equal(typeof paket.donemSec, 'function')
  const ikiz = kur({ ikiSayfa: true })
  await assert.rejects(ikiz.girisYap(), /tekil/)
  const yok = kur({ gecisYok: true })
  await assert.rejects(yok.girisYap(), /tamamlanmadı/)
  const hatali = kur({ identity: '' })
  await assert.rejects(hatali.girisYap(), /kimliği/)
  const bozukProfil = kur({ profilHata: true })
  await bozukProfil.girisYap()
  await assert.rejects(bozukProfil.profilOku(), /okunamadı/)
  console.log('e-Defter DVS oturumu ve güvenli yönlendirme kontrolleri başarılı.')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
