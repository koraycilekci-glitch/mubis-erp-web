const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { createHash, webcrypto } = require('node:crypto')
const { pathToFileURL } = require('node:url')
const vm = require('node:vm')

async function main() {
  globalThis.crypto = webcrypto
  const { faturaDosyasiniDogrula } = await import(pathToFileURL(path.resolve('src/utils/faturaDosyaDogrulama.js')).href)
  const { arsiveGuvenliKopyala, indirVeDogrula } = require('../gib-yardimci-sunucu/dosya-guvenligi')
  const pdf = Buffer.from('%PDF-1.7\nbelge\n%%EOF')
  const sha256 = createHash('sha256').update(pdf).digest('hex')
  assert.equal(await faturaDosyasiniDogrula(pdf, { ad: 'fatura.pdf', boyut: pdf.length, sha256 }), true)
  await assert.rejects(() => faturaDosyasiniDogrula(Buffer.from('<html>Giris</html>'), { ad: 'fatura.pdf' }), /geçersiz/)
  await assert.rejects(() => faturaDosyasiniDogrula(pdf, { ad: 'fatura.pdf', boyut: pdf.length + 1 }), /boyutu/)
  await assert.rejects(() => faturaDosyasiniDogrula(pdf, { ad: 'fatura.pdf', sha256: '0'.repeat(64) }), /bütünlüğü/)
  assert.equal(await faturaDosyasiniDogrula(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0]), { ad: 'utts.xlsx' }), true)
  assert.equal(await faturaDosyasiniDogrula(Buffer.from('<?xml version="1.0"?><Invoice/>'), { ad: 'fatura.xml' }), true)

  const klasor = fs.mkdtempSync(path.join(os.tmpdir(), 'mubis-dosya-guvenligi-'))
  try {
    const kaynak = path.join(klasor, 'kaynak.pdf')
    const hedef = path.join(klasor, 'arsiv', 'fatura.pdf')
    fs.writeFileSync(kaynak, pdf)
    assert.equal(arsiveGuvenliKopyala(kaynak, hedef).zatenVar, false)
    assert.equal(arsiveGuvenliKopyala(kaynak, hedef).zatenVar, true)
    assert.deepEqual(fs.readFileSync(hedef), pdf)
    fs.writeFileSync(kaynak, '%PDF-1.7\nfarkli\n%%EOF')
    assert.throws(() => arsiveGuvenliKopyala(kaynak, hedef), /içerik/)
    assert.deepEqual(fs.readFileSync(hedef), pdf)
    assert.equal(fs.readdirSync(path.dirname(hedef)).filter(ad => ad.endsWith('.tmp')).length, 0)

    let deneme = 0
    const sunucu = http.createServer((req, res) => {
      deneme++
      if (req.url.includes('bozuk.pdf')) {
        res.writeHead(200)
        res.end('<html>Giris sayfasi</html>')
      } else if (deneme === 1) {
        res.writeHead(503)
        res.end()
      } else {
        res.writeHead(200, { 'Content-Length': pdf.length })
        res.end(pdf)
      }
    })
    await new Promise(resolve => sunucu.listen(0, '127.0.0.1', resolve))
    try {
      const adres = `http://127.0.0.1:${sunucu.address().port}/fatura.pdf`
      const indirilen = await indirVeDogrula(adres, { boyut: pdf.length })
      assert.deepEqual(indirilen, pdf)
      assert.equal(deneme, 2)

      const kaynakKod = fs.readFileSync('src/utils/gibOdemeHelper.js', 'utf8')
      const kod = kaynakKod.slice(kaynakKod.indexOf('async function belgeGetirVeDogrula'), kaynakKod.indexOf('function sunucuZorunluBasliklar')).replace('export async function gibDosyaGetir', 'async function gibDosyaGetir')
      const baglam = {
        yardimciFetch: fetch,
        sunucuProxyTaban: () => `http://127.0.0.1:${sunucu.address().port}`,
        sunucuZorunluBasliklar: () => ({}),
        yardimciBasliklar: () => ({}),
        faturaDosyasiniDogrula,
        AbortSignal, Blob, TextDecoder, setTimeout, encodeURIComponent
      }
      const { gibDosyaGetir } = vm.runInNewContext(kod + '\n({ gibDosyaGetir })', baglam)
      deneme = 0
      const aktarilan = await gibDosyaGetir('fatura.pdf', 'sunucu', { boyut: pdf.length, sha256 })
      assert.deepEqual(Buffer.from(await aktarilan.arrayBuffer()), pdf)
      assert.equal(deneme, 2)
      await assert.rejects(() => gibDosyaGetir('bozuk.pdf', 'sunucu'), /geçersiz/)
    } finally {
      await new Promise(resolve => sunucu.close(resolve))
    }
  } finally {
    fs.rmSync(klasor, { recursive: true, force: true })
  }
  console.log('Fatura içerik, SHA-256, yeniden deneme ve güvenli arşiv kopyalama testleri başarılı.')
}
main().catch(e => { console.error(e); process.exit(1) })
