'use strict'

const assert = require('node:assert/strict')
const puppeteer = require('puppeteer-core')
const { ehacizOzelTarayiciAc } = require('../gib-yardimci-sunucu/ehaciz-ozel-tarayici')
const { ehacizDvsManuelGirisYap } = require('../gib-yardimci-sunucu/ehaciz-dvs-manuel-giris')
const { ehacizDogrulamaKanaliOlustur } = require('../gib-yardimci-sunucu/ehaciz-dogrulama-kanali')

const chromium = process.env.CHROME_PATH
if (!chromium) throw new Error('CHROME_PATH gerekli')
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
const html = `<!doctype html><html><body><form id="loginForm"><input type="text" id="userid" name="userid"><input type="password" id="sifre" name="sifre"><img alt="captchaImg" width="120" height="40" src="data:image/png;base64,${png}"><input type="text" id="dk" name="dk"><button type="submit">Giriş Yap</button></form><script>document.querySelector('form').addEventListener('submit', event => { event.preventDefault(); if (document.querySelector('#userid').value === 'ornek' && document.querySelector('#sifre').value === 'deneme' && document.querySelector('#dk').value === 'a1b2') { history.pushState({}, '', '/portal/ana'); document.body.textContent = 'Test ekranı' } });</script></body></html>`

;(async () => {
  const oturum = await ehacizOzelTarayiciAc({ launch: opts => puppeteer.launch(opts), executablePath: chromium })
  try {
    const browser = oturum.browser
    const context = await (browser.createBrowserContext || browser.createIncognitoBrowserContext).call(browser)
    const page = await context.newPage()
    let sayfa = html
    await page.setRequestInterception(true)
    page.on('request', request => request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: sayfa }))
    const orijinalBekle = page.waitForFunction.bind(page)
    page.waitForFunction = (fn, opts, ...args) => orijinalBekle(fn, { ...opts, timeout: Math.min(opts.timeout, 1500) }, ...args)
    const ac = async (kaynak = html, url = 'https://dijital.gib.gov.tr/portal/login') => { sayfa = kaynak; await page.goto(url) }
    const giris = dogrulamaIste => ehacizDvsManuelGirisYap({ page, kullanici: 'ornek', parola: 'deneme', dogrulamaIste, timeoutMs: 1000 })
    await ac()
    let verilenGorsel
    await giris(async ({ gorsel, signal }) => {
      assert.equal(signal.aborted, false)
      assert.equal(Buffer.isBuffer(gorsel), true)
      assert.deepEqual([...gorsel.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
      verilenGorsel = gorsel
      return 'a1b2'
    })
    assert.equal(await page.evaluate(() => location.pathname), '/portal/ana')
    assert.equal(verilenGorsel.every(byte => byte === 0), true)
    await ac()
    const userId = '00000000-0000-4000-8000-000000000001'
    const kanal = ehacizDogrulamaKanaliOlustur({ yetkiDogrula: async kimlik => kimlik.userId === userId && kimlik.clientId === 1, timeoutMs: 5000 })
    const is = await kanal.olustur({ userId, clientId: 1 })
    await giris(async ({ gorsel, signal }) => {
      const bekleyen = is.iste({ gorsel, signal })
      const sonuc = await kanal.gorselAl({ isId: is.isId, userId })
      assert.deepEqual([...sonuc.gorsel.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
      sonuc.gorsel.fill(0)
      await kanal.yanitla({ isId: is.isId, userId, kod: 'a1b2' })
      return bekleyen
    })
    assert.equal(await page.evaluate(() => location.pathname), '/portal/ana')
    await assert.rejects(kanal.gorselAl({ isId: is.isId, userId }), /yetkiniz yok/)
    await ac()
    await assert.rejects(giris(async () => 'hatalı kod'), /tamamlanamadı/)
    assert.equal(await page.$eval('#userid', element => element.value), '')
    await ac()
    await assert.rejects(giris(async () => { await page.$eval('img[alt="captchaImg"]', element => { element.src = 'data:image/png;base64,AA==' }); return 'a1b2' }), /tamamlanamadı/)
    assert.equal(await page.$eval('#userid', element => element.value), '')
    await ac()
    await assert.rejects(giris(async () => { await page.$eval('#loginForm', element => { element.action = 'https://ornek.invalid/' }); return 'a1b2' }), /tamamlanamadı/)
    assert.equal(await page.$eval('#userid', element => element.value), '')
    await ac(html.replace('<input type="text" id="userid" name="userid">', '<input type="text" id="userid" name="userid" oninput="this.form.action=\'https://ornek.invalid/\'">'))
    await assert.rejects(giris(async () => 'a1b2'), /tamamlanamadı/)
    assert.equal(await page.evaluate(() => location.pathname), '/portal/login')
    await ac()
    let iptalEdildi = false
    await assert.rejects(giris(({ signal }) => new Promise(resolve => { signal.addEventListener('abort', () => { iptalEdildi = true; resolve('a1b2') }, { once: true }) })), /tamamlanamadı/)
    assert.equal(iptalEdildi, true)
    assert.equal(await page.$eval('#userid', element => element.value), '')
    await ac()
    const controller = new AbortController()
    controller.abort()
    let cagrildi = false
    await assert.rejects(ehacizDvsManuelGirisYap({ page, kullanici: 'ornek', parola: 'deneme', signal: controller.signal, dogrulamaIste: async () => { cagrildi = true; return 'a1b2' }, timeoutMs: 1000 }), /tamamlanamadı/)
    assert.equal(cagrildi, false)
    await ac(html, 'https://ornek.invalid/portal/login')
    await assert.rejects(giris(async () => { throw new Error('çağrılmamalı') }), /tamamlanamadı/)
    assert.equal(await page.$eval('#userid', element => element.value), '')
    await context.close()
  } finally { await oturum.kapat() }
  console.log('Manuel GİB doğrulama giriş ve güvenlik testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
