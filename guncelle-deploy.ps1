# MUBiS ERP - derle + Cloudflare Pages'e yayin (her sey G: depoda)
#
# NEDEN BOYLE: Proje G:\ (Google Drive File Stream / FAT32 sanal disk) uzerinde.
# npm oraya 60 binden fazla kucuk dosya yazamiyor ("tar TAR_ENTRY_ERROR" ->
# on binlerce 0 byte dosya) ve Drive junction (baglanti) olusturmuyor.
# Bu yuzden:
#   * Kaynak, betik, loglar ve uretilen dist\ G: DEPODA kalir.
#   * node_modules icin tek yer C:\mubis-build tamponudur; derleme orada
#     yapilir, cikti (dist) ve loglar G:ye geri kopyalanir.
#
# KULLANIM (G: depoda):
#   powershell -ExecutionPolicy Bypass -File .\guncelle-deploy.ps1
#   powershell -ExecutionPolicy Bypass -File .\guncelle-deploy.ps1 -KurulumuYenile
param(
  [switch]$KurulumuYenile   # node_modules'u sifirdan kur (npm ci)
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $MyInvocation.MyCommand.Path
$calisma = 'C:\mubis-build'
$nbPkg = Join-Path $calisma 'node_modules\vite\package.json'

Write-Host "Depo   : $repo"
Write-Host "Derleme: $calisma  (node_modules sadece burada)"

# 1) Kaynagi G: -> C: kopyala (node_modules haric)
New-Item -ItemType Directory -Path $calisma -Force | Out-Null
$kopyalanacak = @('src', 'functions', 'public', 'index.html', 'package.json', 'package-lock.json',
  'vite.config.js', 'tailwind.config.js', 'postcss.config.js', 'wrangler.toml', '.cf-token', '.env', '.env.local')
foreach ($o in $kopyalanacak) {
  $p = Join-Path $repo $o
  if (-not (Test-Path $p)) { Write-Host "atlandi (yok): $o"; continue }
  if ($o -in @('src', 'functions', 'public')) {
    robocopy $p (Join-Path $calisma $o) /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
  } else {
    Copy-Item $p -Destination $calisma -Force
  }
}
Write-Host 'kaynak kopyalandi.'

Push-Location $calisma
try {
  # 2) Bagimliliklar (sadece C:)
  $bozuk = (-not (Test-Path $nbPkg)) -or ((Get-Item $nbPkg).Length -lt 200)
  if ($KurulumuYenile -or $bozuk) {
    Write-Host 'npm ci calisiyor...'
    cmd /c "npm ci --no-audit --no-fund > npm-ci.log 2>&1"
    if ($LASTEXITCODE -ne 0) { Get-Content npm-ci.log -Tail 20; throw 'npm ci basarisiz' }
  }

  # 3) Derle
  Write-Host 'npm run build...'
  cmd /c "npm run build > build.log 2>&1"
  if ($LASTEXITCODE -ne 0) { Get-Content build.log -Tail 30; throw 'Derleme basarisiz' }

  # 4) Ciktilari G: depoya geri al (dist + loglar = kayit)
  # NOT: G: (Google Drive) uzerinde Remove-Item "Dizin bos degil" hatasi
  # verebiliyor; bu yuzden silme yerine robocopy /MIR (ayna) kullanilir.
  Copy-Item (Join-Path $calisma 'build.log') $repo -Force
  $hedefDist = Join-Path $repo 'dist'
  robocopy (Join-Path $calisma 'dist') $hedefDist /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
  Write-Host "Derleme tamam. dist\ -> $hedefDist"

  # 5) Yayinla
  $tokenDosya = Join-Path $repo '.cf-token'
  if (-not (Test-Path $tokenDosya)) { throw '.cf-token bulunamadi; yayin yapilamaz.' }
  $env:CLOUDFLARE_API_TOKEN = (Get-Content $tokenDosya -Raw).Trim()
  $env:CLOUDFLARE_ACCOUNT_ID = 'f885d2d48c6825ca14a4dcbec74b07e8'
  Write-Host 'Cloudflare Pages yayini...'
  cmd /c "npx -y wrangler@latest pages deploy dist --project-name mubis-erp-web --branch main --commit-dirty=true > deploy.log 2>&1"
  Copy-Item (Join-Path $calisma 'deploy.log') $repo -Force
  if ($LASTEXITCODE -ne 0) { Get-Content (Join-Path $repo 'deploy.log') -Tail 30; throw 'Yayin basarisiz' }
  Get-Content (Join-Path $repo 'deploy.log') -Tail 5
  Write-Host 'TAMAM. Yayin: https://mubiserp.com'
} finally {
  Pop-Location
}
