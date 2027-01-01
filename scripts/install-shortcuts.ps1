param([string]$Executable)
$ErrorActionPreference = 'Stop'
if (-not $Executable) {
    $Executable = Join-Path (Split-Path -Parent $PSScriptRoot) 'artifacts\desktop\Jev-Forest-0.1.0-Windows-x64.exe'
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
