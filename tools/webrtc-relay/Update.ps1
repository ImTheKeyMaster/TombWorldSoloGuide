param([switch]$NoLaunch)
$ErrorActionPreference = 'Stop'
$Root = Join-Path $env:LOCALAPPDATA 'TombWorldWebRTC'
$Runner = Join-Path $Root 'venv\Scripts\python.exe'
$Config = Join-Path $Root 'relay-config.json'
$Installed = Join-Path $Root 'relay.py'
$Source = Join-Path $PSScriptRoot 'relay.py'
$Lock = $null
try {
    if (-not (Test-Path $Runner) -or -not (Test-Path $Config) -or -not (Test-Path $Installed)) {
        throw 'Existing relay installation not found. Extract the complete package and run INSTALL.cmd instead.'
    }
    try {
        $Lock = [IO.File]::Open((Join-Path $Root 'relay.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    } catch { throw 'Close the running relay window, then run UPDATE RELAY.cmd again.' }
    # Validate before writing anything. No dependency or configuration changes.
    & $Runner -m py_compile $Source
    if ($LASTEXITCODE -ne 0) { throw 'Invalid relay program; no changes were made.' }
    & $Runner -c 'import aiortc, websockets, cryptography'
    if ($LASTEXITCODE -ne 0) { throw 'Relay validation failed; use INSTALL.cmd to repair the installation.' }
    if ((Get-FileHash -LiteralPath $Source).Hash -ne (Get-FileHash -LiteralPath $Installed).Hash) {
        $Backup = Join-Path $Root 'relay.py.previous'
        Copy-Item -LiteralPath $Installed -Destination $Backup -Force
        try {
            Copy-Item -LiteralPath $Source -Destination $Installed -Force
            if ((Get-FileHash -LiteralPath $Source).Hash -ne (Get-FileHash -LiteralPath $Installed).Hash) {
                throw 'File verification failed.'
            }
        } catch {
            Copy-Item -LiteralPath $Backup -Destination $Installed -Force
            throw
        }
    }
    Write-Host 'Relay 10.2.9 updated. Camera and pairing settings preserved.' -ForegroundColor Green
} catch {
    Write-Host ('UPDATE ERROR: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
} finally {
    if ($Lock) { $Lock.Dispose() }
}
if (-not $NoLaunch) {
    Start-Process -FilePath (Join-Path $Root 'START RELAY.cmd') -WorkingDirectory $Root
}
