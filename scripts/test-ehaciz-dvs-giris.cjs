const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const puppeteer = require('puppeteer-core')
const { ehacizOzelTarayiciAc } = require('../gib-yardimci-sunucu/ehaciz-ozel-tarayici')
const { ehacizDvsGirisYap } = require('../gib-yardimci-sunucu/ehaciz-dvs-giris')
const { ehacizGibSurucuOlustur } = require('../gib-yardimci-sunucu/ehaciz-gib-surucu')

const chromium = [
  path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  process.env.CHROME_PATH
].filter(Boolean).find(aday => fs.existsSync(aday))

const form = extra => `<!doctype html><html><body><form id="loginForm"><input type="text" id="userid" name="userid"><input type="password" id="sifre" name="sifre">${extra}<button type="submit">Giriş Yap</button></form><script>document.querySelector('form').addEventListener('submit', e => { e.preventDefault(); if (document.querySelector('#userid').value === 'ornek' && document.querySelector('#sifre').value === 'deneme') { history.pushState({}, '', '/portal/ana'); document.body.textContent = 'Giriş sonrası test ekranı' } });</script></body></html>`

;(async () => {
  const ortak = { launch: async () => ({}), executablePath: process.execPath, kullanici: 'ornek', parola: 'deneme' }
  assert.throws(() => ehacizGibSurucuOlustur({ ...ortak, detayOku: async () => ({}) }), /adaptörleri hazır değil/)
  assert.throws(() => ehacizGibSurucuOlustur({ ...ortak, kimlikOku: async () => ({}) }), /adaptörleri hazır değil/)
  assert.ok(ehacizGibSurucuOlustur({ ...ortak, kimlikOku: async () => ({}), detayOku: async () => ({}) }))
  if (!chromium) throw new Error('Yerel Chromium test tarayıcısı bulunamadı')
  const oturum = await ehacizOzelTarayiciAc({ launch: opts => puppeteer.launch(opts), executablePath: chromium })
  try {
    const browser = oturum.browser
    const context = await (browser.createBrowserContext || browser.createIncognitoBrowserContext).call(browser)
    const page = await context.newPage()
    await page.setRequestInterception(true)
    let html = form('')
    page.on('request', request => request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: html }))
    const orijinalBekle = page.waitForFunction.bind(page)
    page.waitForFunction = (fn, opts, ...args) => orijinalBekle(fn, { ...opts, timeout: 1000 }, ...args)
    await page.goto('https://dijital.gib.gov.tr/portal/login')
    await ehacizDvsGirisYap({ page, kullanici: 'ornek', parola: 'deneme' })
    assert.equal(await page.evaluate(() => location.pathname), '/portal/ana')
    html = form('<input name="dk" type="text">')
    await page.goto('https://dijital.gib.gov.tr/portal/login')
    await assert.rejects(ehacizDvsGirisYap({ page, kullanici: 'ornek', parola: 'deneme' }), /doğrulanamadı/)
    assert.equal(await page.$eval('#userid', element => element.value), '')
    html = form('').replace('<form id="loginForm">', '<form id="loginForm" action="https://ornek.invalid/collect">')
    await page.goto('https://dijital.gib.gov.tr/portal/login')
    await assert.rejects(ehacizDvsGirisYap({ page, kullanici: 'ornek', parola: 'deneme' }), /doğrulanamadı/)
    assert.equal(await page.$eval('#userid', element => element.value), '')
    html = form('')
    await page.goto('https://ornek.invalid/portal/login')
    await assert.rejects(ehacizDvsGirisYap({ page, kullanici: 'ornek', parola: 'deneme' }), /doğrulanamadı/)
    assert.equal(await page.$eval('#userid', element => element.value), '')
    await context.close()
  } finally { await oturum.kapat() }
  console.log('e-Haciz DVS giriş formu ve güvenli başarısızlık testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
