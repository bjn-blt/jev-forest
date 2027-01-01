param(
    [int]$BackendPort = 8000,
    [int]$FrontendPort = 3000,
    [switch]$NoBrowser
)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$pythonPath = Join-Path $projectRoot 'backend\.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $pythonPath)) { throw 'Install the backend dependencies first; see README.md.' }
if (-not (Test-Path -LiteralPath (Join-Path $projectRoot 'frontend\node_modules'))) { throw 'Run npm.cmd ci in frontend first.' }
function Find-FreePort([int]$preferred) {
    if ($preferred -lt 1024 -or $preferred -gt 65000) { throw 'Use a local port between 1024 and 65000.' }
    for ($candidate = $preferred; $candidate -lt $preferred + 30; $candidate++) {
        $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $candidate)
        try { $listener.Start(); return $candidate } catch { } finally { $listener.Stop() }
    }
    throw "No free port near $preferred."
}
function Stop-OwnedTree([int]$processIdentifier) {
    $children = Get-CimInstance Win32_Process -Filter "ParentProcessId=$processIdentifier" -ErrorAction SilentlyContinue
    foreach ($child in $children) { Stop-OwnedTree $child.ProcessId }
    Stop-Process -Id $processIdentifier -ErrorAction SilentlyContinue
}
$apiPort = Find-FreePort $BackendPort
$webPort = Find-FreePort $FrontendPort
if ($webPort -eq $apiPort) { $webPort = Find-FreePort ($webPort + 1) }
$webOrigin = "http://127.0.0.1:$webPort"
$apiOrigin = "http://127.0.0.1:$apiPort"
$logDirectory = Join-Path $projectRoot 'artifacts\dev'
New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$oldApiUrl = $env:NEXT_PUBLIC_API_URL
$oldOrigin = $env:JEV_FRONTEND_ORIGIN
$env:NEXT_PUBLIC_API_URL = "$apiOrigin/api"
$env:JEV_FRONTEND_ORIGIN = $webOrigin
$backendProcess = $null
$frontendProcess = $null
try {
    $backendProcess = Start-Process -FilePath $pythonPath -ArgumentList '-m','uvicorn','app.main:app','--host','127.0.0.1','--port',"$apiPort" -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput "$logDirectory\backend-$stamp.log" -RedirectStandardError "$logDirectory\backend-$stamp.err.log"
    $npmPath = (Get-Command npm.cmd).Source
    $frontendProcess = Start-Process -FilePath $npmPath -ArgumentList 'run','dev','--','--port',"$webPort" -WorkingDirectory (Join-Path $projectRoot 'frontend') -WindowStyle Hidden -PassThru -RedirectStandardOutput "$logDirectory\frontend-$stamp.log" -RedirectStandardError "$logDirectory\frontend-$stamp.err.log"
    $ready = $false
    for ($attempt = 0; $attempt -lt 90; $attempt++) {
        if ($backendProcess.HasExited -or $frontendProcess.HasExited) { throw "A service stopped. Inspect logs in $logDirectory" }
        try {
            $health = Invoke-RestMethod "$apiOrigin/api/health" -TimeoutSec 2
            $page = Invoke-WebRequest $webOrigin -TimeoutSec 3 -UseBasicParsing
            if ($health.service -eq 'jev-forest' -and $health.status -eq 'ok' -and $page.StatusCode -eq 200) { $ready = $true; break }
        } catch { Start-Sleep -Milliseconds 500 }
    }
    if (-not $ready) { throw "Services did not become ready. Inspect logs in $logDirectory" }
    Write-Host "Studio: $webOrigin"
    Write-Host "API:    $apiOrigin/docs"
    Write-Host 'Press Ctrl+C to stop both services. Existing applications were left running.'
    if (-not $NoBrowser) { Start-Process $webOrigin }
    while (-not $backendProcess.HasExited -and -not $frontendProcess.HasExited) { Start-Sleep -Seconds 1 }
    throw "A service exited unexpectedly. Inspect logs in $logDirectory"
} finally {
    if ($frontendProcess) { Stop-OwnedTree $frontendProcess.Id }
    if ($backendProcess) { Stop-OwnedTree $backendProcess.Id }
    $env:NEXT_PUBLIC_API_URL = $oldApiUrl
    $env:JEV_FRONTEND_ORIGIN = $oldOrigin
}
