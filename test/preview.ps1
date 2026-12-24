$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$session = Join-Path ([IO.Path]::GetTempPath()) ('seapower-preview-' + [guid]::NewGuid())
$mod = Join-Path $session 'preview-fixture'
$env:SEA_POWER_DIR = Join-Path $session 'steamapps/common/Sea Power'
$vanilla = Join-Path $env:SEA_POWER_DIR 'Sea Power_Data/StreamingAssets/original/vessels'
$workshop = Join-Path $session 'steamapps/workshop/content/1286220/12345/vessels'
foreach ($dir in @("$mod/missions", $vanilla, $workshop)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
Set-Content -LiteralPath "$vanilla/stock_sample.ini" -Value @('[General]', 'UnitType=Vessel')
Set-Content -LiteralPath "$workshop/workshop_sample.ini" -Value @('[General]', 'UnitType=Vessel')
Set-Content -LiteralPath "$mod/missions/demo.ini" -Value @('[Mission]', '[Taskforce1Vessel1]', 'Type=stock_sample', '[Taskforce1Vessel2]', 'Type=workshop_sample')
New-Item -ItemType Directory -Path "$mod/.vscode" | Out-Null
New-Item -ItemType Directory -Path "$mod/vessels" | Out-Null
New-Item -ItemType Directory -Path "$mod/campaigns/Trial/missions","$mod/campaigns/Blank" | Out-Null
Set-Content -LiteralPath "$mod/campaigns/Blank/campaign.ini" -Value ''
Set-Content -LiteralPath "$mod/campaigns/Trial/campaign.ini" -Value @('[Campaign]','Type=Linear','[Missions]','NumberOfMissions=2',
    '[Mission1]','Type=NewspaperEvent','IsUnlocked=True','[Mission2]','Type=Mission','Parents=1',
    'MissionFile=campaigns/Trial/missions/First action.ini','RequiredResult=CostlyVictory')
Set-Content -LiteralPath "$mod/vessels/mesh.ini" -Value @('[Models]', 'ResourcesFolder=./', 'ResourcesRoot=mesh.obj', '[Part]', 'Mesh=Part', '[General]', 'ArmorType=Typo', '[HullPart]', 'Mesh=Hull')
$folder = 'assets/models/land_units/wp_car_ural_4320/'
Set-Content -LiteralPath "$mod/vessels/ural.ini" -Value @('[Models]', 'ResourcesRoot=mesh.obj', 'ResourcesMesh=Hull',
    '[Submodels]', 'SubModel1=Bed', '[Bed]', "ResourcesMeshFolder=$folder", 'RootMesh=cargo_bed_folded.obj',
    'Mesh=cargo_bed_folded', "ResourcesMaterialFolder=$folder", 'Material=bed_folded_material.ini',
    '[Textures]', "Diffuse=${folder}paint.png")
foreach ($tree in @('Assets','Export')) {
    New-Item -ItemType Directory -Path "$mod/$tree/Resources/ships","$mod/$tree/StreamingAssets/original/vessels" | Out-Null
    Set-Content -LiteralPath "$mod/$tree/Resources/ships/paint.mat" -Value 'Material:'
    Set-Content -LiteralPath "$mod/$tree/StreamingAssets/original/vessels/project_ship.ini" -Value @('[General]','UnitType=Vessel')
}
Set-Content -LiteralPath "$mod/vessels/lookup.ini" -Value @('[Models]','ResourcesMaterialFolder=ships/','ResourcesMaterial=paint','[Taskforce1Vessel1]','Type=project_ship')
Set-Content -LiteralPath "$mod/mesh.obj" -Value @('v 0 0 0', 'v 1 0 0', 'v 0 1 0', 'o Part', 'f 1 2 3','o Hull','f 1 2 3','o Hull_Col','f 1 2 3')
New-Item -ItemType Directory -Path "$mod/nested-mod" | Out-Null
Set-Content -LiteralPath "$mod/nested-mod/_info.ini" -Value '[General]'
Set-Content -LiteralPath "$mod/nested-mod/sonar.ini" -Value @('[SensorData]', "BladesCount=5  //number of blades on vessel's propulsion systems", 'MinNoiseClassificationTreshold=5 //in dBs, the minimal value of noise on sonar system')
Set-Content -LiteralPath "$mod/unrelated.ini" -Value '[General]'
Set-Content -LiteralPath "$mod/.vscode/settings.json" -Value '{"files.associations":{"**/missions/*.ini":"seapower-ini","**/vessels/*.ini":"seapower-ini"}}'
code --user-data-dir "$session/profile" --extensions-dir "$session/extensions" --extensionDevelopmentPath "$project" --extensionTestsPath "$project/dist/dev/preview-smoke.js" --disable-workspace-trust --disable-gpu --skip-welcome --new-window --wait "$mod"
$code = $LASTEXITCODE
Get-ChildItem -Path "$session/profile/logs/*/window*/exthost/exthost.log" | Get-Content -Tail 3
if (!(Test-Path -LiteralPath "$mod/preview-test-passed")) { throw "Editor assertions did not finish. See $session/profile/logs" }
exit $code
