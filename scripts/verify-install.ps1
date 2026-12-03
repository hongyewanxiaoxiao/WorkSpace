# Run the shipped installer and uninstaller in a fresh directory of a Windows account with no existing installation.
param([string]$PreviousInstaller)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$release = (Resolve-Path -LiteralPath (Join-Path $root 'release')).Path
$package = Get-Content -LiteralPath (Join-Path $root 'package.json') -Encoding UTF8 -Raw | ConvertFrom-Json
$product = $package.build.productName
$setup = Join-Path $release ("setup\{0}-安装包-{1}-x64.exe" -f $product,$package.version)
$folder = Join-Path $release ('.verify-install-' + [Guid]::NewGuid().ToString('N'))
$exe = Join-Path $folder ($product + '.exe')
$desktop = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) ($product + '.lnk')
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) ($product + '.lnk')
foreach ($shortcut in @($desktop,$menu)) { if (Test-Path -LiteralPath $shortcut) { throw "Existing shortcut: $shortcut" } }
$uninstallRoots = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall','HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'
$installed = Get-ChildItem $uninstallRoots -ErrorAction SilentlyContinue | Get-ItemProperty | Where-Object { $_.DisplayName -eq $product }
if ($installed) { throw 'Use a Windows account without an existing Workbench installation.' }
$temp = New-Item -ItemType Directory -Path $folder
if ($temp.Parent.FullName -ne $release -or ($temp.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unexpected test directory' }
$sentinel=Join-Path $folder 'data\installation-verification.txt'
if ($PreviousInstaller) {
    $previous=Get-Item -LiteralPath $PreviousInstaller
    if ($previous.DirectoryName -ne (Join-Path $release 'setup') -or $previous.Extension -ne '.exe' -or $previous.FullName -eq $setup) { throw 'Use a previous Workbench installer from release/setup.' }
    $old=Start-Process -FilePath $previous.FullName -ArgumentList '/S',("/D="+$folder) -Wait -PassThru -WindowStyle Hidden
    if ($old.ExitCode -ne 0 -or !(Test-Path -LiteralPath $exe)) { throw 'Previous installation failed' }
    $oldVersion=(Get-Item -LiteralPath $exe).VersionInfo.FileVersion
    if ([version]$oldVersion -ge [version]($package.version+'.0')) { throw 'Expected an older native shell' }
    Set-Content -LiteralPath $sentinel -Value 'before-upgrade' -Encoding ASCII
}
$process = Start-Process -FilePath $setup -ArgumentList '/S',("/D="+$folder) -Wait -PassThru -WindowStyle Hidden
if ($process.ExitCode -ne 0 -or !(Test-Path -LiteralPath $exe)) { throw 'Installation failed' }
$uninstaller = @(Get-ChildItem -LiteralPath $folder -Filter '*.exe' -File | Where-Object FullName -ne $exe)
if ($uninstaller.Count -ne 1) { throw 'Missing uninstaller' }
$uninstallerPath = $uninstaller[0].FullName
try {
    if ($PreviousInstaller) {
        if ((Get-Content -LiteralPath $sentinel -Raw).Trim() -ne 'before-upgrade') { throw 'Upgrade did not preserve user data' }
        Write-Output "In-place upgrade from $oldVersion to $($package.version) preserved the existing data directory."
    }
    if ((Get-FileHash -LiteralPath $exe).Hash -ne (Get-FileHash -LiteralPath (Join-Path $release ('webview2-x64\'+$product+'.exe'))).Hash) { throw 'Installer payload differs from portable build' }
    $shell = New-Object -ComObject WScript.Shell
    foreach ($shortcut in @($desktop,$menu)) {
        if (!(Test-Path -LiteralPath $shortcut)) { throw "Missing shortcut: $shortcut" }
        $link = $shell.CreateShortcut($shortcut)
        if ($link.TargetPath -ne $exe -or ($link.IconLocation -and $link.IconLocation -ne ',0' -and $link.IconLocation -ne ($exe+',0'))) { throw "Shortcut target or icon mismatch: $shortcut" }
    }
    & node (Join-Path $PSScriptRoot 'verify-icons.js') $setup $exe $uninstallerPath (Join-Path $release ('legacy-electron\win-unpacked\'+$product+'.exe'))
    if ($LASTEXITCODE -ne 0) { throw 'Icon verification failed' }
    Set-Content -LiteralPath $sentinel -Value 'preserve' -Encoding ASCII
} finally {
    $removed=Start-Process -FilePath $uninstallerPath -ArgumentList '/S' -Wait -PassThru -WindowStyle Hidden
}
if ($removed.ExitCode -ne 0 -or (Test-Path -LiteralPath $exe) -or (Test-Path -LiteralPath $menu) -or (Test-Path -LiteralPath $desktop)) { throw 'Uninstallation or shortcut cleanup failed' }
if ((Get-Content -LiteralPath $sentinel -Raw).Trim() -ne 'preserve') { throw 'User data was not preserved' }
Remove-Item -LiteralPath $sentinel -Force
[IO.Directory]::Delete((Join-Path $folder 'data'))
[IO.Directory]::Delete($folder)
Write-Output '安装包、便携版、兼容版、卸载程序与两处快捷方式图标一致。卸载保留数据、移除快捷方式。'
