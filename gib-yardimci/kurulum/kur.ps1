# MUBiS GIB Yardimci - kurulum
# Kullanim:
#   powershell -ExecutionPolicy Bypass -File .\kur.ps1
#   powershell -ExecutionPolicy Bypass -File .\kur.ps1 -ExeKaynak ..\dist\mubis-gib-yardimci.exe
#   powershell -ExecutionPolicy Bypass -File .\kur.ps1 -AllUsers   (yonetici gerekir, Program Files)
param(
  [string]$ExeKaynak = "",
  [string]$Hedef = "",
  [switch]$AllUsers,
  [switch]$Sessiz,
  [switch]$Baslatma
)

$ErrorActionPreference = 'Stop'
function Bilgi($m) { if (-not $Sessiz) { Write-Host $m } }

# --- 1) Kaynak exe ---
if (-not $ExeKaynak) {
  $adaylar = @(
    (Join-Path $PSScriptRoot '..\dist\mubis-gib-yardimci.exe'),
    (Join-Path $PSScriptRoot 'mubis-gib-yardimci.exe')
  )
  $ExeKaynak = $adaylar | Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $ExeKaynak -or -not (Test-Path $ExeKaynak)) { throw "mubis-gib-yardimci.exe bulunamadi. -ExeKaynak ile yol verin." }
$ExeKaynak = (Resolve-Path $ExeKaynak).Path

# --- 2) Hedef klasor ---
if (-not $Hedef) {
  if ($AllUsers) {
    $Hedef = Join-Path $env:ProgramFiles 'Cilekci\MUBiS GIB Yardimci'
  } else {
    $Hedef = Join-Path $env:LOCALAPPDATA 'Programs\MUBiS GIB Yardimci'
  }
}
$yonetici = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($AllUsers -and -not $yonetici) { throw "-AllUsers icin PowerShell'i 'Yonetici olarak calistir' ile acin." }

Bilgi "Kaynak : $ExeKaynak"
Bilgi "Hedef  : $Hedef"

# --- 3) Calisan ornegi kapat (dosya kilitliyse) ---
$calisan = Get-Process mubis-gib-yardimci -ErrorAction SilentlyContinue
if ($calisan) {
  Bilgi "Calisan yardimci kapatiliyor ($($calisan.Count) surec)..."
  $calisan | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
}

# --- 4) Kopyala ---
New-Item -ItemType Directory -Path $Hedef -Force | Out-Null
$dosyalar = @('mubis-tray.png', 'luca-kisayol.ico', 'mubis-logo.png')
Copy-Item -LiteralPath $ExeKaynak -Destination (Join-Path $Hedef 'mubis-gib-yardimci.exe') -Force
foreach ($d in $dosyalar) {
  $kaynakDosya = Join-Path (Split-Path $ExeKaynak) $d
  if (Test-Path $kaynakDosya) { Copy-Item -LiteralPath $kaynakDosya -Destination (Join-Path $Hedef $d) -Force }
}
Bilgi "Dosyalar kopyalandi."

# --- 5) MotW temizligi ---
Get-ChildItem $Hedef -File -ErrorAction SilentlyContinue | ForEach-Object {
  try { Unblock-File -LiteralPath $_.FullName -ErrorAction Stop } catch { }
}
Bilgi "Internet isaretleri (Mark of the Web) temizlendi."

# --- 6) config.json (varsa korunur) ---
$configHedef = Join-Path $Hedef 'config.json'
if (Test-Path $configHedef) {
  Bilgi "Mevcut config.json korunuyor (Luca bilgileri ve klasor ayarlari)."
} else {
  $configKaynaklar = @(
    (Join-Path (Split-Path $ExeKaynak) 'config.json'),
    (Join-Path $env:LOCALAPPDATA 'MUBiS GIB Yardimci\config.json')
  )
  $bulundu = $configKaynaklar | Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($bulundu) {
    Copy-Item -LiteralPath $bulundu -Destination $configHedef -Force
    Bilgi "config.json mevcut kurulumdan tasindi."
  } else {
    Bilgi "config.json yok: program ilk acilista Luca bilgilerini isteyecek."
  }
}

# --- 7) Otomatik baslatma gorevi ---
if (-not $Baslatma) {
  & (Join-Path $PSScriptRoot 'baslatma-gorevi.ps1') -Kur -ExeYol (Join-Path $Hedef 'mubis-gib-yardimci.exe')
}

# --- 8) Servisi baslat ---
$exeHedef = Join-Path $Hedef 'mubis-gib-yardimci.exe'
$ping = $null
try { $ping = Invoke-RestMethod -Uri 'http://127.0.0.1:8765/ping' -TimeoutSec 2 } catch { }
if ($ping) {
  Bilgi "Yardimci zaten calisiyor (surum $($ping.version)); yeniden baslatmak icin guncelleme kullanilabilir."
} else {
  Start-Process -FilePath $exeHedef -ArgumentList '--servis' -WindowStyle Hidden
  Start-Sleep -Seconds 6
  try { $ping = Invoke-RestMethod -Uri 'http://127.0.0.1:8765/ping' -TimeoutSec 5 } catch { }
  if ($ping) { Bilgi "Servis calisiyor: surum $($ping.version)" }
  else { Bilgi "UYARI: servis yanit vermedi. 'mubis-gib-yardimci.exe --teshis' calistirin." }
}

Bilgi ""
Bilgi "KURULUM TAMAM"
Bilgi "Program : $exeHedef"
Bilgi "Gorev   : MUBiS GIB Yardimci (oturum acilinca gizli baslar)"
if ($AllUsers) {
  Bilgi "NOT: Program Files kurulumunda otomatik guncelleme yonetici izni gerektirir."
}
