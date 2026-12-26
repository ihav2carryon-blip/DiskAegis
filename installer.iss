[Setup]
AppId={{E66E533F-11B4-4B78-A979-46788A96740B}
AppName=Sift (DiskAegis)
AppVersion=1.5.0
AppPublisher=Sift / DiskAegis Team
AppPublisherURL=https://github.com/ihav2carryon-blip/DiskAegis
AppSupportURL=https://github.com/ihav2carryon-blip/DiskAegis/issues
AppUpdatesURL=https://github.com/ihav2carryon-blip/DiskAegis/releases
DefaultDirName={autopf}\Sift
DisableProgramGroupPage=yes
OutputDir=dist
OutputBaseFilename=Sift-DiskAegis-Setup-1.5.0
SetupIconFile=public\images\sift.ico
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
ArchitecturesInstallIn64BitMode=x64
UninstallDisplayIcon={app}\Sift.exe

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "dist\Sift-win32-x64\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\Sift"; Filename: "{app}\Sift.exe"
Name: "{autodesktop}\Sift"; Filename: "{app}\Sift.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\Sift.exe"; Description: "{cm:LaunchProgram,Sift}"; Flags: nowait postinstall skipifsilent
