# MUBiS Web — guvenli build + deploy
# KRITIK: Build klasorundeki public/ BOS KALIRSA logo/mascot/ikonlar canlida
# 404 olur. Bu script her deploy oncesi public/ klasorunu TAM kopyalar ve
# dogrular; eksikse deploy ETMEZ.
$ErrorActionPreference = 'Stop'

$kaynak = 'G:\Drive''ım\mubis-erp-web'
$build = Join-Path $env:TEMP 'opencode\mubis-web-build'

Write-Host "== 1) Kaynak -> build kopyalaniyor ==" -ForegroundColor Cyan
robocopy "$kaynak\src" "$build\src" /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
robocopy "$kaynak\public" "$build\public" /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
Copy-Item "$kaynak\index.html" "$build\index.html" -Force
foreach ($f in @('package.json','vite.config.js','tailwind.config.js','postcss.config.js','wrangler.toml','_headers','_redirects')) {
  if (Test-Path "$kaynak\$f") { Copy-Item "$kaynak\$f" "$build\$f" -Force }
}
# functions/ (Pages Functions) her deploy'da guncel olmali
if (Test-Path "$kaynak\functions") {
  robocopy "$kaynak\functions" "$build\functions" /MIR /NFL /NDL /NJH /NJS /NP /XD node_modules | Out-Null
}

# --- ZORUNLU public dosyalari kontrolu ---
$zorunlu = @(
  'logo.png','logo-icon.png','logo-text.png','favicon.svg','icons.svg',
  'mascot-kalem.png','mascot-avatar.png','manifest.json','sw.js',
  'icon-192.png','icon-512.png','downloads\helper-surum.json'
)
$eksik = @()
foreach ($d in $zorunlu) {
  $yol = Join-Path $build "public\$d"
  if (-not (Test-Path $yol) -or (Get-Item $yol).Length -lt 100) { $eksik += $d }
}
if ($eksik.Count -gt 0) {
  Write-Host "DURDURULDU: public/ icinde eksik veya bozuk dosyalar:" -ForegroundColor Red
  $eksik | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
  exit 1
}
$publicSayisi = (Get-ChildItem "$build\public" -Recurse -File | Measure-Object).Count
Write-Host "public/ hazir: $publicSayisi dosya" -ForegroundColor Green

Write-Host "== 2) Build ==" -ForegroundColor Cyan
Push-Location $build
npx vite build
if ($LASTEXITCODE -ne 0) { Pop-Location; Write-Host "BUILD BASARISIZ" -ForegroundColor Red; exit 1 }

# --- Build sonrasi dist dogrulamasi ---
$distLogo = Join-Path $build 'dist\logo-text.png'
$distMascot = Join-Path $build 'dist\mascot-kalem.png'
if (-not (Test-Path $distLogo) -or -not (Test-Path $distMascot)) {
  Pop-Location
  Write-Host "DURDURULDU: dist icinde logo/mascot YOK — public kopyalanmamis!" -ForegroundColor Red
  exit 1
}
$distSayisi = (Get-ChildItem "$build\dist" -Recurse -File | Measure-Object).Count
Write-Host "dist hazir: $distSayisi dosya" -ForegroundColor Green

Write-Host "== 3) Cloudflare Pages deploy ==" -ForegroundColor Cyan
$env:CLOUDFLARE_API_TOKEN = (Get-Content -Raw "$kaynak\.cf-token").Trim()
$env:CLOUDFLARE_ACCOUNT_ID = 'f885d2d48c6825ca14a4dcbec74b07e8'
npx -y wrangler@latest pages deploy dist --project-name mubis-erp-web --branch main --commit-dirty=true
if ($LASTEXITCODE -ne 0) { Pop-Location; Write-Host "DEPLOY BASARISIZ" -ForegroundColor Red; exit 1 }
Pop-Location

Write-Host "== 4) Canli dogrulama ==" -ForegroundColor Cyan
Start-Sleep -Seconds 8
$hatali = @()
foreach ($d in @('logo.png','logo-text.png','logo-icon.png','mascot-kalem.png','mascot-avatar.png','favicon.svg','manifest.json')) {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Method Head "https://mubiserp.com/$d" -TimeoutSec 25
    if ($r.StatusCode -ne 200 -or $r.Headers.'Content-Type' -match 'text/html') { $hatali += "$d ($($r.StatusCode))" }
  } catch { $hatali += "$d (erisilemedi)" }
}
if ($hatali.Count -gt 0) {
  Write-Host "UYARI: canlida sorunlu dosyalar:" -ForegroundColor Yellow
  $hatali | ForEach-Object { Write-Host "  - $_" -ForegroundColor Yellow }
  exit 1
}
Write-Host "TAMAM: deploy basarili, tum logolar canlida." -ForegroundColor Green
