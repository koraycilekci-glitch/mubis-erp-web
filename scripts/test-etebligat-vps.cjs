const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

function extract(source, name) {
  const start = source.indexOf(`export async function ${name}(`)
  const end = source.indexOf('\n}', start) + 2
  assert.ok(start >= 0 && end > start, name)
  return source.slice(start, end).replace('export ', '')
}

async function main() {
  const helper = fs.readFileSync('src/utils/gibOdemeHelper.js', 'utf8').replace(/\r\n/g, '\n')
  const service = fs.readFileSync('src/services/etebligatService.js', 'utf8').replace(/\r\n/g, '\n')
  const page = fs.readFileSync('src/pages/Tebligatlar.jsx', 'utf8')
  const urls = []
  const context = vm.createContext({
    AbortSignal, Set, String, Number, Date, Promise,
    sunucuProxyTaban: () => '/api/yardimci',
    YARDIMCI_BASE: () => 'http://127.0.0.1:8765',
    sunucuZorunluBasliklar: () => ({}),
    yardimciFetch: async url => {
      urls.push(url)
      return { ok: true, blob: async () => 'pdf', json: async () => ({ ok: true, dosyalar: [] }) }
    }
  })
  vm.runInContext([extract(helper, 'sunucuDosyaGetir'), extract(helper, 'sunucuDosyalariListele')].join('\n'), context)
  await context.sunucuDosyaGetir('test belge.pdf')
  await context.sunucuDosyalariListele()
  assert.deepEqual(urls, ['/api/yardimci/dosya?ad=test%20belge.pdf', '/api/yardimci/dosyalar?sunucu=0'])

  const jobs = []
  const filters = []
  const query = {
    select() { return this }, eq(...args) { filters.push(['eq', ...args]); return this },
    not(...args) { filters.push(['not', ...args]); return this },
    neq(...args) { filters.push(['neq', ...args]); return Promise.resolve({ data: [] }) }
  }
  Object.assign(context, {
    supabase: { from: () => query },
    musteriGirisBilgileriGetir: async () => ({ dvs_username: 'test', dvs_password: 'test' }),
    edevletKimlikGetir: async () => ({ tc: 'test', edevletPass: 'test' }),
    sunucuDosyalariListele: async () => [],
    yardimciIsSunucu: async (...args) => { jobs.push(args); return { ok: false, reason: 'offline' } }
  })
  vm.runInContext(['etebligatlariSorgula', 'etebligatBelgesiAl', 'sgkEtebligatlariSorgula'].map(name => extract(service, name)).join('\n'), context)
  await context.etebligatlariSorgula({ id: 1 })
  await context.etebligatBelgesiAl({ id: 1 }, { belge_no: '123' })
  await context.sgkEtebligatlariSorgula({ id: 1 })
  assert.deepEqual(jobs.map(job => job[0]), ['vergi-etebligat-sorgula', 'vergi-etebligat-belge-indir', 'etebligat-indir'])
  for (const job of jobs) assert.equal(job[4].yerelYedek, false)
  assert.ok(filters.some(filter => filter[0] === 'not' && filter[1] === 'file_url'))
  assert.ok(filters.some(filter => filter[0] === 'neq' && filter[1] === 'file_url'))
  assert.match(page, /sunucuYardimciDurumu\(\)\.then\(setDurum\)/)
  assert.match(page, /const yardimciTamam = durum === 'ok'/)
  assert.doesNotMatch(page, /yerelDurum|gibYardimciDurumu/)
  console.log('PASS: e-Tebligat VPS-only routing, status, file access and registered-document filtering')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
