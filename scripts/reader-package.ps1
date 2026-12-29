#requires -Version 7.3
[CmdletBinding(DefaultParameterSetName='Restore')]
param(
    [Parameter(ParameterSetName='Restore')][string]$Archive,
    [Parameter(ParameterSetName='Restore')][string]$Destination = "$PSScriptRoot/../dist/stock-reader",
    [Parameter(Mandatory,ParameterSetName='Pack')][ValidatePattern('^\d+\.\d+\.\d+$')][string]$PackVersion
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = Split-Path $PSScriptRoot
$lockPath = Join-Path $root 'stock-reader.lock.json'
# Git blob IDs avoid treating a Windows checkout's line endings as a source change.
$inputs = [ordered]@{}
foreach ($file in 'reader/stock_reader.py','scripts/build-reader.ps1','scripts/reader_notices.py','scripts/reader-requirements.txt') {
    $inputs[$file] = git -C $root hash-object $file
}

if ($PSCmdlet.ParameterSetName -eq 'Pack') {
    $reader = "$root/dist/stock-reader"
    if (Test-Path -LiteralPath $reader) { throw 'Build a new reader from a clean checkout.' }
    & "$PSScriptRoot/build-reader.ps1"
    & "$reader/stock-reader.exe" --self-test
    $zip = "$root/dist/stock-reader-$PackVersion-win32-x64.zip"
    [IO.Compression.ZipFile]::CreateFromDirectory($reader, $zip)
    [ordered]@{
        version = $PackVersion
        archiveSha256 = (Get-FileHash -LiteralPath $zip).Hash.ToLowerInvariant()
        executableSha256 = (Get-FileHash -LiteralPath "$reader/stock-reader.exe").Hash.ToLowerInvariant()
        inputs = $inputs
    } | ConvertTo-Json | Set-Content -LiteralPath $lockPath -Encoding utf8
    Write-Output "Prepared $zip and $lockPath"
    return
}

$pin = Get-Content -LiteralPath $lockPath -Raw | ConvertFrom-Json -AsHashtable
$version = $pin.version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid stock reader version.' }
foreach ($file in $inputs.Keys) {
    if ($inputs[$file] -ne $pin.inputs[$file]) {
        throw "$file changed. Release a new stock reader and update stock-reader.lock.json."
    }
}
if (Test-Path -LiteralPath $Destination) { throw "Use a fresh reader destination: $Destination" }
$temp = [IO.Directory]::CreateTempSubdirectory('sp-reader-')
try {
    if (!$Archive) {
        $file = "stock-reader-$version-win32-x64.zip"
        $Archive = Join-Path $temp.FullName $file
        Invoke-WebRequest "https://github.com/SEARATS/sp-ini/releases/download/reader-v$version/$file" -OutFile $Archive
    }
    if ((Get-FileHash -LiteralPath $Archive).Hash -ne $pin.archiveSha256) { throw "Reader $version archive digest mismatch." }
    $unpacked = Join-Path $temp.FullName 'reader'
    [IO.Compression.ZipFile]::ExtractToDirectory((Resolve-Path -LiteralPath $Archive).Path, $unpacked)
    if ((Get-FileHash -LiteralPath "$unpacked/stock-reader.exe").Hash -ne $pin.executableSha256) {
        throw "Reader $version executable digest mismatch."
    }
    New-Item -ItemType Directory -Force -Path (Split-Path ([IO.Path]::GetFullPath($Destination, $PWD.Path))) | Out-Null
    Copy-Item -LiteralPath $unpacked -Destination $Destination -Recurse
    Write-Output "Restored stock reader $version for Windows x64."
} finally {
    $temp.Delete($true)
}
