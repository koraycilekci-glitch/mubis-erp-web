const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { webcrypto } = require('node:crypto')

const rows = {
  profiles: [{ id: 'admin-1', role: 'admin', office_id: 1 }, { id: 'admin-2', role: 'admin', office_id: 2 }, { id: 'customer', role: 'client', office_id: 1 }],
  clients: [{ id: 10, office_id: 1, name: 'Client A', dvs_username: 'example-user-a', dvs_password: 'example-pass-a' }, { id: 20, office_id: 2, name: 'Client B', dvs_username: 'example-user-b', dvs_password: 'example-pass-b' }],
  etebligat_cron: [{ id: 1, client_id: 10, aktif: true }, { id: 2, client_id: 20, aktif: true }]
}
class Query {
  constructor(table) { this.table = table; this.filters = []; this.operation = 'select'; this.columns = '*' }
  select(columns = '*') { this.columns = columns; return this }
  eq(column, value) { this.filters.push(row => String(row[column]) === String(value)); return this }
  in(column, values) { this.filters.push(row => values.map(String).includes(String(row[column]))); return this }
  order() { return this }
  range(start, end) { this.start = start; this.end = end; return this }
  insert(data) { this.operation = 'insert'; this.data = data; return this }
  delete() { this.operation = 'delete'; return this }
  update(data) { this.operation = 'update'; this.data = data; return this }
  execute() {
    let matching = rows[this.table].filter(row => this.filters.every(filter => filter(row)))
    if (this.operation === 'insert') {
      matching = this.data.map((row, index) => ({ ...row, id: 100 + index }))
      rows[this.table].push(...matching)
    }
    if (this.operation === 'delete') rows[this.table] = rows[this.table].filter(row => !matching.includes(row))
    if (this.operation === 'update') matching.forEach(row => Object.assign(row, this.data))
    if (this.start !== undefined) matching = matching.slice(this.start, this.end + 1)
    if (this.columns !== '*') {
      const fields = this.columns.split(',').map(field => field.trim())
      matching = matching.map(row => Object.fromEntries(fields.map(field => [field, row[field]])))
    }
    return { data: matching, error: null }
  }
  maybeSingle() { const result = this.execute(); return Promise.resolve({ ...result, data: result.data[0] || null }) }
  then(resolve, reject) { return Promise.resolve(this.execute()).then(resolve, reject) }
}
const supabase = {
  auth: { getUser: async token => ({ data: { user: rows.profiles.some(profile => profile.id === token) ? { id: token } : null }, error: null }) },
  from: table => new Query(table)
}
const source = fs.readFileSync('functions/api/etebligat-cron.js', 'utf8').replace(/^import .*\n/, '').replace('export async function onRequest', 'async function onRequest')
const context = vm.createContext({
  crypto: webcrypto, TextEncoder, Uint8Array, URL, Response, Date, Number, String, Set, Map, Array, Promise, JSON,
  supabaseAdmin: () => supabase,
  normalizePhone: value => value,
  json: (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
})
vm.runInContext(source, context)
const secret = 'x'.repeat(40)
const env = { ETEBLIGAT_CRON_ENABLED: 'true', ETEBLIGAT_CRON_KEY: secret, YARDIMCI_OFFICE_ID: '1' }
async function request(path, { method = 'GET', token, key, body, config = env } = {}) {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (key) headers['x-etebligat-cron-key'] = key
  if (body) headers['content-type'] = 'application/json'
  const response = await context.onRequest({ env: config, request: new Request(`https://example.test/api/etebligat-cron${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) }) })
  assert.equal(response.headers.get('cache-control'), 'no-store')
  return { status: response.status, body: await response.json() }
}
;(async () => {
  assert.equal((await request('?sunucu=1', { config: {} })).status, 503)
  assert.equal((await request('?sunucu=1')).status, 401)
  assert.equal((await request('?sunucu=1', { key: 'wrong' })).status, 401)
  assert.equal((await request('?sunucu=1', { key: secret, config: { ...env, ETEBLIGAT_CRON_KEY: 'short' } })).status, 401)
  assert.equal((await request('?ui=1&sunucu=1', { token: 'admin-1' })).status, 405)
  assert.equal((await request('?ui=1')).status, 401)
  assert.equal((await request('?ui=1', { token: 'customer' })).status, 403)
  assert.equal((await request('?ui=1', { token: 'admin-2' })).status, 403)
  const ui = await request('?ui=1', { token: 'admin-1' })
  assert.equal(ui.status, 200)
  assert.equal(ui.body.planlar.length, 1)
  assert.equal(ui.body.planlar[0].client_id, 10)
  assert.equal(JSON.stringify(ui.body).includes('example-pass-a'), false)
  const server = await request('?sunucu=1', { key: secret })
  assert.equal(server.status, 200)
  assert.equal(server.body.planlar.length, 1)
  assert.equal(server.body.planlar[0].dvs_password, 'example-pass-a')
  assert.equal(JSON.stringify(server.body).includes('example-pass-b'), false)
  assert.equal((await request('', { method: 'POST', token: 'admin-1', body: { client_ids: [10, 20], gunler: [1], saat: '09:00' } })).status, 403)
  assert.equal((await request('', { method: 'PATCH', key: secret, body: { id: 2 } })).status, 404)
  rows.etebligat_cron[0].tekrar = false
  const failed = await request('', { method: 'PATCH', key: secret, body: { id: 1, hata: 'test failure', tebligatlar: [] } })
  assert.equal(failed.body.ok, false)
  assert.equal(rows.etebligat_cron[0].aktif, true)
  const success = await request('', { method: 'PATCH', key: secret, body: { id: 1, tebligatlar: [] } })
  assert.equal(success.body.ok, true)
  assert.equal(rows.etebligat_cron[0].aktif, false)
  assert.equal((await request('?ids=', { method: 'DELETE', token: 'admin-1' })).status, 400)
  assert.equal((await request('?ids=1,', { method: 'DELETE', token: 'admin-1' })).status, 400)
  assert.equal(rows.etebligat_cron.length, 2)
  const deleted = await request('', { method: 'DELETE', token: 'admin-1' })
  assert.equal(deleted.body.silinen, 1)
  assert.deepEqual(rows.etebligat_cron.map(row => row.id), [2])
  console.log('e-Tebligat cron kimlik ve ofis sınırı testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
