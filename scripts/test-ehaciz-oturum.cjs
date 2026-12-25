const assert = require('node:assert/strict')
const { ehacizOturumuOlustur } = require('../gib-yardimci-sunucu/ehaciz-oturum')
const { ehacizSorgula } = require('../gib-yardimci-sunucu/ehaciz-sorgu')

const kimlik = '1234567890'
const liste = tur => ({
  sayfaTamamlandi: true,
  baslik: tur === 'arac' ? 'Araçlara Uygulanan Elektronik Hacizler' : 'Banka Hesaplarına Uygulanan Elektronik Hacizler',
  sutunlar: tur === 'arac' ? ['Vergi Dairesi Adı', 'Haciz Bildirisi No', 'Haciz Bildirisi Tutarı (TL)', 'Detay'] : ['Vergi Dairesi Adı', 'Haciz Bildirisi No', 'Haciz Bildirisi Tutarı (TL)', 'Haciz Durumu', 'Detay'],
  satirlar: [], sayacMetni: 'Toplam 0 kayıt', bosDogrulandi: true
})

function ortam({ ayniSekme = false, yabanciPopup = false, kimlikFarkli = false, kapatmaHatasi = false } = {}) {
  const cagrilar = []
  let adres = 'about:blank'
  let digerSayfa = null
  const hedef = {}
  const baskaHedef = {}
  const popup = { url: () => 'https://intvrg.gib.gov.tr/', target: () => ({ opener: () => yabanciPopup ? baskaHedef : hedef }) }
  const sayfa = {
    url: () => adres,
    target: () => hedef,
    goto: async url => { adres = url; cagrilar.push('goto') },
    frames: () => [{ evaluateHandle: async (_eylem, adim) => ({
      asElement: () => ({ click: async () => {
        cagrilar.push(adim)
        if (adim === 'onay') {
          if (ayniSekme) adres = 'https://intvrg.gib.gov.tr/'
          else digerSayfa = popup
        }
      } }),
      dispose: async () => {}
    }) }]
  }
  const context = {
    newPage: async () => sayfa,
    pages: async () => [sayfa, ...(digerSayfa ? [digerSayfa] : [])],
    close: async () => { cagrilar.push('kapat'); if (kapatmaHatasi) throw new Error('gizli hata') }
  }
  const browser = {
    wsEndpoint: () => '',
    close: async () => cagrilar.push('tarayici-kapat'),
    createIncognitoBrowserContext: async () => { cagrilar.push('yalitilmis'); return context }
  }
  const surucu = ehacizOturumuOlustur({
    launch: async () => browser,
    executablePath: process.execPath,
    girisYap: async () => cagrilar.push('giris'),
    kimlikOku: async ({ asama }) => { cagrilar.push(asama); return kimlikFarkli && asama === 'internet' ? '1111111111' : kimlik },
    turAc: async ({ tur }) => cagrilar.push(tur),
    listeOku: async ({ tur }) => liste(tur),
    detayOku: async () => { throw new Error('Boş listede detay çağrılmamalı') },
    bekle: async () => {}
  })
  return { surucu, cagrilar }
}

;(async () => {
  for (const ayniSekme of [false, true]) {
    const test = ortam({ ayniSekme })
    const sonuc = await ehacizSorgula({ surucu: test.surucu, kimlik })
    assert.equal(sonuc.arac.ok, true)
    assert.equal(sonuc.banka.ok, true)
    assert.deepEqual(test.cagrilar, ['yalitilmis', 'goto', 'giris', 'dvs', 'kart', 'onay', 'internet', 'arac', 'banka', 'kapat', 'tarayici-kapat'])
  }
  const uyusmaz = ortam({ kimlikFarkli: true })
  await assert.rejects(ehacizSorgula({ surucu: uyusmaz.surucu, kimlik }), /kimliği/)
  assert.equal(uyusmaz.cagrilar.includes('arac'), false)
  assert.equal(uyusmaz.cagrilar.at(-1), 'tarayici-kapat')

  const yabanci = ortam({ yabanciPopup: true })
  await assert.rejects(ehacizSorgula({ surucu: yabanci.surucu, kimlik }), /yönlendirmesi/)
  assert.equal(yabanci.cagrilar.filter(adim => adim === 'onay').length, 1)
  assert.equal(yabanci.cagrilar.at(-1), 'tarayici-kapat')

  const kapatma = ortam({ kapatmaHatasi: true })
  await assert.rejects(ehacizSorgula({ surucu: kapatma.surucu, kimlik }), /güvenli biçimde kapatılamadı/)
  assert.throws(() => ehacizOturumuOlustur({ browser: {} }), /Yalıtılmış/)
  console.log('e-Haciz yalıtılmış oturum testleri geçti')
})().catch(hata => { console.error(hata); process.exitCode = 1 })
