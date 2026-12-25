'use strict'

const assert = require('node:assert/strict')
const { ehacizKilitliIslet } = require('../gib-yardimci-sunucu/ehaciz-kilitli-islet')
const { ehacizDvsGirisYap, DvsDogrulamaGerekliHatasi } = require('../gib-yardimci-sunucu/ehaciz-dvs-giris')

function servis(kapanisHatasi = false, baskaHata = false) {
  const cagrilar = []
  const page = {
    async waitForFunction() { throw new Error('gizli teknik hata') },
    async evaluate(fonksiyon) {
      if (baskaHata) return false
      const vm = require('node:vm')
      return vm.runInNewContext(`(${fonksiyon.toString()})()`, {
        location: { origin: 'https://dijital.gib.gov.tr', pathname: '/portal/login' },
        document: { querySelector: () => ({ disabled: false, readOnly: false, getClientRects: () => [1] }) },
        getComputedStyle: () => ({ visibility: 'visible' })
      })
    }
  }
  const surucu = {
    baslat: async () => ehacizDvsGirisYap({ page, kullanici: 'ornek', parola: 'gizli-ornek' }),
    kimlikOku: async () => { throw new Error('kimlik okunmamalı') },
    internetVergiDairesiAc: async () => { throw new Error('yönlendirilmemeli') },
    turAc: async () => { throw new Error('tür açılmamalı') },
    listeOku: async () => { throw new Error('liste okunmamalı') },
    detayOku: async () => { throw new Error('detay okunmamalı') },
    kapat: async () => { cagrilar.push('kapat'); if (kapanisHatasi) throw new Error('gizli kapanış hatası') }
  }
  const supabase = { rpc: async (ad, parametreler) => {
    cagrilar.push(ad === 'ehaciz_hatayi_kaydet' ? `${ad}:${parametreler.p_tur}` : ad)
    return { data: true, error: null }
  } }
  return { cagrilar, args: { surucu, supabase, kimlik: '1234567890', clientId: 1 } }
}

;(async () => {
  const normal = servis()
  await assert.rejects(ehacizKilitliIslet(normal.args), error => error instanceof DvsDogrulamaGerekliHatasi && /doğrulama kodu istiyor/.test(error.message) && !error.message.includes('gizli'))
  assert.deepEqual(normal.cagrilar, ['gib_oturum_kilidi_al', 'kapat', 'ehaciz_hatayi_kaydet:arac', 'ehaciz_hatayi_kaydet:banka', 'gib_oturum_kilidi_birak'])
  const kapanmayan = servis(true)
  await assert.rejects(ehacizKilitliIslet(kapanmayan.args), /müşteri kilidi korundu/)
  assert.equal(kapanmayan.cagrilar.includes('gib_oturum_kilidi_birak'), false)
  const diger = servis(false, true)
  await assert.rejects(ehacizKilitliIslet(diger.args), error => !(error instanceof DvsDogrulamaGerekliHatasi) && /GİB oturumu veya yönlendirmesi doğrulanamadı/.test(error.message) && !error.message.includes('gizli'))
  console.log('Doğrulama uyarısı, sonuç koruma ve kilit testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
