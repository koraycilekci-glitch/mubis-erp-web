const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const path = require('node:path')

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'services', 'notificationService.js'), 'utf8')
  .replace("import { supabase } from '../lib/supabase'", '')
  .replace(/export /g, '')

function hizmet(yanitlar) {
  const sorgular = []
  const supabase = {
    from(table) {
      const query = { table, filters: [], update: null }
      sorgular.push(query)
      return {
        update(value) { query.update = value; return this },
        select(value, options) { query.select = value; query.options = options; return this },
        eq(name, value) { query.filters.push([name, value]); return this },
        then(resolve) { return Promise.resolve(yanitlar.shift() || { error: null, count: 0 }).then(resolve) }
      }
    }
  }
  const context = { supabase, module: { exports: {} }, console }
  vm.runInNewContext(source + '\nmodule.exports = { markAllClientNotificationsRead, markAllNotificationsRead, getUnreadClientNotificationCount }', context)
  return { api: context.module.exports, sorgular }
}

async function main() {
  for (const fallback of [false, true]) {
    const yanitlar = fallback ? [{ error: new Error('eski şema') }, { error: null }] : [{ error: null }]
    const musteri = hizmet([...yanitlar])
    await musteri.api.markAllClientNotificationsRead(12)
    assert.equal(musteri.sorgular.length, fallback ? 2 : 1)
    for (const query of musteri.sorgular) {
      assert(query.filters.some(([key, value]) => key === 'audience' && value === 'client'))
      assert(query.filters.some(([key, value]) => key === 'client_id' && value === 12))
    }
    const admin = hizmet([...yanitlar])
    await admin.api.markAllNotificationsRead()
    assert.equal(admin.sorgular.length, fallback ? 2 : 1)
    for (const query of admin.sorgular) assert(query.filters.some(([key, value]) => key === 'audience' && value === 'admin'))
  }
  const sayac = hizmet([{ error: null, count: 3 }])
  assert.equal(await sayac.api.getUnreadClientNotificationCount(12), 3)
  assert(sayac.sorgular[0].filters.some(([key, value]) => key === 'audience' && value === 'client'))
  console.log('Bildirim okundu işlemleri ve müşteri sayacı hedef kitle testleri geçti')
}

main().catch(error => { console.error(error); process.exitCode = 1 })
