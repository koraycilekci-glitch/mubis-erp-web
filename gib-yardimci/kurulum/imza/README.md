# Dijital imzalama (Authenticode) - kurulum rehberi

## 1. Neden gerekli?

Windows, kimligi dogrulanmamis bir exe'yi calistirirken su uyarilari gosterir:

- "Yayinci dogrulanamadi. Bu yazilimi calistirmak istediginizden emin misiniz?"
- SmartScreen: "Windows bilgisayarinizi korudu"

Bu uyarilar **imza eksikliginden** kaynaklanir. Imza, dosyanin yayincisini
(`Cilekci Bilgisayar Yazilim Hizmetleri`) ve dosyanin sonradan degistirilmedigini
kanitlar. Imza **yalnizca gercek (CA tarafindan verilmis) bir Code Signing
sertifikasi** ile olusturulabilir. Bu projede **kendinden imzali (self-signed)
sertifika URETILMEZ**, cunku:
- self-signed imza baska bilgisayarlarda "guvenilmez" olarak gorunur,
- guvenilir sayilmasi icin her istemciye kok sertifika kurmak gerekir,
- bu bir guvenlik acigi ve destek yuku olusturur.

## 2. Sertifika temini (musteri tarafinda yapilacak)

Asagidaki CA'lardan **Code Signing** sertifikasi alinir:

| Tur | Uygunluk | Not |
| --- | --- | --- |
| **OV Code Signing** | Baslangic icin yeterli | SmartScreen itibari zamanla olusur |
| **EV Code Signing** | En iyi | Aninda SmartScreen itibari; donanim token/HSM zorunlu |
| Bulut imzalama (DigiCert KeyLocker, Sectigo Signing Manager) | Otomatik derleme icin ideal | Ozel anahtar hic diske inmez |

Sertifika **Cilekci Bilgisayar Yazilim Hizmetleri** tuzel kisiligi adina alinmalidir
(CA fatura/sözlesme icin vergi levhasi ister). Sertifika suresi genelde 1-3 yildir.

Kurulum sonrasi sertifika Windows sertifika deposuna gelir:
`certlm.msc` -> Personal -> Certificates veya `certmgr.msc`.
**Ozel anahtar disa aktarilamaz (non-exportable)** olarak kalmali; USB eToken
cihazinda tutulmasi onerilir (bu bilgisayarda Aladdin eToken yazilimi kurulu).

## 3. Sertifika parmak izini (thumbprint) bulma

```powershell
Get-ChildItem Cert:\CurrentUser\My, Cert:\LocalMachine\My |
  Where-Object { $_.HasPrivateKey -and $_.Subject -match 'Cilekci' } |
  Select-Object Subject, Thumbprint, NotAfter | Format-List
```

## 4. Imzalama

```powershell
# Sertifika depodan (onerilen)
powershell -ExecutionPolicy Bypass -File .\imzala.ps1 `
  -Dosya ..\..\dist\mubis-gib-yardimci.exe `
  -SertifikaThumbprint A1B2C3D4E5F6...

# PFX ile (sifre ortam degiskeninde tutulur, komut satirina yazilmaz)
$env:MUBIS_IMZA_PFX_SIFRE = 'pfx-sifresi'
powershell -ExecutionPolicy Bypass -File .\imzala.ps1 `
  -Dosya ..\..\dist\mubis-gib-yardimci.exe `
  -PfxYolu D:\gizli\cilekci-codesign.pfx
```

Betik otomatik olarak:
- `signtool.exe`'i Windows SDK icinde arar,
- sertifikanin ozel anahtarini ve gecerlilik tarihini kontrol eder,
- SHA-256 ile imzalar,
- **RFC 3161 zaman damgasi** ekler (`http://timestamp.digicert.com`),
- imzayi ve zaman damgasini `Get-AuthenticodeSignature` ile dogrular.

Zaman damgasi sayesinde sertifika suresi dolduktan sonra da eski surumlerin
imzasi gecerli kalir.

## 5. Dogrulama

```powershell
powershell -ExecutionPolicy Bypass -File .\dogrula.ps1 -Dosya ..\..\dist\mubis-gib-yardimci.exe -Kati
```

`-Kati` secenegi zaman damgasi ve MotW (internet isareti) yoklugunu da sart kosar.

## 6. Guvenlik kurallari (uyulmasi zorunlu)

- **Ozel anahtar ve PFX dosyasi depoya (git) ASLA eklenmez.**
  `.gitignore` icinde `*.pfx`, `*.p12`, `*.key`, `*.pem` yer alir.
- PFX sifresi kaynak kodda, betikte veya `package.json`'da tutulmaz;
  ortam degiskeni ya da Windows Kimlik Bilgisi Yoneticisi kullanilir.
- Imzalama CI/yerel makinede yapilir; derleme ciktisi imzalandiktan sonra
  dagitilir (indirilenler bucket'ina yuklenen zip icindeki exe imzali olmali).
- SmartScreen / UAC / Defender **kapatilmaz**; dogru cozum imzalamaktir.
- Imza atildiktan sonra exe **degistirilmez** (imza bozulur). Degisiklik
  gerekiyorsa yeniden derlenip yeniden imzalanir.

## 7. Surum yukseltme akisi

1. `index.js` icindeki `var SURUM` ve `exe-olustur.cmd` icindeki `set SURUM` ayni olacak sekilde artirilir.
2. `npm run exe` (veya eski yontem) ile yeni exe derlenir.
3. `imzala.ps1` ile imzalanir, `dogrula.ps1` ile dogrulanir.
4. Imzali exe zip'lenip indirilenler bucket'ina yuklenir.
5. `helper-surum.json` guncellenir; istemciler kendini gunceller.
6. Guncelleme sonrasi exe'nin imzasi korunur (dosya birebir kopyalanir).
