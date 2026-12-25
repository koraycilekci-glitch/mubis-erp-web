const assert = require('node:assert/strict')
const { modernZipYakala } = require('../gib-yardimci-sunucu/luca-fatura-sayfalama')

function capture(response) {
  const jq = { ajax(options) { options.success(response) } }
  global.window = {
    location: { href: 'https://example.invalid/', origin: 'https://example.invalid' },
    $j: jq,
    atob(value) { return Buffer.from(value, 'base64').toString('latin1') },
    Luca: { board() {} },
    topluFaturaZipIndir() {
      jq.ajax({ url: '/luca/gib530/toplu_fatura_indir.jq', data: JSON.stringify({ params: { islem: 'toplu_zip_indir' } }) })
    }
  }
  try {
    assert.equal(modernZipYakala(), true)
    window.topluFaturaZipIndir()
    return { ...window.__mubisZipKap }
  } finally { delete global.window }
}

const unknownSession = capture({ session: false })
assert.equal(unknownSession.faz, 'hata')
assert.match(unknownSession.hata, /oturum.*beklenmeyen yanıt/i)
assert.doesNotMatch(unknownSession.hata, /false/)
assert.equal(capture({}).hata, 'Luca ZIP verisi boş.')
assert.equal(capture({ session: false, error: 'Örnek hizmet hatası' }).hata, 'Örnek hizmet hatası')
const success = capture({ session: true, data: { zip: Buffer.from('PK\u0003\u0004test').toString('base64') } })
assert.equal(success.faz, 'hazir')
assert.equal(success.boyut, 8)
console.log('PASS: belirsiz oturum yanıtı güvenli hata verir, ZIP davranışı korunur.')
