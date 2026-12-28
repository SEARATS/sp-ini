#requires -Version 7.3
[CmdletBinding()]
param(
    [string]$Vsix,
    [string]$VSCodiumZip,
    [string]$OutputDirectory = "$PSScriptRoot/../release",
    [string]$Compiler
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$version = (Get-Content "$root/package.json" -Raw | ConvertFrom-Json).version
$out = (New-Item -ItemType Directory -Path $OutputDirectory -Force).FullName
$work = [IO.Directory]::CreateTempSubdirectory('sp-ini-')
try {
    $editor = Join-Path $work.FullName 'Editor'
    $hash = & "$PSScriptRoot/build-portable-editor.ps1" -Vsix $Vsix -VSCodiumZip $VSCodiumZip -OutputDirectory $editor

    # Workshop seeds a profile at launch. Standalone VSCodium discovers data/ beside its executable.
    $profileDir = New-Item -ItemType Directory -Path "$editor/data/user-data/User" -Force
    Move-Item -LiteralPath "$editor/settings.json" -Destination $profileDir.FullName

    if (!$Compiler) {
        # Standalone Inno Setup tools. Never install a compiler on the build host.
        $tools = Join-Path $work.FullName 'inno.zip'
        Invoke-WebRequest 'https://api.nuget.org/v3-flatcontainer/tools.innosetup/6.7.3/tools.innosetup.6.7.3.nupkg' -OutFile $tools
        if ((Get-FileHash -LiteralPath $tools).Hash -ne 'F780898E402FF80612CC8D9FCB8C6E02932BD1CB4C900FFDAA31F9341CFB49F4') {
            throw 'Unexpected Inno Setup package'
        }
        [IO.Compression.ZipFile]::ExtractToDirectory($tools, $work.FullName)
        $Compiler = Join-Path $work.FullName 'tools/ISCC.exe'
    }
    & $Compiler /Q "/DVersion=$version" "/DEditor=$editor" "/O$($work.FullName)" (Join-Path $PSScriptRoot "standalone-editor.iss")
    if ($LASTEXITCODE) { throw 'Failed to build the Windows installer' }
    $portable = Join-Path $work.FullName 'Sea-Power-INI-Portable-x64.zip'
    [IO.Compression.ZipFile]::CreateFromDirectory($editor, $portable, 'Fastest', $false)
    Copy-Item -LiteralPath $portable, "$($work.FullName)/Sea-Power-INI-Setup-x64.exe" -Destination $out -Force
    Write-Host "Windows x64 downloads staged at $out. VSCodium.exe SHA-256 $hash"
} finally {
    if ($work.Parent.FullName -eq [IO.DirectoryInfo]::new([IO.Path]::GetTempPath()).FullName.TrimEnd('\') -and $work.Name.StartsWith('sp-ini-')) {
        try { $work.Delete($true) } catch { Write-Warning "Could not remove $($work.FullName): $_" }
    }
}
