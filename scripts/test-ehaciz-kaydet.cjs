const assert = require('node:assert/strict')
const { ehacizSonucunuKaydet } = require('../gib-yardimci-sunucu/ehaciz-kaydet')

const bos = { tur: 'banka', dogrulandi: true, kimlikDogrulandi: true, toplam: 0, kayitlar: [], bosDogrulandi: true }

;(async () => {
  const cagrilar = []
  const supabase = { rpc: async (ad, parametreler) => { cagrilar.push({ ad, parametreler }); return { data: { toplam: 0, yeni_aktif: 0 }, error: null } } }
  const argumanlar = { supabase, clientId: 1, tur: 'banka', sorguBaslangici: new Date(Date.now() - 1000).toISOString(), sonuc: bos }
  assert.deepEqual(await ehacizSonucunuKaydet(argumanlar), { toplam: 0, yeniAktif: 0 })
  assert.equal(cagrilar[0].ad, 'ehaciz_sonucunu_kaydet')
  assert.equal(cagrilar[0].parametreler.p_client_id, 1)
  assert.deepEqual(cagrilar[0].parametreler.p_sonuc, { tur: 'banka', toplam: 0, kayitlar: [], bosDogrulandi: true })
  await assert.rejects(ehacizSonucunuKaydet({ ...argumanlar, sonuc: { ...bos, bosDogrulandi: false } }), /Boş haciz/)
  await assert.rejects(ehacizSonucunuKaydet({ ...argumanlar, sonuc: { ...bos, kimlikDogrulandi: false } }), /kimliği/)
  await assert.rejects(ehacizSonucunuKaydet({ ...argumanlar, tur: 'arac' }), /doğrulanamadı/)
  await assert.rejects(ehacizSonucunuKaydet({ ...argumanlar, clientId: 0 }), /kayıt bilgileri/)
  await assert.rejects(ehacizSonucunuKaydet({ ...argumanlar, sorguBaslangici: new Date(Date.now() + 100000) }), /kayıt bilgileri/)
  assert.equal(cagrilar.length, 1)
  await assert.rejects(ehacizSonucunuKaydet({ ...argumanlar, supabase: { rpc: async () => { throw new Error('gizli veri') } } }), error => /kaydedilemedi/.test(error.message) && !/gizli veri/.test(error.message))
  await assert.rejects(ehacizSonucunuKaydet({ ...argumanlar, supabase: { rpc: async () => ({ data: { toplam: 1, yeni_aktif: 0 } }) } }), /doğrulanamadı/)
  console.log('e-Haciz güvenli kayıt adaptörü testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
