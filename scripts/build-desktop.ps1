param([switch]$SkipInstall)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$desktopRoot = Join-Path $projectRoot 'desktop'
$pythonExe = Join-Path $projectRoot 'backend\.venv\Scripts\python.exe'
function Invoke-Checked {
    param([string]$Command, [string[]]$Arguments)
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Command failed with exit code $LASTEXITCODE" }
}
if (-not (Test-Path -LiteralPath $pythonExe)) { throw 'Install backend dependencies first; see README.md.' }
Push-Location $projectRoot
$previousDesktopBuild = $env:JEV_DESKTOP_BUILD
try {
    if (-not $SkipInstall) {
        Invoke-Checked $pythonExe @('-m', 'pip', 'install', '-r', 'desktop/requirements-build.txt')
        Push-Location (Join-Path $projectRoot 'frontend')
        try { Invoke-Checked 'npm.cmd' @('ci', '--no-audit', '--no-fund') } finally { Pop-Location }
        Push-Location $desktopRoot
        try {
            Invoke-Checked 'npm.cmd' @('ci', '--no-audit', '--no-fund')
            # Explicitly run the trusted pinned Electron download hook if npm suppresses install scripts.
            if (-not (Test-Path 'node_modules/electron/dist/electron.exe')) {
                Invoke-Checked 'node' @('node_modules/electron/install.js')
            }
        } finally { Pop-Location }
    }
    $env:JEV_DESKTOP_BUILD = '1'
    Push-Location (Join-Path $projectRoot 'frontend')
    try { Invoke-Checked 'npm.cmd' @('run', 'build') } finally { Pop-Location }
    # Icons are checked in so packaging does not need image-processing dependencies.
    Invoke-Checked $pythonExe @('desktop/collect_licenses.py')
    Invoke-Checked $pythonExe @('-m', 'PyInstaller', '--noconfirm', '--clean',
        '--distpath', 'desktop/build/backend', '--workpath', 'desktop/build/pyinstaller', 'desktop/backend.spec')
    Invoke-Checked 'node' @('desktop/frozen-smoke.cjs')
    Push-Location $desktopRoot
    try {
        Invoke-Checked 'npm.cmd' @('test')
        Invoke-Checked 'npm.cmd' @('run', 'package')
    } finally { Pop-Location }
    $version = (Get-Content -Raw -LiteralPath 'desktop/package.json' | ConvertFrom-Json).version
    $package = Get-Item -LiteralPath "artifacts/desktop/Jev-Forest-$version-Windows-x64.exe"
    $digest = (Get-FileHash -LiteralPath $package.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    "$digest  $($package.Name)" | Set-Content -LiteralPath 'artifacts/desktop/SHA256SUMS.txt' -Encoding ascii
    $package | Select-Object FullName, Length
} finally {
    $env:JEV_DESKTOP_BUILD = $previousDesktopBuild
    Pop-Location
}
