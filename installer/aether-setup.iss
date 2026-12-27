; Aether Agentic Studio — Windows Installer (Inno Setup)
; Defaults to C:\Program Files\Aether\ with Users Modify ACL so Aether runs non-elevated.

#define MyAppName "Aether Agentic Studio"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "sslogic"
#define MyAppURL "https://github.com/sslogic/aether-agent-"
#define MyAppExeName "Aether Studio.exe"

[Setup]
AppId={{8E9D4A1F-6C2B-4B7E-9A51-AETHERSTUDIO01}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
DefaultDirName={autopf}\Aether
DisableDirPage=no
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
OutputDir=..\release
OutputBaseFilename=Aether-Agentic-Studio-Setup-{#MyAppVersion}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=admin
UninstallDisplayIcon={app}\{#MyAppExeName}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Dirs]
Name: "{app}"; Permissions: users-modify
Name: "{app}\runtime"; Permissions: users-modify
Name: "{app}\data"; Permissions: users-modify
Name: "{app}\models"; Permissions: users-modify
Name: "{app}\outputs"; Permissions: users-modify
Name: "{app}\brainstorm"; Permissions: users-modify

[Files]
Source: "..\dist-electron\win-unpacked\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "setup-deps.ps1"; DestDir: "{app}\installer"; Flags: ignoreversion
Source: "export-before-uninstall.ps1"; DestDir: "{app}\installer"; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut"; GroupDescription: "Additional icons:"

[Run]
Filename: "powershell.exe"; Parameters: "-ExecutionPolicy Bypass -File ""{app}\installer\setup-deps.ps1"" -InstallDir ""{app}"" -SearchExisting {code:GetSearchExistingFlag} -DavFile ""{code:GetDavFilePath}"""; StatusMsg: "Setting up isolated runtime dependencies inside {app}..."; Flags: runhidden waituntilterminated
Filename: "{app}\{#MyAppExeName}"; Description: "Launch {#MyAppName}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{app}\runtime"
Type: filesandordirs; Name: "{app}\data"
Type: filesandordirs; Name: "{app}\outputs"
Type: filesandordirs; Name: "{app}\brainstorm"

[Code]
var
  DepsPage: TInputOptionWizardPage;
  DavPage: TInputFileWizardPage;

procedure InitializeWizard;
begin
  DepsPage := CreateInputOptionWizardPage(
    wpSelectDir,
    'Isolated Runtime Dependencies',
    'Aether needs Python for local image, video, and facial recognition engines.',
    'All dependencies are stored privately inside your Aether folder so uninstalling system software never breaks Aether, and uninstalling Aether removes everything cleanly.' + #13#10 + #13#10 +
    'May Aether search your PC for an existing Python installation to copy into the Aether folder?',
    True, False
  );
  DepsPage.Add('Yes — Search my PC for Python, copy what is found, and download only what is missing (Recommended)');
  DepsPage.Add('No — Do not search my PC; download an isolated Python runtime directly into the Aether folder');
  DepsPage.SelectedValueIndex := 0;

  DavPage := CreateInputFileWizardPage(
    DepsPage.ID,
    'Import Previous Setup Archive (Optional)',
    'Skip manual setup if you have an aetheragentData.dav file from a previous install.',
    'Select an existing aetheragentData.dav file below, or leave blank to use the First-Run Setup Wizard after install.'
  );
  DavPage.Add('Path to aetheragentData.dav (optional):', 'Aether Setup Archive (*.dav)|*.dav|All files (*.*)|*.*', '.dav');
  if FileExists(ExpandConstant('{userdocs}\aetheragentData.dav')) then
    DavPage.Values[0] := ExpandConstant('{userdocs}\aetheragentData.dav');
end;

function GetSearchExistingFlag(Param: String): String;
begin
  if DepsPage.SelectedValueIndex = 0 then
    Result := '$true'
  else
    Result := '$false';
end;

function GetDavFilePath(Param: String): String;
begin
  Result := DavPage.Values[0];
end;

function InitializeUninstall(): Boolean;
var
  ResultCode: Integer;
begin
  Result := True;
  if MsgBox('Would you like to save your Aether setup info to Documents\aetheragentData.dav before uninstalling?', mbConfirmation, MB_YESNO) = IDYES then
  begin
    Exec('powershell.exe',
      '-ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\installer\export-before-uninstall.ps1') + '" -InstallDir "' + ExpandConstant('{app}') + '"',
      '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  end;
end;
