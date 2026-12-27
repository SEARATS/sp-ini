#requires -Version 7.0
[CmdletBinding()]
param(
    [string]$Vsix,
    [string]$VSCodiumZip,
    [switch]$CheckOnly,
    [string]$OutputDirectory
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
if ($CheckOnly) { & "$PSScriptRoot/build-portable-editor.ps1" -CheckOnly; return }
if (!$OutputDirectory) { $OutputDirectory = "$root/dist/dev/WorkshopEditor" }
$out = (New-Item -ItemType Directory -Path $OutputDirectory -Force).FullName
if (Get-ChildItem -LiteralPath $out -Force | Select-Object -First 1) { throw "Use an empty Workshop output directory: $out" }
$hash = & "$PSScriptRoot/build-portable-editor.ps1" -Vsix $Vsix -VSCodiumZip $VSCodiumZip -OutputDirectory "$out/Editor"
dotnet build "$root/src/WorkshopEditor/WorkshopEditor.csproj" -c Release "-p:EditorSHA256=$hash" -p:DeployToGame=false
if ($LASTEXITCODE -ne 0) { throw 'Workshop editor build failed' }
Copy-Item -LiteralPath "$root/src/WorkshopEditor/bin/Release/SeaPower.WorkshopEditor.dll","$root/src/WorkshopEditor/_info.ini","$root/LICENSE" -Destination $out -Force
Write-Output "Workshop package staged at $out. VSCodium.exe SHA-256 $hash"
