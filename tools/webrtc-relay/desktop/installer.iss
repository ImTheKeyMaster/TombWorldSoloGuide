#define AppVersion "1.0.0"
#define AppName "Tomb World Camera Relay"
#define AppExe "TombWorldRelay.exe"
#ifndef BuildDir
  #define BuildDir "dist"
#endif
#ifndef InstallerDir
  #define InstallerDir "installer"
#endif

[Setup]
AppId={{5CE38332-100E-4A3C-A11B-3D39C93061AF}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=Tomb World Solo
AppPublisherURL=https://github.com/ImTheKeyMaster/TombWorldSoloGuide
AppSupportURL=https://github.com/ImTheKeyMaster/TombWorldSoloGuide/issues
AppUpdatesURL=https://github.com/ImTheKeyMaster/TombWorldSoloGuide/releases
DefaultDirName={localappdata}\Programs\TombWorldCameraRelay
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
WizardStyle=modern
SetupIconFile=relay.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
OutputDir={#InstallerDir}
OutputBaseFilename=TombWorldCameraRelay-Setup-{#AppVersion}
Compression=lzma2
SolidCompression=yes
AppMutex=Local\TombWorldCameraRelayDesktop
CloseApplications=yes
RestartApplications=no

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"
Name: "autostart"; Description: "Start minimized at Windows sign-in"; GroupDescription: "Startup:"; Flags: unchecked

[Files]
Source: "{#BuildDir}\TombWorldRelay\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "README.md"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\{#AppExe}"
Name: "{group}\Uninstall {#AppName}"; Filename: "{uninstallexe}"
Name: "{userdesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExe}"; Description: "Open {#AppName}"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{app}\{#AppExe}"; Parameters: "--remove-firewall"; Flags: waituntilterminated runhidden; RunOnceId: "RemoveDesktopRelayFirewall"

[Code]
const
  StartupKey = 'Software\Microsoft\Windows\CurrentVersion\Run';
  StartupName = 'TombWorldCameraRelay';

function InitializeSetup(): Boolean;
var
  LockPath: String;
  Stream: TFileStream;
begin
  Result := True;
  LockPath := ExpandConstant('{localappdata}\TombWorldWebRTC\relay.lock');
  if FileExists(LockPath) then begin
    { The old Python process holds this file open while it is running. }
    try
      Stream := TFileStream.Create(LockPath, fmOpenReadWrite or fmShareExclusive);
      Stream.Free;
    except
      SuppressibleMsgBox('Close the running Tomb World WebRTC relay (or quit the tray app), then run this installer again. Existing settings will be preserved.', mbInformation, MB_OK, IDOK);
      Result := False;
    end;
  end;
end;

procedure InitializeWizard();
var
  PreviousRun: String;
begin
  if FileExists(ExpandConstant('{userstartup}\Tomb World WebRTC Relay.lnk')) or
     RegQueryStringValue(HKCU, StartupKey, StartupName, PreviousRun) then
    WizardSelectTasks('desktopicon,autostart');
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then begin
    { Retire only the old shortcuts. Keep its Python environment as rollback,
      and never copy over or delete the user's relay-config.json. }
    DeleteFile(ExpandConstant('{userdesktop}\Tomb World WebRTC Relay.lnk'));
    DeleteFile(ExpandConstant('{userdesktop}\Tomb World WebRTC Setup.lnk'));
    DeleteFile(ExpandConstant('{userdesktop}\Tomb World WebRTC Pairing Code.lnk'));
    DeleteFile(ExpandConstant('{userstartup}\Tomb World WebRTC Relay.lnk'));
    if WizardIsTaskSelected('autostart') then
      RegWriteStringValue(HKCU, StartupKey, StartupName, '"' + ExpandConstant('{app}\{#AppExe}') + '" --minimized')
    else
      RegDeleteValue(HKCU, StartupKey, StartupName);
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  CurrentRun: String;
begin
  if CurUninstallStep = usUninstall then begin
    if RegQueryStringValue(HKCU, StartupKey, StartupName, CurrentRun) then
      if CompareText(CurrentRun, '"' + ExpandConstant('{app}\{#AppExe}') + '" --minimized') = 0 then
        RegDeleteValue(HKCU, StartupKey, StartupName);
  end;
  if (CurUninstallStep = usPostUninstall) and not UninstallSilent then begin
    if FileExists(ExpandConstant('{localappdata}\TombWorldWebRTC\relay-config.json')) then
      if SuppressibleMsgBox('Also remove the saved camera address and private pairing code? Choose No to keep these settings for a future installation.', mbConfirmation, MB_YESNO, IDNO) = IDYES then
        DeleteFile(ExpandConstant('{localappdata}\TombWorldWebRTC\relay-config.json'));
  end;
end;
