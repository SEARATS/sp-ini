[Setup]
AppId=SEARATS.SeaPowerINI
AppName=Sea Power INI
AppVersion={#Version}
AppPublisher=SEARATS
AppPublisherURL=https://github.com/SEARATS/sp-ini
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DefaultDirName={localappdata}\Programs\Sea Power INI
DisableProgramGroupPage=yes
DisableDirPage=yes
OutputBaseFilename=Sea-Power-INI-Setup-x64
SetupIconFile={#Editor}\resources\app\resources\win32\code.ico
UninstallDisplayIcon={app}\VSCodium.exe
WizardStyle=modern
Compression=lzma2/fast
SolidCompression=yes
CloseApplicationsFilter=VSCodium.exe
RestartApplications=no

[Files]
Source: "{#Editor}\*"; Excludes: "\data\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
; Seed the portable profile only on first use. Updates and uninstall leave it alone.
Source: "{#Editor}\data\user-data\User\settings.json"; DestDir: "{app}\data\user-data\User"; Flags: onlyifdoesntexist uninsneveruninstall

[Icons]
Name: "{userprograms}\Sea Power INI"; Filename: "{app}\VSCodium.exe"; WorkingDir: "{app}"

[Run]
Filename: "{app}\VSCodium.exe"; Description: "Open Sea Power INI"; Flags: nowait postinstall skipifsilent
