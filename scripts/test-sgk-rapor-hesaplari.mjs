import assert from 'node:assert/strict'
import { sgkRaporHesaplariniGetir } from '../src/utils/sgkRaporHesaplari.js'

const giris = {
  sgk_username: 'fixture-main-user',
  sgkIsyeriKodu: 'fixture-main-code',
  sgk_password: 'fixture-system-password',
  sgk_work_password: 'fixture-workplace-password',
  luca_bilgileri: {
    sgkHesaplar: [
      { id: 'sgk', kisaAd: 'Merkez', kullanici: 'fixture-main-user', isyeriKodu: 'fixture-main-code' },
      { id: 'sgk_sube', kisaAd: 'Şube', kullanici: 'fixture-branch-user', isyeriKodu: 'fixture-branch-code', sistemSifresi: 'fixture-branch-system', isyeriSifresi: 'fixture-branch-workplace' },
      { id: 'sgk_depo', kisaAd: 'Depo', kullanici: 'fixture-depot-user', isyeriKodu: 'fixture-depot-code' }
    ]
  }
}
const sonuc = sgkRaporHesaplariniGetir(giris)
assert.equal(sonuc.hesaplar.length, 2, 'ana ve tam tanımlı ek işyeri sorguya dahil olmalı')
assert.equal(sonuc.hesaplar[0].isyeriKodu, 'fixture-main-code')
assert.equal(sonuc.hesaplar[1].isyeriKodu, 'fixture-branch-code')
assert.equal(sonuc.hesaplar[1].sistemSifresi, 'fixture-branch-system')
assert.deepEqual(sonuc.eksikHesaplar, [{ kisaAd: 'Depo', alanlar: ['işyeri şifresi'] }])

const eskiKayit = sgkRaporHesaplariniGetir({
  sgkUser: 'fixture-legacy-user',
  sgkIsyeriKodu: 'fixture-legacy-code',
  sgkSistemSifre: 'fixture-legacy-system',
  sgkIsyeriSifre: 'fixture-legacy-workplace'
})
assert.equal(eskiKayit.hesaplar.length, 1, 'eski tek işyeri alanları çalışmaya devam etmeli')
assert.equal(eskiKayit.eksikHesaplar.length, 0)

const tekrarlanan = sgkRaporHesaplariniGetir({
  ...giris,
  lucaBilgileri: {
    sgkHesaplar: [
      { kullanici: 'fixture-main-user', isyeriKodu: 'fixture-main-code', isyeriSifresi: 'fixture-workplace-password' },
      { kullanici: 'fixture-main-user', isyeriKodu: 'fixture-main-code', isyeriSifresi: 'fixture-workplace-password' }
    ]
  }
})
assert.equal(tekrarlanan.hesaplar.length, 1, 'aynı kullanıcı/işyeri tekrar sorgulanmamalı')

console.log('SGK rapor hesapları: ek işyerleri, eski alanlar, eksik şifre ve tekilleştirme kontrolleri başarılı.')
