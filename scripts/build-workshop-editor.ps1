#requires -Version 7.0
[CmdletBinding()]
param(
    [string]$Vsix,
    [string]$VSCodiumZip,
    [string]$OutputDirectory
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$version = (Get-Content "$root/package.json" -Raw | ConvertFrom-Json).version
if (!$Vsix) { $Vsix = "$root/seapower-ini-$version.vsix" }
if (!$OutputDirectory) { $OutputDirectory = "$root/dist/dev/WorkshopEditor" }
$out = (New-Item -ItemType Directory -Path $OutputDirectory -Force).FullName
$themeVersion = (Get-Content "$root/sp-theme/package.json" -Raw | ConvertFrom-Json).version
& "$root/node_modules/.bin/tsx.cmd" "$root/scripts/package-sp-theme.ts"
if ($LASTEXITCODE) { throw 'SP Theme packaging failed' }
$bundle = @{
    Extensions = @(
        @{ Id = 'searats.seapower-ini'; Version = $version; Vsix = $Vsix }
        @{ Id = 'searats.sp-theme'; Version = $themeVersion; Vsix = "$root/dist/dev/sp-theme.vsix" }
    )
    IconPng = "$root/dist/icon.png"
    TitleBarIconSvg = "$root/dist/icon.svg"
    VSCodiumZip = $VSCodiumZip
    CacheDirectory = "$root/dist/dev"
    Archive = Join-Path $out 'Editor.zip'
    Settings = @{
        'files.associations' = @{ '*.ini' = 'seapower-ini' }
        'workbench.startupEditor' = 'none'
        'workbench.colorTheme' = 'SP Theme'
        'editor.minimap.enabled' = $false
        'update.mode' = 'none'
    }
}
$hash = & "$root/external/sp-cli/scripts/pack-portable-editor.ps1" @bundle
dotnet build "$root/src/WorkshopEditor/WorkshopEditor.csproj" -c Release "-p:EditorSHA256=$hash" -p:DeployToGame=false
if ($LASTEXITCODE -ne 0) { throw 'Workshop editor build failed' }
Copy-Item -LiteralPath "$root/src/WorkshopEditor/bin/Release/SeaPower.WorkshopEditor.dll","$root/src/WorkshopEditor/_info.ini","$root/LICENSE" -Destination $out -Force
Write-Output "Workshop preview staged at $out. Editor SHA-256 $hash"
