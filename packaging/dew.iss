; Makes Dew-Setup.exe with Inno Setup. Installs for the current user only, so it never asks for an administrator.
#ifndef Version
  #define Version "1.0"
#endif

[Setup]
AppId={{6B7C2E0A-3D54-4E0B-9A57-2F1D8C4E7D31}
AppName=Dew
AppVersion={#Version}
AppVerName=Dew {#Version}
AppPublisher=Dew contributors
DefaultDirName={localappdata}\Programs\Dew
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir=..
OutputBaseFilename=Dew-Setup
SetupIconFile=..\engine\dew.ico
UninstallDisplayIcon={app}\Dew.exe
UninstallDisplayName=Dew
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
CloseApplications=yes

[Tasks]
Name: desktop; Description: "Put Dew on the desktop too"; Flags: unchecked

[InstallDelete]
; Leaves nothing behind from an older version
Type: filesandordirs; Name: "{app}\ui"
Type: filesandordirs; Name: "{app}\tools"

[Files]
Source: "..\out\Dew\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{autoprograms}\Dew"; Filename: "{app}\Dew.exe"; WorkingDir: "{app}"
Name: "{autodesktop}\Dew"; Filename: "{app}\Dew.exe"; WorkingDir: "{app}"; Tasks: desktop

[Run]
Filename: "{app}\Dew.exe"; Description: "Open Dew"; Flags: nowait postinstall skipifsilent
