# Windows guvenlik uyarisi - analiz ve cozum

Tarih: 2026-12-03 - Yardimci surum: 2.8.356

## A. Mevcut sistem analizi (bulgular)

### Uygulama yapisi

| Bilesen | Konum | Aciklama |
| --- | --- | --- |
| GIB Yardimci (Node.js) | `gib-yardimci\index.js` -> `dist\mubis-gib-yardimci.exe` | Node SEA (single executable) olarak paketlenmis tek dosya; 127.0.0.1:8765 uzerinde yerel HTTP servisi |
| Yardimci sunucusu | `gib-yardimci-sunucu\index.js` | Ayni kodun Linux/VPS surumu |
| Web uygulamasi | `src\` (React/Vite) | Tarayicida calisir; yardimciyi **baslatmaz**, sadece `http://127.0.0.1:8765/ping` ile durumunu kontrol eder |
| Masaustu otomasyon | `masaustu\` | Ayri Electron/motor uygulamasi (engine 8766) - bu calismada degistirilmedi |

### Uygulama nasil baslatiliyordu?

1. **Baslangic klasoru (eski yontem):**
   `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\MUBiS GIB Yardimci.vbs`
   icinde `Wscript.Shell.Run "<exe> --servis", 0, False` satiri vardi.
2. Gorev Zamanlayici'da kayit **yoktu** (`Get-ScheduledTask` bos).
3. `HKCU\...\Run` ve `HKLM\...\Run` anahtarlarinda MUBiS kaydi **yoktu**.
4. Kurulum betikleri: `MUBiS-Kurulum.cmd` (C: surucu kopyasi) `C:\MUBiS` hedefliyordu;
   `kur-yardimci-2.7.348.cmd` `%HEDEF%` degiskeniyle eski surume isaret ediyordu.
   Guncel dagitim `mubiserp.com/downloads/mubis-gib-yardimci.zip` uzerinden yapiliyor.

### Uyarinin nedeni (tespit)

`Get-AuthenticodeSignature` sonucu: **NotSigned**
(`dist\mubis-gib-yardimci.exe`, 106 MB, imza yok, zaman damgasi yok).

Iki tetikleyici birlikte calisiyor:

1. **Imza yok.** Windows yayinciyi dogrulayamadigi icin "Yayinci dogrulanamadi"
   (Open File - Security Warning) ve SmartScreen uyarisi gosterir.
2. **Mark of the Web (MotW).** EXE internetten indirilen ZIP icinden cikarildiginda
   Windows `Zone.Identifier` alternatif veri akisini ekler. Bu makinede su an MotW
   yoktu (dosya yerel derlendi), ancak **diger bilgisayarlarda** zip'ten cikan exe'de
   MotW bulunur ve uyari her acilista tekrarlanir.

Ek olarak eski `.vbs` baslatma yontemi, imzasiz exe'yi kabuk uzerinden calistirdigi
icin uyarinin gorunurlugunu artiriyordu.

## B. Dijital imzalama altyapisi

Olusturulan dosyalar: `gib-yardimci\kurulum\imza\`

| Dosya | Aciklama |
| --- | --- |
| `imzala.ps1` | Authenticode imzalama + RFC 3161 zaman damgasi + otomatik dogrulama |
| `dogrula.ps1` | Imza, imzalayan, gecerlilik, zaman damgasi ve MotW raporu |
| `README.md` | Sertifika temini (OV/EV/bulut), thumbprint bulma, guvenlik kurallari |

Tasarim kararlari:

- **Sahte/kendinden imzali sertifika uretilmez.** Betik yalnizca mevcut, ozel
  anahtarli ve suresi gecmemis bir Code Signing sertifikasi ile calisir.
- Iki kullanim yolu: Windows sertifika deposu (`-SertifikaThumbprint`) veya
  PFX (`-PfxYolu`, sifre yalnizca ortam degiskeninden).
- `signtool.exe` Windows SDK icinde otomatik aranir; yoksa anlasilir hata verir.
- SHA-256 + `http://timestamp.digicert.com` ile zaman damgasi.
- Sertifika deposundaki ozel anahtar disari cikmaz (eToken/HSM desteklenir;
  makinede Aladdin eToken yazilimi kurulu).
- `.gitignore`'a `*.pfx`, `*.p12`, `*.p7b`, `*.cer` eklendi.

**Yapilmasi gereken (musteri tarafi):** CA'dan Code Signing sertifikasi alinmasi.
Sertifika olmadan hicbir betik imza uretemez - bu bilincli bir kisitlamadir.

## C. Kurulum sistemi

