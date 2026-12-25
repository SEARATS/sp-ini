#requires -Version 7.3
[CmdletBinding()]
param(
    [string]$GameDirectory = $env:SEA_POWER_DIR,
    [string]$Python = 'python',
    [switch]$StageRelease
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = Split-Path $PSScriptRoot
Push-Location $root
try {
    if (!$GameDirectory) { $GameDirectory = 'C:/Program Files (x86)/Steam/steamapps/common/Sea Power' }
    $data = Join-Path $GameDirectory 'Sea Power_Data'
    $version = (Get-Content package.json -Raw | ConvertFrom-Json).version
    $tag = "v$version"
    $commit = git rev-parse HEAD
    if ($StageRelease) {
        if (git status --porcelain) { throw 'Stage a release from a clean checkout.' }
        $notes = (Get-Content -Raw CHANGELOG.md) -split '(?m)^## ' |
            Where-Object { $_.StartsWith("$version ") } | Select-Object -First 1
        if (!$notes) { throw "No changelog for $tag." }
        $existing = gh release list --limit 100 --json tagName,isDraft | ConvertFrom-Json |
            ForEach-Object { $_ } | Where-Object { $_.tagName -eq $tag }
        if ($existing) { throw "Release $tag already exists (draft=$($existing.isDraft)). Review it before baking again." }
        ./scripts/build-workshop-editor.ps1 -CheckOnly
    }
    # Always rebuild from game resources. Never publish the editor's local discovery cache.
    $destination = Join-Path $root 'dist/stock-preview-index.json.gz'
    $work = New-Item -Type Directory -Path (Join-Path $root "dist/dev/bake-$([guid]::NewGuid())") -Force
    $staged = Join-Path $work.FullName 'index.gz'
    try {
        & $Python scripts/stock-preview-index.py $data $staged
        & node --import tsx scripts/stock-card-index.ts $data $staged
        $baseline = if (Test-Path -LiteralPath $destination) { $destination }
        & node scripts/check-stock-index.mjs $staged $baseline
        [IO.File]::Move($staged, $destination, $true)
    } finally {
        foreach ($name in 'index.gz','index.tmp','index.gz.tmp') {
            Remove-Item -LiteralPath (Join-Path $work.FullName $name) -Force -ErrorAction SilentlyContinue
        }
        [IO.Directory]::Delete($work.FullName)
    }
    if ($StageRelease) {
        if ((git rev-parse HEAD) -ne $commit -or (git status --porcelain)) { throw 'Checkout changed while indexing.' }
        $file = "dist/stock-preview-index-$commit.json.gz"
        Copy-Item -LiteralPath dist/stock-preview-index.json.gz -Destination $file
        ($notes -split "\n",2)[1].Trim() | gh release create $tag $file --draft --target $commit --title "Sea Power INI $tag" --notes-file -
        Write-Output "Draft ready. Tag $commit as $tag and push the tag to publish."
    }
} finally { Pop-Location }
