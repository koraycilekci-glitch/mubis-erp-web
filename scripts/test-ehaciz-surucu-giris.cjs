const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const puppeteer = require('puppeteer-core')
const { ehacizGibSurucuOlustur } = require('../gib-yardimci-sunucu/ehaciz-gib-surucu')

const chromium = [
  path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
  path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  process.env.CHROME_PATH
].filter(Boolean).find(aday => fs.existsSync(aday))

const html = `<!doctype html><html><body><form id="loginForm"><input type="text" id="userid" name="userid"><input type="password" id="sifre" name="sifre"><button type="submit">Giriş Yap</button></form><script>document.querySelector('form').addEventListener('submit', event => { event.preventDefault(); if (document.querySelector('#userid').value === 'ornek' && document.querySelector('#sifre').value === 'deneme') { history.pushState({}, '', '/portal/ana'); document.body.textContent = 'Giriş sonrası test ekranı' } });</script></body></html>`

;(async () => {
  if (!chromium) throw new Error('Yerel Chromium test tarayıcısı bulunamadı')
  let sayfa
  const surucu = ehacizGibSurucuOlustur({
    executablePath: chromium,
    kullanici: 'ornek',
    parola: 'deneme',
    kimlikOku: async () => '',
    detayOku: async () => ({}),
    launch: async options => {
      const browser = await puppeteer.launch(options)
      const createContext = (browser.createBrowserContext || browser.createIncognitoBrowserContext).bind(browser)
      browser.createBrowserContext = async () => {
        const context = await createContext()
        const newPage = context.newPage.bind(context)
        context.newPage = async () => {
          sayfa = await newPage()
          await sayfa.setRequestInterception(true)
          sayfa.on('request', request => request.respond({ status: 200, contentType: 'text/html; charset=utf-8', body: html }))
          return sayfa
        }
        return context
      }
      return browser
    }
  })
  try {
    await surucu.baslat()
    assert.equal(await sayfa.evaluate(() => location.pathname), '/portal/ana')
  } finally {
    await surucu.kapat()
  }
  console.log('e-Haciz sürücüsü ve DVS giriş entegrasyonu testi geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
