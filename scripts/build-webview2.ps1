param([switch]$Installer)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
Set-Location -LiteralPath $root

$package = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $root 'package.json') | ConvertFrom-Json
$releaseDirectory = New-Item -ItemType Directory -Path (Join-Path $root 'release') -Force
if ($releaseDirectory.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Invalid release directory.' }
$release = $releaseDirectory.FullName
$vendor = Join-Path $root 'vendor\webview2'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$product = [string]$package.build.productName
$name = $product + '.exe'
if ($package.version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a three-part release version.' }
if (!(Test-Path -LiteralPath $compiler -PathType Leaf)) { throw 'The x64 .NET Framework compiler is required.' }

$sdk = [ordered]@{
    'Microsoft.Web.WebView2.Core.dll' = '88A3B62F45225A811CDB85DF6DFD95C2BFF9A0E43E3B04F813B125EACA56CC9F'
    'Microsoft.Web.WebView2.WinForms.dll' = '29FC954C3FDE1749817D158F3DD5EBE9EFD3B3CE9708D86092FB1E9F023A1CB0'
    'WebView2Loader.dll' = '462B36FD1BE6CA9F7563466A89E57C41EF4A4DEF3E0A84FA885D203AEA4A3AAF'
}
foreach ($file in $sdk.Keys) {
    $dependency = Join-Path $vendor $file
    if (!(Test-Path -LiteralPath $dependency -PathType Leaf)) {
        throw "Invalid WebView2 SDK file $file. Run scripts/restore-webview2.ps1 to restore the verified SDK."
    }
    $digest = [Security.Cryptography.SHA256]::Create()
    $stream = [IO.File]::OpenRead($dependency)
    try { $hash = ([BitConverter]::ToString($digest.ComputeHash($stream))).Replace('-', '') }
    finally { $stream.Dispose(); $digest.Dispose() }
    if ($hash -ne $sdk[$file]) { throw "WebView2 SDK SHA-256 mismatch for $file." }
}

$stage = (New-Item -ItemType Directory -Path (Join-Path $release ('.webview2-build-' + [Guid]::NewGuid().ToString('N')))).FullName
try {
    $payload = (New-Item -ItemType Directory -Path (Join-Path $stage 'payload')).FullName
    $resourceSource = Join-Path $root 'dist'
    $resourcePath = Join-Path $payload 'resources'
    if (!(Test-Path -LiteralPath (Join-Path $resourceSource 'index.html') -PathType Leaf)) {
        throw 'Build the renderer before running the Windows build.'
    }
    Copy-Item -LiteralPath $resourceSource -Destination $resourcePath -Recurse
    foreach ($file in $sdk.Keys) {
        Copy-Item -LiteralPath (Join-Path $vendor $file) -Destination $payload
    }
    foreach ($notice in @('LICENSE.txt', 'NOTICE.txt')) {
        Copy-Item -LiteralPath (Join-Path $vendor $notice) -Destination (Join-Path $resourcePath ('WebView2-' + $notice))
    }
    $hostSources = @(Get-ChildItem -LiteralPath (Join-Path $root 'windows') -Filter '*.cs' -File | ForEach-Object FullName)
    $versionSource = Join-Path $stage 'Version.cs'
    $version = "$($package.version).0"
    Set-Content -LiteralPath $versionSource -Encoding UTF8 -Value @"
[assembly: System.Runtime.Versioning.TargetFramework(".NETFramework,Version=v4.8")]
[assembly: System.Reflection.AssemblyVersion("$version")]
[assembly: System.Reflection.AssemblyFileVersion("$version")]
"@
    $executable = Join-Path $payload $name
    $iconPath = Join-Path $root 'build\icon.ico'
    $manifest = Join-Path $root 'windows\app.manifest'
    $compilerOptions = @(
        '/nologo', '/target:winexe', '/platform:x64', '/langversion:5', '/codepage:65001', '/optimize+',
        "/out:$executable", "/win32icon:$iconPath", "/win32manifest:$manifest", '/reference:System.Drawing.dll',
        '/reference:System.IO.Compression.dll', '/reference:System.Windows.Forms.dll', '/reference:System.Web.Extensions.dll',
        "/reference:$(Join-Path $vendor 'Microsoft.Web.WebView2.Core.dll')",
        "/reference:$(Join-Path $vendor 'Microsoft.Web.WebView2.WinForms.dll')"
    )
    & $compiler @compilerOptions @hostSources $versionSource
    if ($LASTEXITCODE -ne 0) { throw "The Windows host compile failed ($LASTEXITCODE)." }
    Copy-Item -LiteralPath (Join-Path $root 'windows\app.config') -Destination ($executable + '.config')

    if ($Installer) {
        $builder = Join-Path $root 'node_modules\.bin\electron-builder.cmd'
        $installerBuild = Join-Path $stage 'installer'
        $previousBootstrap = $env:WORKBENCH_NSIS_INTERMEDIATE
        try {
            $env:WORKBENCH_NSIS_INTERMEDIATE = Join-Path $installerBuild 'workbench-setup-x64.exe'
            & $builder --prepackaged "$payload" --win nsis --x64 --publish never "--config.directories.output=$installerBuild" "--config.nsis.artifactName=workbench-setup-x64.exe"
            if ($LASTEXITCODE -ne 0) { throw "The Windows installer build failed ($LASTEXITCODE)." }
        } finally { $env:WORKBENCH_NSIS_INTERMEDIATE = $previousBootstrap }
        $installers = @(Get-ChildItem -LiteralPath $installerBuild -Filter '*.exe' -File)
        if ($installers.Count -ne 1) { throw 'Expected one Windows installer.' }
        $setupDirectory = New-Item -ItemType Directory -Path (Join-Path $release 'setup') -Force
        if ($setupDirectory.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Invalid installer directory.' }
        $installerPath = Join-Path $setupDirectory.FullName ($product + '-安装包-' + $package.version + '-x64.exe')
        Copy-Item -LiteralPath $installers[0].FullName -Destination $installerPath -Force
        Write-Output "Windows installer $installerPath"
    }
    # Publish the same compiled payload used by the installer. The data folder belongs to the user.
    $outputDirectory = New-Item -ItemType Directory -Path (Join-Path $release 'webview2-x64') -Force
    if ($outputDirectory.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Invalid Windows output directory.' }
    $out = $outputDirectory.FullName
    $oldExe = Join-Path $out $name
    if (Test-Path -LiteralPath $oldExe -PathType Leaf) {
        $check = [IO.File]::Open($oldExe, [IO.FileMode]::Open, [IO.FileAccess]::Write, [IO.FileShare]::ReadWrite)
        $check.Dispose()
    }
    $oldResources = Join-Path $out 'resources'
    if (Test-Path -LiteralPath $oldResources) {
        $existing = Get-Item -LiteralPath $oldResources -Force
        if ($existing.FullName -ne $oldResources -or ($existing.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Unexpected resource directory $oldResources."
        }
        Remove-Item -LiteralPath $existing.FullName -Recurse -Force
    }
    Get-ChildItem -LiteralPath $payload | Copy-Item -Destination $out -Recurse -Force
    Write-Output "Windows executable $oldExe"
}
finally {
    $stageItem = Get-Item -LiteralPath $stage -ErrorAction SilentlyContinue
    if ($stageItem -and $stageItem.Parent.FullName -eq $release -and
        $stageItem.Name -match '^\.webview2-build-[0-9a-f]{32}$' -and
        !($stageItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Remove-Item -LiteralPath $stageItem.FullName -Recurse -Force
    }
}
