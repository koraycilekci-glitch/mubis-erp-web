import assert from 'node:assert/strict'
import { onRequestPost, onRequestPatch } from '../functions/api/etebligat-gonder.js'

for (const [method, handler] of [['POST', onRequestPost], ['PATCH', onRequestPatch]]) {
  for (const [env, header] of [[{}, ''], [{ MUBIS_SUNUCU_ANAHTARI: 'test-only' }, ''], [{ MUBIS_SUNUCU_ANAHTARI: 'test-only' }, 'wrong']]) {
    const request = new Request('https://example.test/api/etebligat-gonder', { method, headers: { 'x-mubis-key': header } })
    const response = await handler({ request, env })
    assert.equal(response.status, 401)
    assert.equal(response.headers.get('cache-control'), 'no-store')
  }
  const request = new Request('https://example.test/api/etebligat-gonder', { method, headers: { 'x-mubis-key': 'test-only' } })
  assert.equal((await handler({ request, env: { MUBIS_SUNUCU_ANAHTARI: 'test-only' } })).status, 500)
}
console.log('e-Tebligat gönderim yetkisi doğrulandı')