Olusturulan dosyalar: `gib-yardimci\kurulum\`

| Dosya | Aciklama |
| --- | --- |
| `kur.ps1` | Kurulum: kopyalama, MotW temizligi, config tasima, gorev kurma, servisi baslatma |
| `kaldir.ps1` | Kaldirma (ayarlar korunabilir) |
| `baslatma-gorevi.ps1` | Otomatik baslatma gorevini kur / durum / kaldir |
| `mubis-gib-yardimci.iss` | Inno Setup 6 ile tek dosya Setup (imza destekli) |

Kurulum yeri:

- Varsayilan: `%LOCALAPPDATA%\Programs\MUBiS GIB Yardimci` -> **yonetici izni yok**
- `-AllUsers` secenegi: `%ProgramFiles%\Cilekci\MUBiS GIB Yardimci` -> yonetici gerekir

**Neden varsayilan Program Files degil?** Uygulama kendini otomatik gunceller:
yeni exe'yi `process.execPath` uzerine yazar. Program Files altinda bu islem
yonetici izni ister ve guncelleme basarisiz olur (uygulama eski surumde kalir).
Chrome/VS Code gibi kendi kendini guncelleyen uygulamalar da bu nedenle kullanici
bazli kurulur. Program Files isteniyorsa `-AllUsers` kullanilabilir; bu durumda
guncelleme icin yonetici izni gerektigi README'de belirtilmistir.

Kurulumda ayarlarin korunmasi: `config.json` ve `luca-oturum.json` hedefte varsa
**uzerine yazilmaz**; guncelleme baslangic ayarlarini bozmaz (gorev adi ve exe
yolu sabittir).

## D. Guvenli otomatik baslatma (uygulandı)

Eski `.vbs` (Baslangic klasoru) kaldirildi; yerine **Windows Gorev Zamanlayici**
gorevi kurulur: `MUBiS GIB Yardimci`.

| Ozellik | Deger |
| --- | --- |
| Tetikleyici | Oturum acilisi (`LogonTrigger`) + 10 dakikada bir tekrar |
| Yetki | `LeastPrivilege` / `InteractiveToken` -> **UAC yok, yonetici yok** |
| Gorunurluk | `Hidden` + `wscript //B` + pencere stili 0 -> konsol penceresi cikmaz |
| Coklu kopya | `MultipleInstancesPolicy = IgnoreNew` + port 8765 mesgul ise cikis |
| Cokme sonrasi | `RestartOnFailure` (1 dk arayla 3 deneme) + 10 dk tekrar kontrolu |
| Zaman siniri | `PT0S` (sinirsiz) |
| Guncelleme sonrasi | Gorev korunur; exe yolu degismedigi surece yeniden kurulum gerekmez |
| Yedeklilik | Gorev kurulamazsa program otomatik olarak eski `.vbs` yontemine doner |

Uygulama tarafinda eklenenler:

- `baslatmaGoreviKur()` / `baslatmaGoreviVar()` / `baslatmaKendiniOnar()`
- Servis her acilista (6 saatte bir) gorevin varligini kontrol eder, yoksa yeniden kurar
- `baslangicKlasoruTemizle()` eski `.vbs`/`.bat` kayitlarini temizler (cift baslatma yok)
- `--teshis` ciktisinda gorev durumu ve eski `.vbs` durumu raporlanir
- `dosyaUnblock()` MotW isaretini siler (exe + tray/ikon/logo/config)

Dogrulama (bu makinede): gorev `Ready`, `Hidden=True`, `RunLevel=Limited`,
`LogonType=Interactive`; Baslangic klasoru temiz; `Start-ScheduledTask` ile servis
basladi; zaten calisirken tekrar baslatma ikinci kopya olusturmadi.

## E. Guvenlik kurallari

- SmartScreen, UAC veya Defender **kapatilmaz**; dogru cozum imzalamadir.
- Ozel anahtar/PFX depoya girmez; sifre ortam degiskeni veya Kimlik Bilgisi
  Yoneticisi'nde tutulur.
- Imzalanan exe sonradan degistirilmez; degisiklik = yeniden derle + yeniden imzala.
- Yonetici izni gerektirmeyen kullanici bazli kurulum tercih edilir (en az yetki).
- Tek ornek calisma (port + `IgnoreNew`) ve otomatik yeniden baslatma ile
  hizmet surekliligi saglanir; kullaniciya UAC sorulmaz.
- Yardimci yalnizca `127.0.0.1:8765` dinler (uzak erisim yok); sunucu modu
  ayri bir derlemedir ve anahtar zorunludur.

## Yapilacaklar (musteri/operasyon)

1. Code Signing sertifikasi alinmasi (OV/EV) - `imza\README.md`.
2. Sertifika geldiginde: `imzala.ps1` -> `dogrula.ps1` -> imzali exe'yi zip'leyip
   `indirilenler` bucket'ina yukleme -> `helper-surum.json` surum artirma.
3. `public\downloads\helper-surum.json` bu depoda 2.8.356'e yukseltildi; canliya
   deploy edilince diger bilgisayarlar otomatik guncellenir.
4. Yeni makinelerde kurulum: `kurulum\kur.ps1` (veya `-AllUsers`).
