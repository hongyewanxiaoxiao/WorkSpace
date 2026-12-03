$ErrorActionPreference='Stop'
$root=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$output=Join-Path $root 'dist-electron\workbench-backup.exe'
& $compiler '/nologo' '/target:exe' '/platform:x64' '/langversion:5' '/codepage:65001' '/optimize+' "/out:$output" '/reference:System.IO.Compression.dll' '/reference:System.Web.Extensions.dll' (Join-Path $root 'windows\BackupArchive.cs') (Join-Path $root 'windows\WallpaperFiles.cs') (Join-Path $root 'scripts\ArchiveCli.cs')
if($LASTEXITCODE -ne 0){throw 'Cannot compile archive helper'}
