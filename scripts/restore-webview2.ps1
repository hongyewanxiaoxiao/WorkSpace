$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$vendor = Join-Path $root 'vendor\webview2'
$source = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $vendor 'source.json') | ConvertFrom-Json
$package = Join-Path ([IO.Path]::GetTempPath()) ("workbench-webview2-" + [guid]::NewGuid().ToString('N') + '.nupkg')
$entries = [ordered]@{
    'lib/net462/Microsoft.Web.WebView2.Core.dll' = 'Microsoft.Web.WebView2.Core.dll'
    'lib/net462/Microsoft.Web.WebView2.WinForms.dll' = 'Microsoft.Web.WebView2.WinForms.dll'
    'runtimes/win-x64/native/WebView2Loader.dll' = 'WebView2Loader.dll'
    'LICENSE.txt' = 'LICENSE.txt'
    'NOTICE.txt' = 'NOTICE.txt'
}
try {
    Invoke-WebRequest -UseBasicParsing -Uri $source.source -OutFile $package
    $digest = [Security.Cryptography.SHA256]::Create()
    $stream = [IO.File]::OpenRead($package)
    try { $hash = ([BitConverter]::ToString($digest.ComputeHash($stream))).Replace('-', '') }
    finally { $stream.Dispose(); $digest.Dispose() }
    if ($hash -ne $source.sha256) { throw 'Microsoft WebView2 SDK package SHA-256 mismatch.' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::OpenRead($package)
    try {
        foreach ($relative in $entries.Keys) {
            $entry = $archive.GetEntry($relative)
            if (!$entry) { throw "Missing SDK archive entry $relative." }
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $vendor $entries[$relative]), $true)
        }
    }
    finally { $archive.Dispose() }
}
finally { Remove-Item -LiteralPath $package -Force -ErrorAction SilentlyContinue }
