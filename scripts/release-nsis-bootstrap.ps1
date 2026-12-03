param([Parameter(Mandatory)][string]$Path)
$ErrorActionPreference='Stop'
$stage=Get-Item -LiteralPath (Split-Path -Parent $Path)
$release=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\release')).Path
if ($stage.Name -ne 'installer' -or $stage.Parent.Name -notmatch '^\.webview2-build-[a-f0-9]{32}$' -or $stage.Parent.Parent.FullName -ne $release -or
    (Split-Path -Leaf $Path) -ne 'workbench-setup-x64.exe') { throw 'Unexpected NSIS bootstrap target' }
# NSIS has just executed this temporary image to generate the uninstaller. Give the final image its own file record.
$bootstrap=Join-Path $stage.FullName 'uninstaller-bootstrap.bin'
$deadline=[DateTime]::UtcNow.AddSeconds(20)
while($true) {
    try { [IO.File]::Move($Path,$bootstrap); break }
    catch [IO.IOException] { if([DateTime]::UtcNow -ge $deadline){throw}; Start-Sleep -Milliseconds 120 }
    catch [UnauthorizedAccessException] { if([DateTime]::UtcNow -ge $deadline){throw}; Start-Sleep -Milliseconds 120 }
}
