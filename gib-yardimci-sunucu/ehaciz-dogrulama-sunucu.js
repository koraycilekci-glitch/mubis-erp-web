'use strict'

const http = require('node:http')
const { Readable } = require('node:stream')

function ehacizDogrulamaSunucusuOlustur({ api }) {
  if (!api || typeof api.istek !== 'function') throw new Error('Doğrulama servisi hazır değil.')
  const server = http.createServer(async (istek, yanit) => {
    const basliklar = { 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff', 'content-type': 'application/json; charset=utf-8' }
    const hata = status => {
      if (yanit.destroyed || yanit.writableEnded) return
      yanit.writeHead(status, basliklar)
      yanit.end(JSON.stringify({ error: 'Doğrulama tamamlanamadı.' }))
    }
    if (istek.method !== 'POST' || istek.url !== '/dogrulama') { hata(404); return }
    if (istek.headers['content-length'] && (!/^\d+$/.test(istek.headers['content-length']) || Number(istek.headers['content-length']) > 1024)) { hata(413); return }
    const controller = new AbortController()
    istek.on('aborted', () => controller.abort())
    yanit.on('close', () => { if (!yanit.writableEnded) controller.abort() })
    try {
      const request = new Request('http://127.0.0.1/dogrulama', {
        method: 'POST', headers: { authorization: istek.headers.authorization || '' },
        body: Readable.toWeb(istek), duplex: 'half', signal: controller.signal
      })
      const response = await api.istek(request)
      if (controller.signal.aborted) return
      const aktarilan = {}
      for (const ad of ['content-type', 'cache-control', 'x-content-type-options', 'referrer-policy', 'content-security-policy', 'x-dogrulama-son-tarih']) {
        const deger = response.headers.get(ad)
        if (deger) aktarilan[ad] = deger
      }
      if (response.status === 204) { yanit.writeHead(204, aktarilan); yanit.end(); return }
      const govde = Buffer.from(await response.arrayBuffer())
      if (govde.length > 300000) { hata(503); return }
      yanit.writeHead(response.status, aktarilan)
      yanit.end(govde)
    } catch { hata(503) }
  })
  server.requestTimeout = 15000
  server.headersTimeout = 10000
  server.keepAliveTimeout = 1000
  server.maxHeadersCount = 32
  return {
    dinle(port) {
      if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Geçersiz servis portu.')
      return new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, '127.0.0.1', () => {
          server.removeListener('error', reject)
          resolve(server.address().port)
        })
      })
    },
    kapat() {
      return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    }
  }
}

module.exports = { ehacizDogrulamaSunucusuOlustur }
