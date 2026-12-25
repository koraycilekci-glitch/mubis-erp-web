const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

async function main() {
  const source = fs.readFileSync('src/pages/ClientDetail.jsx', 'utf8').replace(/\r\n/g, '\n')
  const start = source.indexOf("  const handleDVSLogin = async (portalType = 'dvs') => {")
  const end = source.indexOf('\n  }', start) + 4
  assert.ok(start >= 0 && end > start)
  const handler = source.slice(start, end).replace('const handleDVSLogin', 'globalThis.handleDVSLogin')
  const calls = []
  const context = vm.createContext({
    client: { id: 42, dvsUsername: 'user', dvsPassword: 'password' },
    proxyReady: true,
    navigate: url => calls.push(['navigate', url]),
    proxyLogin: async (...args) => calls.push(['proxyLogin', ...args]),
    navigator: { clipboard: { writeText: value => calls.push(['clipboard', value]) } },
    window: { open: (...args) => calls.push(['open', ...args]) },
    alert: message => calls.push(['alert', message]),
    encodeURIComponent
  })
  vm.runInContext(handler, context)
  await context.handleDVSLogin('dvs-etebligat')
  assert.deepEqual(calls, [['navigate', '/admin/etebligatlar?musteri=42']])
  calls.length = 0
  context.proxyReady = false
  await context.handleDVSLogin('dvs-etebligat')
  assert.deepEqual(calls, [['navigate', '/admin/etebligatlar?musteri=42']])
  calls.length = 0
  context.proxyReady = true
  await context.handleDVSLogin('dvs')
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'proxyLogin')
  assert.equal(calls[0][1], 'dvs')
  console.log('PASS: e-Tebligat müşteri kartı VPS merkezine yönlendirilir; diğer DVS girişi korunur')
}

main().catch(error => { console.error(error); process.exitCode = 1 })
