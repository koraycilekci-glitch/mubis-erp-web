const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const puppeteer = require('puppeteer-core')
const { ehacizOzelTarayiciAc } = require('../gib-yardimci-sunucu/ehaciz-ozel-tarayici')
const { ehacizTurAc, ehacizListeOku } = require('../gib-yardimci-sunucu/ehaciz-gib-menu')
const { hacizListesiniCoz } = require('../gib-yardimci-sunucu/ehaciz-liste')

const chromium = [path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'), process.env.CHROME_PATH].filter(Boolean).find(aday => fs.existsSync(aday))
const html = `<!doctype html><html><body><div>Mükellef İşlemleri</div><button onclick="document.querySelector('#menu').hidden=false">E-Haciz Bildirileri Sorgulama</button><div id="menu" hidden><button onclick="document.querySelector('#liste').hidden=false">Banka Hesaplarına Uygulanan Elektronik Hacizler</button></div><div id="liste" hidden><h1>BANKA HESAPLARINA UYGULANAN ELEKTRONİK HACİZLER</h1><table><thead><tr><th>VERGİ DAİRESİ ADI</th><th>HACİZ BİLDİRİSİ NO</th><th>HACİZ BİLDİRİSİ TUTARI (TL)</th><th>HACİZ DURUMU</th><th>DETAY</th></tr></thead><tbody><tr><td>Örnek Daire</td><td>BİLDİRİ-1</td><td>100,00</td><td>HACİZ TATBİK EDİLMİŞTİR</td><td><a href="#">DETAY</a></td></tr></tbody><tfoot><tr><td colspan="5">Toplam 1 kayıt</td></tr></tfoot></table></div></body></html>`

;(async () => {
  if (!chromium) throw new Error('Yerel Chromium test tarayıcısı bulunamadı')
  const oturum = await ehacizOzelTarayiciAc({ launch: opts => puppeteer.launch(opts), executablePath: chromium })
  try {
    const browser = oturum.browser
    const context = await (browser.createBrowserContext || browser.createIncognitoBrowserContext).call(browser)
    const page = await context.newPage()
    await page.setRequestInterception(true)
    page.on('request', request => request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: html }))
    await page.goto('https://intvrg.gib.gov.tr/intvrg_side/main.jsp')
    await ehacizTurAc({ sayfa: page, tur: 'banka', bekle: async () => {} })
    const gorunum = await ehacizListeOku({ sayfa: page, tur: 'banka', bekle: async () => {} })
    const sonuc = hacizListesiniCoz('banka', gorunum)
    assert.equal(sonuc.toplam, 1)
    assert.equal(sonuc.kayitlar[0].bildiriNo, 'BİLDİRİ-1')
    await page.$eval('tfoot td', element => { element.innerText = 'Toplam 2 kayıt' })
    const eksik = await ehacizListeOku({ sayfa: page, tur: 'banka', bekle: async () => {} })
    assert.throws(() => hacizListesiniCoz('banka', eksik), /tamamı doğrulanamadı/)
    await page.$eval('tfoot td', element => { element.innerText = 'Toplam 0 kayıt' })
    await page.$eval('tbody', element => { element.innerHTML = '' })
    const bos = await ehacizListeOku({ sayfa: page, tur: 'banka', bekle: async () => {} })
    assert.throws(() => hacizListesiniCoz('banka', bos), /Boş haciz sonucu doğrulanamadı/)
    await page.goto('https://ornek.invalid/intvrg_side/main.jsp')
    await assert.rejects(ehacizTurAc({ sayfa: page, tur: 'banka', bekle: async () => {} }), /doğrulanamadı/)
    await context.close()
  } finally { await oturum.kapat() }
  console.log('e-Haciz menü ve liste güvenlik testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
