# MUBiS GIB Yardimci - Authenticode dijital imzalama
#
# ONEMLI: Bu betik SADECE gercek bir Code Signing sertifikasi ile calisir.
# Kendinden imzali (self-signed) sertifika URETMEZ ve sahte imza OLUSTURMAZ.
# Sertifika temini icin bkz. README.md.
#
# Sertifika iki sekilde verilebilir:
#   1) Windows sertifika deposunda (onerilen; ozel anahtar disari cikmaz,
#      USB eToken / HSM destekli sertifikalar bu sekilde kullanilir)
#        -SertifikaThumbprint "A1B2C3..."
#   2) PFX dosyasi (sifre ortam degiskeninden okunur)
#        -PfxYolu "D:\gizli\cilekci-codesign.pfx" -PfxSifreDegiskeni MUBIS_IMZA_PFX_SIFRE
#
param(
  [Parameter(Mandatory = $true)][string[]]$Dosya,
  [string]$SertifikaThumbprint = "",
  [string]$PfxYolu = "",
  [string]$PfxSifreDegiskeni = "MUBIS_IMZA_PFX_SIFRE",
  [string]$ZamanSunucusu = "http://timestamp.digicert.com",
  [string]$Ozet = "SHA256",
  [switch]$Sessiz
)

$ErrorActionPreference = 'Stop'
function Bilgi($m) { if (-not $Sessiz) { Write-Host $m } }
function Hata($m) { Write-Host "HATA: $m" -ForegroundColor Red; exit 1 }

# --- signtool.exe bul ---
function SigntoolBul {
  $adaylar = @()
  foreach ($kok in @("${env:ProgramFiles(x86)}\Windows Kits\10\bin", "$env:ProgramFiles\Windows Kits\10\bin")) {
    if (Test-Path $kok) {
      $adaylar += Get-ChildItem $kok -Recurse -Filter signtool.exe -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -match '\\x64\\' } |
        Sort-Object FullName -Descending |
        Select-Object -ExpandProperty FullName
    }
  }
  if (-not $adaylar -or $adaylar.Count -eq 0) {
    Hata "signtool.exe bulunamadi. 'Windows SDK' (Signing Tools) kurun veya Visual Studio Build Tools ile gelir."
  }
  return $adaylar[0]
}

$signtool = SigntoolBul
Bilgi "signtool: $signtool"

# --- Sertifika dogrulama ---
if ($SertifikaThumbprint) {
  $temiz = $SertifikaThumbprint -replace '[^0-9A-Fa-f]', ''
  $sert = Get-ChildItem Cert:\CurrentUser\My, Cert:\LocalMachine\My -ErrorAction SilentlyContinue |
    Where-Object { $_.Thumbprint -eq $temiz -and $_.HasPrivateKey } | Select-Object -First 1
  if (-not $sert) { Hata "Sertifika bulunamadi veya ozel anahtari yok: $temiz" }
  $eku = ($sert.Extensions | Where-Object { $_.Oid.FriendlyName -match 'Key Usage|Enhanced' } | ForEach-Object { $_.Format($false) }) -join ' '
  Bilgi "Sertifika: $($sert.Subject)"
  Bilgi "Gecerlilik: $($sert.NotBefore.ToString('yyyy-MM-dd')) -> $($sert.NotAfter.ToString('yyyy-MM-dd'))"
  if ($sert.NotAfter -lt (Get-Date)) { Hata "Sertifikanin suresi dolmus: $($sert.NotAfter)" }
  if ($eku -and ($eku -notmatch 'Code Signing|1\.3\.6\.1\.5\.5\.7\.3\.3|Digital Signature')) {
    Bilgi "UYARI: sertifikanin EKU'sunda 'Code Signing' gorunmuyor. Yine de deneniyor."
  }
} elseif ($PfxYolu) {
  if (-not (Test-Path $PfxYolu)) { Hata "PFX bulunamadi: $PfxYolu" }
  $sifre = [Environment]::GetEnvironmentVariable($PfxSifreDegiskeni)
  if (-not $sifre) { Hata "PFX sifresi ortam degiskeninde yok: $PfxSifreDegiskeni (ornek: `$env:$PfxSifreDegiskeni='...')" }
} else {
  Hata "-SertifikaThumbprint veya -PfxYolu verilmelidir. Bkz. imza\README.md"
}

# --- Imzala ---
$basarili = 0
$hatalar = @()
foreach ($d in $Dosya) {
  if (-not (Test-Path $d)) { $hatalar += "$d (bulunamadi)"; continue }
  $tam = (Resolve-Path $d).Path
  Bilgi "Imzalaniyor: $tam"
  if ($SertifikaThumbprint) {
    $argumanlar = @('sign', '/sha1', ($SertifikaThumbprint -replace '[^0-9A-Fa-f]', ''), '/fd', $Ozet,
      '/tr', $ZamanSunucusu, '/td', $Ozet, '/v', $tam)
  } else {
    $argumanlar = @('sign', '/f', $PfxYolu, '/p', $sifre, '/fd', $Ozet,
      '/tr', $ZamanSunucusu, '/td', $Ozet, '/v', $tam)
  }
  $cikti = & $signtool @argumanlar 2>&1
  if ($LASTEXITCODE -ne 0) {
    $hatalar += "$tam"
    Write-Host ($cikti | Out-String)
    continue
  }
  $basarili++
}

# --- Dogrula ---
Bilgi ""
Bilgi "--- Dogrulama ---"
$sorun = 0
foreach ($d in $Dosya) {
  if (-not (Test-Path $d)) { continue }
  $imza = Get-AuthenticodeSignature -FilePath $d
  Bilgi ("{0}: {1}" -f (Split-Path $d -Leaf), $imza.Status)
  if ($imza.SignerCertificate) { Bilgi ("  Imzalayan: {0}" -f $imza.SignerCertificate.Subject) }
  if ($imza.TimeStamperCertificate) { Bilgi ("  Zaman damgasi: {0}" -f $imza.TimeStamperCertificate.Subject) }
  else { Bilgi "  UYARI: zaman damgasi yok." }
  if ($imza.Status -ne 'Valid') { $sorun++ }
}

if ($sorun -gt 0) { Hata "$sorun dosyada imza dogrulanamadi." }
Bilgi "TAMAM: $basarili dosya imzalandi ve dogrulandi."
