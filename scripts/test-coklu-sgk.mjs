import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { sgkBeyanHesabiGetir, sgkBeyanTipleri, sgkIsyerleriniGetir, sgkProfiliniNormalizeEt, sgkTuruMu, yeniSgkIsyeri } from '../src/utils/sgkIsyerleri.js'
import { beyanDonemiKapandi } from '../src/utils/beyanKapanis.js'

const client = {
  id: 1,
  sgkUser: 'temsili-kullanici',
  sgkIsyeriKodu: '100',
  beyanProfile: { sgk: { 0: { active: true, period: 'aylik' } } },
  lucaBilgileri: {
    sgkHesaplar: [
      { id: 'sgk', kisaAd: 'Merkez', kullanici: 'merkez', isyeriKodu: '100' },
      { id: 'sgk_sube', kisaAd: 'Şube', kullanici: 'sube', isyeriKodu: '200' },
      { id: 'sgk_depo', kisaAd: 'Depo', kullanici: 'depo', isyeriKodu: '300', listeyeDahilEtme: true },
    ],
  },
}
const isyerleri = sgkIsyerleriniGetir(client)
assert.equal(isyerleri.length, 3)
assert.equal(isyerleri[0].kisaAd, 'Merkez')
assert.equal(sgkBeyanTipleri(client).length, 2, 'Listeye dahil etme işaretli SGK satırı gösterilmemeli')
assert.deepEqual(sgkBeyanTipleri(client).map(tip => tip.id), ['sgk', 'sgk_sube'])
assert.equal(sgkBeyanTipleri(client)[1].label, 'SGK · Şube')
assert.equal(sgkBeyanHesabiGetir(client, 'sgk_sube').kullanici, 'sube')
assert.equal(sgkTuruMu('sgk_sube'), true)
assert.equal(sgkTuruMu('kdv'), false)
assert.equal(sgkBeyanTipleri({ ...client, lucaBilgileri: {} })[0].kullanici, undefined)
assert.equal(sgkIsyerleriniGetir({ ...client, lucaBilgileri: {} })[0].kullanici, 'temsili-kullanici')
const profil = sgkProfiliniNormalizeEt(client.beyanProfile, client)
assert.deepEqual(profil.sgk_sube, profil.sgk, 'Yeni SGK satırı mevcut profil varsayılanını almalı')
assert.equal(yeniSgkIsyeri(isyerleri).id.startsWith('sgk_'), true)
assert.equal(beyanDonemiKapandi({ closeDate: '2026-06-30' }, 'sgk_sube', 2026, [6]), true)
assert.equal(beyanDonemiKapandi({ closeDate: '2026-06-30' }, 'sgk_sube', 2026, [5]), false)

const profilSayfasi = readFileSync('src/pages/ClientBeyanProfile.jsx', 'utf8')
assert.match(profilSayfasi, /Listeye dahil etme/)
assert.match(profilSayfasi, /sgkBeyanTipleri\(clientData \|\| \{\}, kayitliIsyerleri\)/)
assert.match(profilSayfasi, /luca_bilgileri: guncelLucaBilgileri/)
const aylik = readFileSync('src/pages/AylikBeyanTakip.jsx', 'utf8')
assert.match(aylik, /for \(const sgkTip of sgkBeyanTipleri\(client\)\)/)
assert.match(aylik, /sgkBeyanTipleri\(c\)\.some\(tip => tip\.id === mType\)/)
assert.match(aylik, /sgkBeyanHesabiGetir\(client, beyan\.type\)/)
console.log('Çoklu SGK kısa ad, dahil etme filtresi, bağımsız profil ve kapanış kontrolleri başarılı.')
