import { sgkIsyerleriniGetir } from './sgkIsyerleri.js'

const metin = value => String(value || '').trim()

export function sgkRaporHesaplariniGetir(giris = {}) {
  const ana = {
    kullaniciAdi: metin(giris.sgk_username || giris.sgkUser || giris.sgkUsername || giris.sgk_kullanici_adi),
    isyeriKodu: metin(giris.sgkIsyeriKodu || giris.sgk_isyeri_kodu),
    sistemSifresi: metin(giris.sgk_password || giris.sgkSistemSifre || giris.sgk_sistem_sifre || giris.sgk_sifre),
    isyeriSifresi: metin(giris.sgk_work_password || giris.sgkIsyeriSifre || giris.sgk_isyeri_sifre || giris.sgk_is_yeri_sifre)
  }
  const kaynak = {
    ...giris,
    sgkUser: ana.kullaniciAdi,
    sgkUsername: ana.kullaniciAdi,
    sgkIsyeriKodu: ana.isyeriKodu,
    sgkSistemSifre: ana.sistemSifresi,
    sgkIsyeriSifre: ana.isyeriSifresi,
    lucaBilgileri: giris.lucaBilgileri || giris.luca_bilgileri || {}
  }
  const kayitlar = sgkIsyerleriniGetir(kaynak)
  const hesaplar = []
  const eksikHesaplar = []
  const gorulen = new Set()

  kayitlar.forEach((kayit, indeks) => {
    const kayitKullanici = metin(kayit.kullanici || kayit.sgk_username || kayit.sgkUser)
    const kayitKodu = metin(kayit.isyeriKodu || kayit.isyeri)
    const anaHesapMi = indeks === 0 && (!kayitKullanici || !ana.kullaniciAdi || kayitKullanici === ana.kullaniciAdi) && (!kayitKodu || !ana.isyeriKodu || kayitKodu === ana.isyeriKodu)
    const hesap = {
      kisaAd: metin(kayit.kisaAd) || `İşyeri ${indeks + 1}`,
      kullaniciAdi: kayitKullanici || (anaHesapMi ? ana.kullaniciAdi : ''),
      isyeriKodu: kayitKodu || (anaHesapMi ? ana.isyeriKodu : ''),
      sistemSifresi: metin(kayit.sistemSifresi || kayit.sistemSifre || kayit.sgkSistemSifre || kayit.sgk_password) || (anaHesapMi ? ana.sistemSifresi : ''),
      isyeriSifresi: metin(kayit.isyeriSifresi || kayit.isyeriSifre || kayit.sgkIsyeriSifre || kayit.sgk_work_password) || (anaHesapMi ? ana.isyeriSifresi : '')
    }
    const eksikler = []
    if (!hesap.kullaniciAdi) eksikler.push('kullanıcı adı')
    if (!hesap.isyeriKodu) eksikler.push('işyeri kodu')
    if (!hesap.isyeriSifresi) eksikler.push('işyeri şifresi')
    if (eksikler.length) {
      eksikHesaplar.push({ kisaAd: hesap.kisaAd, alanlar: eksikler })
      return
    }
    const anahtar = `${hesap.kullaniciAdi}|${hesap.isyeriKodu}`
    if (gorulen.has(anahtar)) return
    gorulen.add(anahtar)
    hesaplar.push(hesap)
  })

  return { hesaplar, eksikHesaplar }
}
