# MUBiS GIB Yardimci - kaldirma
# Kullanim:
#   powershell -ExecutionPolicy Bypass -File .\kaldir.ps1
#   powershell -ExecutionPolicy Bypass -File .\kaldir.ps1 -AyarlarKalsin
param(
  [switch]$AyarlarKalsin,
  [switch]$Sessiz
)
$ErrorActionPreference = 'Stop'
function Bilgi($m) { if (-not $Sessiz) { Write-Host $m } }

$hedefler = @(
  (Join-Path $env:LOCALAPPDATA 'Programs\MUBiS GIB Yardimci'),
  (Join-Path $env:ProgramFiles 'Cilekci\MUBiS GIB Yardimci')
)

# 1) Servisi kapat
$calisan = Get-Process mubis-gib-yardimci -ErrorAction SilentlyContinue
if ($calisan) {
  $calisan | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
  Bilgi "Yardimci kapatildi."
}

# 2) Otomatik baslatma gorevini sil
try { & (Join-Path $PSScriptRoot 'baslatma-gorevi.ps1') -Kaldir } catch { Bilgi "Gorev silinemedi: $($_.Exception.Message)" }

# 3) Dosyalari sil
foreach ($h in $hedefler) {
  if (-not (Test-Path $h)) { continue }
  if ($AyarlarKalsin) {
    Get-ChildItem $h -File -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -notin @('config.json','luca-oturum.json') } |
      Remove-Item -Force -ErrorAction SilentlyContinue
    Bilgi "Dosyalar silindi, ayarlar korundu: $h"
  } else {
    Remove-Item $h -Recurse -Force -ErrorAction SilentlyContinue
    Bilgi "Klasor silindi: $h"
  }
}

# 4) Protokol kaydini kaldir (istege bagli temizlik)
try { Remove-Item 'HKCU:\Software\Classes\mubis-gib' -Recurse -Force -ErrorAction SilentlyContinue } catch { }

# 5) Yardimci veri klasoru
$veri = Join-Path $env:LOCALAPPDATA 'MUBiS GIB Yardimci'
if (Test-Path $veri) {
  if ($AyarlarKalsin) {
    Get-ChildItem $veri -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne 'config.json' } | Remove-Item -Force -ErrorAction SilentlyContinue
  } else {
    Remove-Item $veri -Recurse -Force -ErrorAction SilentlyContinue
  }
}

Bilgi "KALDIRMA TAMAM"
