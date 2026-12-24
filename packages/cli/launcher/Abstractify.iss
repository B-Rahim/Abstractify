; The Windows installer (ADR-0038). Built by scripts/installer.mjs, which passes
; Version, Numbers (the version as 1.2.3), Programs (the folder of both programs) and Out.

[Setup]
; Never change the AppId: Windows knows by it that a newer version replaces this one.
AppId={{6E0B7C1C-3B0E-4B52-9C55-2E8F0B6B7A41}
AppName=Abstractify
AppVersion={#Version}
AppVerName=Abstractify {#Version}
AppPublisher=Abstractify
AppPublisherURL=https://github.com/B-Rahim/Abstractify
VersionInfoVersion={#Numbers}
; For this user only, so Windows asks for no administrator.
PrivilegesRequired=lowest
DefaultDirName={autopf}\Abstractify
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
ChangesEnvironment=yes
ChangesAssociations=yes
; A running Abstractify has no window Windows could close: see StopRunning.
CloseApplications=no
WizardStyle=modern
WizardSmallImageFile=Abstractify.png
SetupIconFile=Abstractify.ico
UninstallDisplayIcon={app}\Abstractify.exe
UninstallDisplayName=Abstractify
Compression=lzma2
SolidCompression=yes
OutputDir={#Out}
OutputBaseFilename=Abstractify-Setup

[Tasks]
Name: folder; Description: "Add ""Open with Abstractify"" to the right-click menu of folders"
Name: path; Description: "Add the ""abstract"" command to the terminal"
Name: desktop; Description: "Create a desktop shortcut"; Flags: unchecked

[Files]
Source: "{#Programs}\Abstractify.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Programs}\abstract.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Abstractify"; Filename: "{app}\Abstractify.exe"
Name: "{autodesktop}\Abstractify"; Filename: "{app}\Abstractify.exe"; Tasks: desktop

[Registry]
; On a folder, and on the empty space inside an open one.
Root: HKCU; Subkey: "Software\Classes\Directory\shell\Abstractify"; ValueType: string; ValueData: "Open with Abstractify"; Flags: uninsdeletekey; Tasks: folder
Root: HKCU; Subkey: "Software\Classes\Directory\shell\Abstractify"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\Abstractify.exe"; Tasks: folder
Root: HKCU; Subkey: "Software\Classes\Directory\shell\Abstractify\command"; ValueType: string; ValueData: """{app}\Abstractify.exe"" ""%V"""; Tasks: folder
Root: HKCU; Subkey: "Software\Classes\Directory\Background\shell\Abstractify"; ValueType: string; ValueData: "Open with Abstractify"; Flags: uninsdeletekey; Tasks: folder
Root: HKCU; Subkey: "Software\Classes\Directory\Background\shell\Abstractify"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\Abstractify.exe"; Tasks: folder
Root: HKCU; Subkey: "Software\Classes\Directory\Background\shell\Abstractify\command"; ValueType: string; ValueData: """{app}\Abstractify.exe"" ""%V"""; Tasks: folder

[Run]
Filename: "{app}\Abstractify.exe"; Description: "Open Abstractify"; Flags: postinstall nowait skipifsilent

[Code]
{ The user's PATH without our folder; everything else stays exactly as it was. }
function PathWithout(Path, Folder: String): String;
var
  Entry: String;
  At: Integer;
  First: Boolean;
begin
  Result := '';
  First := True;
  repeat
    At := Pos(';', Path);
    if At = 0 then
      Entry := Path
    else
    begin
      Entry := Copy(Path, 1, At - 1);
      Delete(Path, 1, At);
    end;
    if CompareText(RemoveBackslashUnlessRoot(Entry), Folder) <> 0 then
    begin
      if not First then Result := Result + ';';
      Result := Result + Entry;
      First := False;
    end;
  until At = 0;
end;

{ The PATH with our folder at its end. A PATH that ends with a semicolon still
  does, so that PathWithout gives back exactly the one before. }
function PathWith(Path, Folder: String): String;
begin
  if Path = '' then
    Result := Folder
  else if Path[Length(Path)] = ';' then
    Result := Path + Folder + ';'
  else
    Result := Path + ';' + Folder;
end;

procedure SetOnPath(Wanted: Boolean);
var
  Before, After, Folder: String;
begin
  Folder := RemoveBackslashUnlessRoot(ExpandConstant('{app}'));
  if not RegQueryStringValue(HKCU, 'Environment', 'Path', Before) then
  begin
    { There but unreadable: better no command than a lost PATH. }
    if RegValueExists(HKCU, 'Environment', 'Path') then exit;
    Before := '';
  end;
  After := PathWithout(Before, Folder);
  if Wanted then
  begin
    { Already there: keep its place. }
    if After <> Before then exit;
    After := PathWith(After, Folder);
  end;
  if After <> Before then
    RegWriteExpandStringValue(HKCU, 'Environment', 'Path', After);
end;

{ Counts the running programs of the installed folder, and stops them if asked.
  Copies started from elsewhere are left alone. }
function Running(Stop: Boolean): Integer;
var
  Locator, Service, Found: Variant;
  Folder: String;
  I: Integer;
begin
  Result := 0;
  Folder := ExpandConstant('{app}');
  StringChangeEx(Folder, '\', '\\', True);
  StringChangeEx(Folder, '''', '\''', True);
  try
    Locator := CreateOleObject('WbemScripting.SWbemLocator');
    Service := Locator.ConnectServer('.', 'root\cimv2');
    { The icon's program first: it reports it when the other one fails. }
    Found := Service.ExecQuery('SELECT * FROM Win32_Process WHERE ExecutablePath = ''' + Folder + '\\Abstractify.exe'' OR ExecutablePath = ''' + Folder + '\\abstract.exe''');
    Result := Found.Count;
    if Stop then
      for I := 0 to Result - 1 do
        Found.ItemIndex(I).Terminate(0);
  except
    Log('Could not look for a running Abstractify: ' + GetExceptionMessage);
  end;
end;

{ Its files can't be replaced or removed while it runs. False: the user said no. }
function StopRunning(): Boolean;
var
  Tries: Integer;
begin
  Result := True;
  if Running(False) = 0 then exit;
  Result := SuppressibleMsgBox('Abstractify is still running. Close it and continue?' + #13#10#13#10 +
    'Your projects are saved as you work.', mbConfirmation, MB_YESNO, IDYES) = IDYES;
  if not Result then exit;
  Running(True);
  Tries := 0;
  while (Running(False) > 0) and (Tries < 20) do
  begin
    Sleep(250);
    Tries := Tries + 1;
  end;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if not StopRunning() then
    Result := 'Abstractify is still running. Close its browser tabs, or go back and choose Install again.';
end;

procedure CurStepChanged(Step: TSetupStep);
begin
  if Step = ssPostInstall then
  begin
    SetOnPath(WizardIsTaskSelected('path'));
    { A choice taken back when installing again. }
    if not WizardIsTaskSelected('folder') then
    begin
      RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Classes\Directory\shell\Abstractify');
      RegDeleteKeyIncludingSubkeys(HKCU, 'Software\Classes\Directory\Background\shell\Abstractify');
    end;
    if not WizardIsTaskSelected('desktop') then
      DeleteFile(ExpandConstant('{autodesktop}\Abstractify.lnk'));
  end;
end;

function InitializeUninstall(): Boolean;
begin
  Result := StopRunning();
end;

procedure CurUninstallStepChanged(Step: TUninstallStep);
begin
  if Step = usUninstall then SetOnPath(False);
end;
