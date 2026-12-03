# MUBiS GIB Yardimci - kurulum ve imzalama

Bu klasor, yardimci programin **imzali** ve **sessiz (UAC'siz) otomatik baslayan**
bir Windows uygulamasi olarak kurulmasi icin gereken dosyalari icerir.

## Neden "Yayinci dogrulanamadi" uyarisi cikiyor?

Iki ayri sebep var ve ikisi de bu klasordeki cozumlerle giderilir:

1. **EXE dijital olarak imzalanmamis** (Authenticode imzasi yok).
   Windows, yayinci bilinmedigi icin "Yayinci dogrulanamadi" / SmartScreen
   uyarisi gosterir. Cozum: gercek bir **Code Signing sertifikasi** ile imzalamak
   (`imza\imzala.ps1`).
2. **Mark of the Web (MotW)**. EXE internetten indirilen bir ZIP'in icinden
   cikarildiysa Windows dosyaya "internetten geldi" isareti koyar
   (`Zone.Identifier`). Bu isaret varken dosya imzali olsa bile uyari cikabilir.
   Cozum: kurulum sirasinda isareti silmek (`kur.ps1` ve programin kendisi
   bunu otomatik yapar).

Ayrica eski surumler **Baslangic klasorundeki .vbs** ile aciliyordu. Bu yontem
imzasiz exe'lerde uyariyi tetikleyebiliyor ve her acilista tekrar onay
istetebiliyordu. Yeni surum (2.8.355+) **Windows Gorev Zamanlayici** kullanir:
gizli, yonetici izni istemez, cokerse yeniden baslar, ikinci kopya acilmaz.

## Dosyalar

| Dosya | Gorev |
| --- | --- |
| `kur.ps1` | Kurulum: dosyalari kopyalar, MotW temizler, gorevi kurar, servisi baslatir. |
| `kaldir.ps1` | Kaldirma: gorevi siler, dosyalari temizler (ayarlar istege bagli korunur). |
| `baslatma-gorevi.ps1` | Sadece otomatik baslatma gorevini kurar/onarir/kaldirir. |
| `imza\imzala.ps1` | Gercek Code Signing sertifikasi ile imzalar + zaman damgasi ekler. |
| `imza\dogrula.ps1` | Imza ve zaman damgasini dogrular. |
| `imza\README.md` | Sertifika temini ve imzalama ayrintilari. |
| `mubis-gib-yardimci.iss` | Inno Setup ile tek dosya Setup uretmek isteyenler icin. |

## Hizli kullanim

```powershell
# 1) Imzala (gercek sertifika gerekir, bkz. imza\README.md)
powershell -ExecutionPolicy Bypass -File .\imza\imzala.ps1 `
  -Dosya ..\dist\mubis-gib-yardimci.exe -SertifikaThumbprint <THUMBPRINT>

# 2) Imzayi dogrula
powershell -ExecutionPolicy Bypass -File .\imza\dogrula.ps1 -Dosya ..\dist\mubis-gib-yardimci.exe

# 3) Kur (yonetici izni GEREKMEZ - kullanici bazli kurulum)
powershell -ExecutionPolicy Bypass -File .\kur.ps1

# 4) Kaldir
powershell -ExecutionPolicy Bypass -File .\kaldir.ps1
```

## Kurulum yeri

Varsayilan **kullanici bazli** kurulumdur:

```
%LOCALAPPDATA%\Programs\MUBiS GIB Yardimci
```

Sebep: uygulama kendini otomatik gunceller (yeni exe'yi kendi yoluna yazar).
`Program Files` altinda bu islem yonetici izni ister ve guncelleme basarisiz olur.
Chrome, VS Code gibi uygulamalar da ayni nedenle kullanici bazli kurulur.
Yonetici izni, UAC ve Program Files tamamen isteniyorsa `-AllUsers` ile
kurulabilir; ancak o durumda **guncelleme icin yonetici izni** gerekir.

## Elle (kurulum paketi olmadan) kurulum

`mubis-gib-yardimci.exe` dosyasini kalici bir klasore kopyalayip **cift tiklayin**.
Program kendisi:

- Baslangic klasorundeki eski `.vbs` kayitlarini siler,
- `MUBiS GIB Yardimci` adli gizli zamanlanmis gorevi kurar,
- kendi dosyalarindaki MotW isaretini temizler,
- servisi arka planda baslatir.

Bu islem yonetici izni istemez ve her acilista tekrarlanmaz.

## Sorun giderme

```powershell
# Gorev durumu
Get-ScheduledTask -TaskName 'MUBiS GIB Yardimci' | Format-List State,Settings
Get-ScheduledTaskInfo -TaskName 'MUBiS GIB Yardimci'

# Servis durumu
Invoke-RestMethod http://127.0.0.1:8765/ping

# Teshis (yardimci exe ile)
.\mubis-gib-yardimci.exe --teshis
```
