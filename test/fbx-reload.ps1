param([switch]$Baseline)
$ErrorActionPreference = "Stop"
$project = (Resolve-Path "$PSScriptRoot/..").Path
$session = Join-Path ([IO.Path]::GetTempPath()) ("sp-ini-fbx-" + [guid]::NewGuid())
$workspace = Join-Path $session "workspace"
New-Item -ItemType Directory -Path "$workspace/.vscode" -Force | Out-Null
Set-Content "$workspace/.vscode/settings.json" '{"seapowerIni.imports.onlyProject":true}'
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0)
$listener.Start()
$port = $listener.LocalEndpoint.Port
$listener.Stop()
$env:SP_INI_CDP_PORT = "$port"
$env:SP_INI_TEST_RESULT = "$session/result"
$env:SP_INI_BASELINE = if ($Baseline) {"1"} else {"0"}
code "--remote-debugging-port=$port" --disable-workspace-trust --skip-welcome --new-window --wait --user-data-dir "$session/profile" --extensions-dir "$session/extensions" --extensionDevelopmentPath "$project" --extensionTestsPath "$project/dist/dev/fbx-reload-smoke.js" "$workspace"
$result = Get-Content -LiteralPath $env:SP_INI_TEST_RESULT -Raw
if ($result -ne "passed") {throw $result}
Write-Output "Passed FBX reload checks in VS Code."
