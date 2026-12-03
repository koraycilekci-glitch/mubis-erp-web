# GIB Yardimci - otomatik baslatma gorevi (Windows Gorev Zamanlayici)
# Kullanim:
#   -Kur    -ExeYol "C:\...\mubis-gib-yardimci.exe"
#   -Durum
#   -Kaldir
param(
  [switch]$Kur,
  [switch]$Kaldir,
  [switch]$Durum,
  [string]$ExeYol = "",
  [string]$GorevAdi = "MUBiS GIB Yardimci"
)

$ErrorActionPreference = 'Stop'
$veriKlasoru = Join-Path $env:LOCALAPPDATA 'MUBiS GIB Yardimci'
$vbsYolu = Join-Path $veriKlasoru 'mubis-gib-baslat.vbs'

function GorevDurumu {
  $g = Get-ScheduledTask -TaskName $GorevAdi -ErrorAction SilentlyContinue
  if (-not $g) { Write-Output "YOK"; return }
  $i = Get-ScheduledTaskInfo -TaskName $GorevAdi -ErrorAction SilentlyContinue
  Write-Output ("VAR | State={0} | SonSonuc={1} | SonCalisma={2}" -f $g.State, $i.LastTaskResult, $i.LastRunTime)
}

function GorevKaldir {
  $g = Get-ScheduledTask -TaskName $GorevAdi -ErrorAction SilentlyContinue
  if ($g) {
    Unregister-ScheduledTask -TaskName $GorevAdi -Confirm:$false
    Write-Output "Gorev silindi: $GorevAdi"
  } else {
    Write-Output "Gorev zaten yok: $GorevAdi"
  }
  # eski Baslangic klasoru kayitlarini da temizle
  foreach ($p in @(
    (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\MUBiS GIB Yardimci.vbs'),
    (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\MUBiS GIB Yardimci.bat')
  )) {
    if (Test-Path $p) { Remove-Item $p -Force -ErrorAction SilentlyContinue; Write-Output "Eski kayit silindi: $p" }
  }
}

function GorevKur {
  param([string]$HedefExe)
  if (-not $HedefExe -or -not (Test-Path $HedefExe)) { throw "Exe bulunamadi: $HedefExe" }
  $HedefExe = (Resolve-Path $HedefExe).Path
  New-Item -ItemType Directory -Path $veriKlasoru -Force | Out-Null

  # 1) Gizli baslatici (konsol penceresi cikmasin)
  $vbs = @(
    "' MUBiS GIB Yardimci - oturum acilinca gizli baslatir",
    "Dim sh",
    'Set sh = CreateObject("Wscript.Shell")',
    ('sh.Run """' + $HedefExe + '"" --servis", 0, False'),
    ""
  ) -join "`r`n"
  Set-Content -Path $vbsYolu -Value $vbs -Encoding ASCII

  # 2) MotW temizligi (indirilen zip'ten cikan dosyalar icin)
  Get-ChildItem (Split-Path $HedefExe) -File -ErrorAction SilentlyContinue | ForEach-Object {
    try { Unblock-File -LiteralPath $_.FullName -ErrorAction Stop } catch { }
  }
  try { Unblock-File -LiteralPath $HedefExe -ErrorAction Stop } catch { }

  # 3) Gorev tanimi: gizli, en az yetki, oturum acilinca + 10 dk tekrar
  $kullanici = "$env:USERDOMAIN\$env:USERNAME"
  $xml = @"
<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>MUBiS GIB Yardimci - oturum acilinca gizli baslar; cokerse yeniden denenir.</Description>
    <URI>\$GorevAdi</URI>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <UserId>$kullanici</UserId>
      <Repetition><Interval>PT10M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>
    </LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>$kullanici</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>true</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>6</Priority>
    <RestartOnFailure><Interval>PT1M</Interval><Count>3</Count></RestartOnFailure>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>wscript.exe</Command>
      <Arguments>//B //Nologo "$vbsYolu"</Arguments>
    </Exec>
  </Actions>
</Task>
"@
  Register-ScheduledTask -TaskName $GorevAdi -Xml $xml -Force | Out-Null

  # 4) Eski Baslangic kayitlarini kaldir (cift baslatma olmasin)
  foreach ($p in @(
    (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\MUBiS GIB Yardimci.vbs'),
    (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup\MUBiS GIB Yardimci.bat')
  )) {
    if (Test-Path $p) { Remove-Item $p -Force -ErrorAction SilentlyContinue }
  }

  Write-Output "Gorev kuruldu: $GorevAdi -> $HedefExe"
}

if ($Kaldir) { GorevKaldir }
elseif ($Durum) { GorevDurumu }
else {
  if (-not $ExeYol) {
    $aday = Join-Path $PSScriptRoot '..\dist\mubis-gib-yardimci.exe'
    if (Test-Path $aday) { $ExeYol = $aday } else { throw "-ExeYol verilmedi ve varsayilan exe bulunamadi." }
  }
  GorevKur -HedefExe $ExeYol
  GorevDurumu
}
