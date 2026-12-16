$ErrorActionPreference = 'Stop'
try {
    $python = Join-Path $PSScriptRoot 'venv\Scripts\python.exe'
    if (-not (Test-Path $python)) { throw 'Install the relay first.' }
    $base = (& $python -c 'import sys; print(sys._base_executable)').Trim()
    $programs = @($python,$base) | Select-Object -Unique
    foreach ($program in $programs) {
        if (-not (Test-Path $program)) { throw 'Python executable not found.' }
        $name = 'TombWorldWebRTC-' + [IO.Path]::GetFileName((Split-Path -Parent $program))
        Get-NetFirewallRule -Name $name -ErrorAction SilentlyContinue | Remove-NetFirewallRule
        New-NetFirewallRule -Name $name -DisplayName 'Tomb World WebRTC private LAN UDP' -Direction Inbound -Action Allow -Profile Private -Protocol UDP -RemoteAddress LocalSubnet -Program $program | Out-Null
    }
    Write-Host 'Private local subnet UDP enabled. No internet-facing port or public profile rule was added.'
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
}
