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
$cli = Join-Path $root 'external/sp-cli'
if (!(Test-Path "$cli/src/Shared/PortableEditor.cs") -or
    !(Test-Path "$cli/scripts/pack-portable-editor.ps1") -or
    !(Select-String -Path "$cli/scripts/pack-portable-editor.ps1" -Pattern '\$OutputDirectory' -Quiet) -or
    !(Select-String -Path "$cli/src/SeaPower.Cli/CliCommand.cs" -Pattern 'bake-screenshots' -Quiet)) {
    throw 'The sp-cli checkout lacks portable editor or screenshot support. Check the pinned submodule revision.'
}
if ($CheckOnly) { return }
$version = (Get-Content "$root/package.json" -Raw | ConvertFrom-Json).version
if (!$Vsix) { $Vsix = "$root/seapower-ini-$version.vsix" }
if (!$OutputDirectory) { throw "Specify a fresh editor output directory." }
$themeVersion = (Get-Content "$root/sp-theme/package.json" -Raw | ConvertFrom-Json).version
& "$root/node_modules/.bin/tsx.cmd" "$root/scripts/package-sp-theme.ts" | Out-Host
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
    OutputDirectory = $OutputDirectory
    Settings = @{
        'files.associations' = @{ '*.ini' = 'seapower-ini' }
        'workbench.startupEditor' = 'none'
        'workbench.colorTheme' = 'SP Theme'
        'editor.minimap.enabled' = $false
        'update.mode' = 'none'
    }
}
& "$root/external/sp-cli/scripts/pack-portable-editor.ps1" @bundle
