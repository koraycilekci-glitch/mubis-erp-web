; MUBiS GIB Yardimci - Inno Setup 6 betigi
;
; Derleme (imzasiz, test):
;   ISCC.exe mubis-gib-yardimci.iss
;
; Derleme (imzali):
;   isetup\ISCC.exe /Ssigntool="C:\Program Files (x86)\Windows Kits\10\bin\10.0.22621.0\x64\signtool.exe" sign /sha1 <THUMBPRINT> /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 $f mubis-gib-yardimci.iss
;
; NOT: Yonetici izni ISTENMEZ (PrivilegesRequired=lowest) ve kurulum
;      %LOCALAPPDATA%\Programs altina yapilir; boylece uygulamanin kendi
;      kendini guncellemesi (yeni exe'yi kendi yoluna yazmasi) calisir.

#define UygulamaAdi "MUBiS GIB Yardimci"
#define UygulamaSurum "2.8.356"
#define Yayinci "Cilekci Bilgisayar Yazilim Hizmetleri"
#define ExeKaynak "..\dist\mubis-gib-yardimci.exe"

[Setup]
AppId={{8F3C1E22-7B4A-4C0B-9E1D-5A6F0B2C7D31}
AppName={#UygulamaAdi}
AppVersion={#UygulamaSurum}
AppPublisher={#Yayinci}
AppPublisherURL=https://mubiserp.com
DefaultDirName={localappdata}\Programs\MUBiS GIB Yardimci
DefaultGroupName={#UygulamaAdi}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=..\dist
OutputBaseFilename=MUBiS-GIB-Yardimci-Setup-{#UygulamaSurum}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayName={#UygulamaAdi}
CloseApplications=yes
RestartApplications=no
; Imza: ISCC komut satirinda /Ssigntool=... ile verilir.
; SignTool=signtool

[Languages]
Name: "turkce"; MessagesFile: "compiler:Languages\Turkish.isl"

[Tasks]
Name: "otomatikbaslat"; Description: "Bilgisayar acilinca MUBiS GIB Yardimci otomatik calissin"; GroupDescription: "Baslangic:"; Flags: checkedonce

[Files]
Source: "{#ExeKaynak}"; DestDir: "{app}"; DestName: "mubis-gib-yardimci.exe"; Flags: ignoreversion
Source: "..\dist\mubis-tray.png"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist
Source: "..\dist\luca-kisayol.ico"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist
Source: "..\dist\mubis-logo.png"; DestDir: "{app}"; Flags: ignoreversion skipifsourcedoesntexist
Source: "baslatma-gorevi.ps1"; DestDir: "{app}"; Flags: ignoreversion

[Dirs]
Name: "{app}"; Permissions: users-modify

[Icons]
Name: "{group}\{#UygulamaAdi} (Teshis)"; Filename: "{app}\mubis-gib-yardimci.exe"; Parameters: "--teshis"
Name: "{group}\Kaldir"; Filename: "{uninstallexe}"

[Run]
; MotW temizligi + otomatik baslatma gorevi
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command ""Get-ChildItem '{app}' -File | Unblock-File -ErrorAction SilentlyContinue; & '{app}\baslatma-gorevi.ps1' -Kur -ExeYol '{app}\mubis-gib-yardimci.exe'"""; Flags: runhidden waituntilterminated
; Servisi baslat
Filename: "{app}\mubis-gib-yardimci.exe"; Parameters: "--servis"; Flags: nowait postinstall skipifsilent shellexec

[UninstallRun]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command ""& '{app}\baslatma-gorevi.ps1' -Kaldir"""; Flags: runhidden waituntilterminated

[UninstallDelete]
Type: filesandordirs; Name: "{localappdata}\MUBiS GIB Yardimci"

[Code]
function InitializeSetup(): Boolean;
begin
  Result := True;
end;
