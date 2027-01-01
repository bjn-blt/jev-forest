param([string]$Executable)
$ErrorActionPreference = 'Stop'
if (-not $Executable) {
    $projectRoot = Split-Path -Parent $PSScriptRoot
    $packagePath = Join-Path $projectRoot 'desktop\package.json'
    $version = (Get-Content -Raw -LiteralPath $packagePath | ConvertFrom-Json).version
    $Executable = Join-Path $projectRoot "artifacts\desktop\Jev-Forest-$version-Windows-x64.exe"
}
$applicationPath = (Resolve-Path -LiteralPath $Executable).Path
if ([IO.Path]::GetExtension($applicationPath) -ne '.exe') { throw 'Select the built Windows executable.' }
$shortcutShell = New-Object -ComObject WScript.Shell
foreach ($folder in @([Environment]::GetFolderPath('DesktopDirectory'), [Environment]::GetFolderPath('Programs'))) {
    if (-not $folder) { continue }
    New-Item -ItemType Directory -Path $folder -Force | Out-Null
    $shortcutPath = Join-Path $folder 'Jev Forest.lnk'
    if (Test-Path -LiteralPath $shortcutPath) {
        $existing = $shortcutShell.CreateShortcut($shortcutPath)
        if ($existing.TargetPath -ne $applicationPath) { $shortcutPath = Join-Path $folder 'Jev Forest (local).lnk' }
    }
    $shortcut = $shortcutShell.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $applicationPath
    $shortcut.WorkingDirectory = Split-Path -Parent $applicationPath
    $shortcut.IconLocation = "$applicationPath,0"
    $shortcut.Description = 'Jev Forest decision studio — standalone local application'
    $shortcut.Save()
    Write-Output $shortcutPath
}
