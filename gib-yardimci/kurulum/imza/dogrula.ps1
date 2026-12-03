# Imza ve zaman damgasi dogrulama
# Kullanim:
#   powershell -ExecutionPolicy Bypass -File .\dogrula.ps1 -Dosya ..\..\dist\mubis-gib-yardimci.exe
#   powershell -ExecutionPolicy Bypass -File .\dogrula.ps1 -Dosya <exe> -Katı
param(
  [Parameter(Mandatory = $true)][string[]]$Dosya,
  [switch]$Kati
)
$ErrorActionPreference = 'Stop'
$sorun = 0
foreach ($d in $Dosya) {
  if (-not (Test-Path $d)) { Write-Host "BULUNAMADI: $d" -ForegroundColor Yellow; $sorun++; continue }
  $tam = (Resolve-Path $d).Path
  $imza = Get-AuthenticodeSignature -FilePath $tam
  Write-Host ""
  Write-Host (Split-Path $tam -Leaf) -ForegroundColor Cyan
  Write-Host ("  Durum          : {0}" -f $imza.Status)
  Write-Host ("  Durum mesaji   : {0}" -f $imza.StatusMessage)
  if ($imza.SignerCertificate) {
    Write-Host ("  Imzalayan      : {0}" -f $imza.SignerCertificate.Subject)
    Write-Host ("  Sertifika No   : {0}" -f $imza.SignerCertificate.Thumbprint)
    Write-Host ("  Gecerlilik     : {0:yyyy-MM-dd} -> {1:yyyy-MM-dd}" -f $imza.SignerCertificate.NotBefore, $imza.SignerCertificate.NotAfter)
  } else {
    Write-Host "  Imzalayan      : YOK" -ForegroundColor Red
  }
  if ($imza.TimeStamperCertificate) {
    Write-Host ("  Zaman damgasi  : {0}" -f $imza.TimeStamperCertificate.Subject)
  } else {
    Write-Host "  Zaman damgasi  : YOK" -ForegroundColor Yellow
  }
  # Dosyada internet isareti (MotW) var mi?
  $motw = $false
  try {
    $akislar = Get-Item -LiteralPath $tam -Stream * -ErrorAction Stop | Where-Object { $_.Stream -eq 'Zone.Identifier' }
    $motw = [bool]$akislar
  } catch { }
  Write-Host ("  Internet isareti (MotW): {0}" -f $(if ($motw) { 'VAR (kaldirilmali)' } else { 'yok' }))

  if ($imza.Status -ne 'Valid') { $sorun++ }
  if ($Kati -and -not $imza.TimeStamperCertificate) { $sorun++ }
  if ($Kati -and $motw) { $sorun++ }
}
Write-Host ""
if ($sorun -gt 0) { Write-Host "SONUC: $sorun sorun bulundu." -ForegroundColor Red; exit 1 }
Write-Host "SONUC: Tum dosyalar gecerli." -ForegroundColor Green
