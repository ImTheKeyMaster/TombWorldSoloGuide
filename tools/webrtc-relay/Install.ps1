$ErrorActionPreference = 'Stop'
$Root = Join-Path $env:LOCALAPPDATA 'TombWorldWebRTC'
$Venv = Join-Path $Root 'venv'
$Runner = Join-Path $Venv 'Scripts\python.exe'
try {
    if (-not [Environment]::Is64BitOperatingSystem -or $env:PROCESSOR_ARCHITECTURE -eq 'ARM64') {
        throw 'This installer is designed for Windows 10/11 x64 (Intel or AMD).'
    }
    Write-Host 'Tomb World Solo WebRTC relay 10.2.9' -ForegroundColor Green
    Write-Host 'Close any old WebRTC relay window before updating. The original game address is unchanged.'
    if (Test-Path (Join-Path $Root 'relay.lock')) {
        try {
            $test = [IO.File]::Open((Join-Path $Root 'relay.lock'), 'Open', 'ReadWrite', 'None')
            $test.Dispose()
        } catch { throw 'Close the running relay before reinstalling.' }
    }
    if (-not (Test-Path $Runner)) {
        $Python = Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312\python.exe'
        if (-not (Test-Path $Python)) {
            $Launcher = Get-Command py.exe -ErrorAction SilentlyContinue
            if ($Launcher) {
                $candidate = & $Launcher.Source -3.12 -c 'import sys; print(sys.executable)' 2>$null
                if ($LASTEXITCODE -eq 0 -and $candidate -and (Test-Path $candidate)) { $Python = $candidate }
            }
        }
        if (-not (Test-Path $Python)) {
            if (-not (Get-Command winget.exe -ErrorAction SilentlyContinue)) {
                throw 'Install Python 3.12 x64 from python.org, then run INSTALL.cmd again.'
            }
            Write-Host 'Installing official Python 3.12 using Windows Package Manager...'
            & winget.exe install --id Python.Python.3.12 --exact --scope user --accept-source-agreements --accept-package-agreements
            if (-not (Test-Path $Python)) { throw 'Python 3.12 setup did not complete. Reopen INSTALL.cmd after installing Python.' }
        }
        New-Item -ItemType Directory -Path $Root -Force | Out-Null
        & $Python -m venv $Venv
        if ($LASTEXITCODE -ne 0) { throw 'Could not create the relay environment.' }
    }
    foreach ($file in @('relay.py','requirements.txt','START RELAY.cmd','SETUP CAMERA.cmd','TEST CAMERA.cmd','SHOW CODE.cmd','RESET CODE.cmd','ALLOW PRIVATE FIREWALL.cmd','Firewall.ps1','README.md')) {
        $source = Join-Path $PSScriptRoot $file
        $dest = Join-Path $Root $file
        if ([IO.Path]::GetFullPath($source) -ne [IO.Path]::GetFullPath($dest)) {
            Copy-Item -LiteralPath $source -Destination $dest -Force
        }
    }
    Write-Host 'Installing relay-only WebRTC dependencies...'
    & $Runner -m pip install --disable-pip-version-check --only-binary=:all: -r (Join-Path $Root 'requirements.txt')
    if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
    if (-not (Test-Path (Join-Path $Root 'relay-config.json'))) {
        & $Runner (Join-Path $Root 'relay.py') --configure
        if ($LASTEXITCODE -ne 0) { throw 'Camera configuration unsuccessful. Run INSTALL.cmd again.' }
    } else {
        # Migrate old configurations in place without resetting their pairing code or camera.
        & $Runner (Join-Path $Root 'relay.py') --show-code
        if ($LASTEXITCODE -ne 0) { throw 'Existing relay configuration could not be read. Check SETUP CAMERA.cmd.' }
    }
    $shell = New-Object -ComObject WScript.Shell
    $desktop = [Environment]::GetFolderPath('Desktop')
    foreach($entry in @(@('Tomb World WebRTC Relay','START RELAY.cmd'),@('Tomb World WebRTC Setup','SETUP CAMERA.cmd'),@('Tomb World WebRTC Pairing Code','SHOW CODE.cmd'))) {
        $link = $shell.CreateShortcut((Join-Path $desktop ($entry[0]+'.lnk')))
        $link.TargetPath = Join-Path $Root $entry[1]
        $link.WorkingDirectory = $Root
        $link.Save()
    }
    $startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'Tomb World WebRTC Relay.lnk'
    if ((Read-Host 'Start minimized automatically after Windows sign-in? [Y/n]') -notmatch '^[Nn]') {
        $link = $shell.CreateShortcut($startup)
        $link.TargetPath = Join-Path $Root 'START RELAY.cmd'
        $link.WorkingDirectory = $Root
        $link.WindowStyle = 7
        $link.Save()
    } elseif (Test-Path $startup) { Remove-Item -LiteralPath $startup }
    if ((Read-Host 'Allow relay UDP traffic from Private local subnet? Windows asks for administrator approval. [Y/n]') -notmatch '^[Nn]') {
        try {
            $args = '-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $Root 'Firewall.ps1') + '"'
            $proc = Start-Process powershell.exe -ArgumentList $args -Verb RunAs -Wait -PassThru
            if ($proc.ExitCode -ne 0) { Write-Warning 'Firewall setup failed; use ALLOW PRIVATE FIREWALL.cmd later.' }
        } catch { Write-Warning 'Firewall setup skipped. If pairing fails, use the firewall helper.' }
    }
    Write-Host 'Installed. Start the desktop relay and pair using its PC name and private code once in Tomb World Solo.' -ForegroundColor Green
    Start-Process -FilePath (Join-Path $Root 'START RELAY.cmd') -WorkingDirectory $Root
} catch {
    Write-Host ('INSTALL ERROR: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
