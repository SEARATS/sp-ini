# Commands and settings

[Manual](../manual.md) · [Shortcuts](#shortcuts) · [Commands](#commands) · [Settings](#settings) · [Troubleshooting](testing.md#troubleshooting)

## Shortcuts

These are the usual Windows bindings. Editor keymaps can override them. Give the chart or flight plan focus before using its shortcuts.

| Where | Keys | Result |
| --- | --- | --- |
| Editor | **Ctrl+Shift+P** / **Ctrl+,** | Command Palette / Settings |
| INI | **Ctrl+Space** / **Ctrl+.** | Complete a field / show fixes and refactors |
| INI | **F12** or **Ctrl+click** / **Shift+F12** | Definition / references |
| INI | **F2** / **Ctrl+Shift+M** | Rename where supported / Problems |
| Editor | **Ctrl+Shift+O** / **Ctrl+T** | Current symbols / workspace symbols |
| Unit preview | **Ctrl+click** / **Shift+click** | Visual source / collider definition |
| Collider Fit | **Ctrl+click** / **Shift+click** | Collider definition / overlapping visual source |
| Scenario | **Shift+click** / **Shift+drag** | Adjust selection / select an area |
| Scenario | **Alt+drag** / **F** | Include routes when moving / center selection |
| Scenario | **Ctrl+C** / **Ctrl+V** | Copy / paste a selected unit |
| Traffic | **Enter** / **Esc** | Finish drawing / leave the tool |
| Flight deck | **F** / **Ctrl+Z** / **Ctrl+Y** | Fit / undo / redo |
| Screenshot cameras | Double-click a marker / **Esc** | Look through the camera / return to orbit |

## Commands

Search for the title under **Sea Power INI**. Some actions appear only in a context menu or for a compatible selection. The last column gives the exact command ID for keybindings. Two entry points for generating submodels share a title.

### [Projects and INI editing](editing.md)

| Action | Use | Command ID |
| --- | --- | --- |
| Open Manual | Read and search this guide beside your work | `seapower-ini.openManual` |
| Create Local Mod… | Create a mod folder and metadata | `seapower-ini.createLocalMod` |
| Open Local Mod… | Open an existing mod root | `seapower-ini.openLocalMod` |
| Adjust Imports | Manage source priority and access | `seapower-ini.adjustImports` |
| Enable Read-Only Reference Previews in Workspace | Set workspace reference protection | `seapower-ini.referencePreviews` |
| Show Content Index | Check indexing progress and browse INIs by source | `seapower-ini.showContentIndex` |
| Rebuild Content Index | Rescan indexed roots | `seapower-ini.refresh` |
| Supported Code Mods | Set DLL feature detection | `seapower-ini.codeMods` |
| Missing Entry Rules | Tune missing field severity | `seapower-ini.missingRules` |
| Analyze INI Files… | Check saved workspace or vanilla files | `seapower-ini.analyze` |
| Suppress Diagnostic on This Line | Record a suppression on the line | `seapower-ini.suppress` |
| Comment or Uncomment INI Section | Toggle a whole section | `seapower-ini.toggleSection` |
| Increase Header Priority | Promote an INI divider | `seapower-ini.promoteHeader` |

### [Units and models](units.md)

| Action | Use | Command ID |
| --- | --- | --- |
| Visual Preview | Open the view appropriate to this file | `seapower-ini.previewEntity` |
| Preview Unit Card | Inspect equipment and definition sources | `seapower-ini.previewUnitCard` |
| Open Kitbash Mesh Browser | Browse installed parts and assemblies | `seapower-ini.openMeshBrowser` |
| Find Similar Meshes | Compare a mesh against candidates | `seapower-ini.findSimilarMesh` |
| Normalize Mesh References… | Review verified duplicate references | `seapower-ini.normalizeMeshes` |
| Fix Material Mismatch… | Reconcile a material INI with its MTL | `seapower-ini.fixMaterialAlignment` |
| Open Collider Fit | Compare mesh and primitive coverage | `seapower-ini.openColliderFit` |
| Replace Mesh Collider with Fitted Primitive | Apply a reviewed collision fit | `seapower-ini.replaceCollider` |

### [Model import and export](models.md)

| Action | Use | Command ID |
| --- | --- | --- |
| Preview OBJ | Inspect geometry and groups | `seapower-ini.previewObj` |
| Preview Blender Scene | Inspect a saved BLEND | `seapower-ini.previewBlend` |
| Export Blender Scene as FBX… | Convert a local Blender scene | `seapower-ini.exportBlendFBX` |
| Export Blender Scene as OBJ… | Convert a local Blender scene | `seapower-ini.exportBlendOBJ` |
| Export Referenced Meshes… | Export the referenced subset from BLEND | `seapower-ini.exportReferencedBlendMeshes` |
| Export INI Data… | Review model roles and output | `seapower-ini.exportIniData` |
| Generate Submodels and Colliders… | Pick a model and parent | `seapower-ini.generate` |
| Generate Submodels and Colliders… | Start from the selected model | `seapower-ini.generateFromModel` |
| Generate from Model Hierarchy… | Start from a model reference | `seapower-ini.generateFromIni` |
| Copy Hierarchy as INI | Copy the hierarchy or branch | `seapower-ini.copyHierarchy` |
| Copy Colliders as INI | Copy just collider definitions | `seapower-ini.copyColliders` |

### [Maps and campaigns](scenarios.md)

| Action | Use | Command ID |
| --- | --- | --- |
| New Scenario… | Start a mission INI | `seapower-ini.newScenario` |
| Open Points of Interest… | Open a map dataset | `seapower-ini.openPois` |
| Convert Unit Positions to GeoPosition | Migrate resolvable positions | `seapower-ini.convertCoordinates` |
| Open Campaign Editor | Edit [campaigns](campaigns.md) and preview [reinforcement deliveries](reinforcements.md) | `seapower-ini.openCampaign` |
| Open Event Editor | Inspect XML or XAML | `seapower-ini.openEventPage` |

### [Testing and automation](testing.md)

| Action | Use | Command ID |
| --- | --- | --- |
| Open in Game | Load a saved unit in game | `seapower-ini.openInGame` |
| New Screenshot INI | Start a camera plan | `seapower-ini.newScreenshotPlan` |
| Bake Screenshots in Game… | Render a saved plan via Game Bridge | `seapower-ini.bakeScreenshots` |
| Start Preview MCP and Copy Configuration | Connect to this editor window | `seapower-ini.startPreviewMcp` |
| Stop Preview MCP | Disconnect live preview clients | `seapower-ini.stopPreviewMcp` |

## Settings

Open Settings and search for `@ext:searats.seapower-ini`. For JSON use the exact keys below. Empty path strings generally mean automatic detection. The import, rule and code mod pages manage several older settings whose values are still honored. Open **Missing Entry Rules** to inspect the active rules for each unit type.

### Editor and integrations

| Setting | Default | Effect |
| --- | --- | --- |
| `seapowerIni.campaignLanguage` | `en` | Language suffix used for campaign edits. Options include `en`, `cn`, `fr`, `de`, `ja`, `ko`, `ru`, `es`, `vn` |
| `seapowerIni.showModPicker` | `true` | Offer the picker in the Mods folder |
| `seapowerIni.unitHints.enabled` | `true` | Display unit hints beside numbers |
| `seapowerIni.mcp.enabled` | `true` | Offer saved-file MCP tools in trusted folders |
| `seapowerIni.gameCliPath` | `""` | Path to seapower-cli.exe for game actions |
| `seapowerIni.blenderPath` | `""` | Blender executable path |

### Previews and export

| Setting | Default | Effect |
| --- | --- | --- |
| `seapowerIni.missingTextureColor` | `grey` | Fallback diffuse color in previews. Options include `black`, `magenta`, `grey` |
| `seapowerIni.meshFlags` | 17 rules | Object and mesh flag patterns, matched without case sensitivity |
| `seapowerIni.referencedMeshExportFormat` | `obj` | Format for referenced Blender objects. Options include `obj`, `blend` |
| `seapowerIni.export.decimalPlaces` | `4` | Maximum fractional digits in generated transforms |
| `seapowerIni.entityPreview.checkLods` | `false` | Check lower levels on each refresh |
| `seapowerIni.previewCache.meshMiB` | `256` | Mesh disk cache budget in MiB. Zero disables it |
| `seapowerIni.previewCache.textureMiB` | `256` | Texture disk cache budget in MiB. Zero disables it |
| `seapowerIni.obj.collapseObjectsOnOpen` | `true` | Fold OBJ source on open |
| `seapowerIni.obj.openSourceBeside` | `false` | Open OBJ text beside the preview |

### Sensor hovers

| Setting | Default | Effect |
| --- | --- | --- |
| `seapowerIni.syncSettingsWithGame` | `false` | Read game reaction settings as they change |
| `seapowerIni.gameUserSettingsFile` | `""` | Override the player usersettings.ini location |
| `seapowerIni.gameSettings.previewPlaybackSpeed` | `1` | Sensor hover animation speed multiplier. Options include `0.25`, `0.5`, `1`, `2`, `4` |
| `seapowerIni.gameSettings.previewSide` | `player` | Radar owner in the hover preview. Options include `player`, `hostile` |
| `seapowerIni.gameSettings.reactionTimeScale` | `1` | Global reaction delay multiplier. Zero disables the timer |
| `seapowerIni.gameSettings.playerReactionTime` | `Full` | Manual player reaction interval. Options include `Off`, `QuarterTime`, `HalfTime`, `Full` |
| `seapowerIni.gameSettings.hostileReactionTime` | `Full` | Manual hostile reaction interval. Options include `Off`, `QuarterTime`, `HalfTime`, `Full` |

### Imports and search

Click the **SP.ini** status bar item while indexing or run **Show Content Index** later. File counters apply to the current stage. When indexing finishes, choose a source and search for a filename or path to open the indexed INI. The reuse count is the number of previously parsed INIs used in the last pass. Use **Adjust Imports** if an expected source is missing.

Use **Adjust Imports** to change sources and priority. The search order below is the initial order.

| Setting | Default | Effect |
| --- | --- | --- |
| `seapowerIni.gameDirectory` | `""` | Game folder containing Sea Power_Data |
| `seapowerIni.localModDirectories` | `[]` | Additional absolute mod paths |
| `seapowerIni.workshopDirectories` | `[]` | Additional Steam content/1286220 paths |
| `seapowerIni.imports.onlyProject` | `false` | Restrict indexing to the first workspace folder |
| `seapowerIni.imports.projects` | `[]` | Additional indexed projects |
| `seapowerIni.imports.excludeFromAnalysis` | `[]` | Keep imports out of analysis while retaining navigation |
| `seapowerIni.searchPaths.directory` | `Assets` | Base folder for model and game data |
| `seapowerIni.searchPaths.resourcesSubdirectory` | `Resources` | Model, material and texture subfolder |
| `seapowerIni.searchPaths.dataSubdirectory` | `StreamingAssets` | Content subfolder |
| `seapowerIni.search.order` | projectRoot → data → resources → mirror → localMods → installedMods → userMods → workshop → game | Enabled sources in priority order. Unlisted sources follow |
| `seapowerIni.search.projectRoot` | `true` | Search loose project files |
| `seapowerIni.search.data` | `true` | Search the content subfolder |
| `seapowerIni.search.resources` | `true` | Search the model and texture subfolder |
| `seapowerIni.search.mirror` | `true` | Use the generated Unity workspace manifest |
| `seapowerIni.search.localMods` | `true` | Search configured local directories |
| `seapowerIni.search.installedMods` | `true` | Search mods beside original |
| `seapowerIni.search.userMods` | `true` | Search the user profile Mods directory |
| `seapowerIni.search.workshop` | `true` | Search installed Workshop items |
| `seapowerIni.search.game` | `true` | Search the vanilla game |

### Supported code mods

Use **Supported Code Mods** to select `auto`, `on` or `off`. The default is `auto` for each. Detection looks for the DLL in a searched folder. These options change INI language support only.

| Integration | Setting |
| --- | --- |
| Anchor Chain Expansion Pack | `seapowerIni.dllMods.anchorChainPack` |
| Crimean Tom | `seapowerIni.dllMods.crimeanTom` |
| Amphibs | `seapowerIni.dllMods.amphibs` |
| Airdrop | `seapowerIni.dllMods.airdrop` |
| Boat Ops | `seapowerIni.dllMods.boatOps` |
| Deck Tweaks | `seapowerIni.dllMods.deckTweaks` |
| Deckpark | `seapowerIni.dllMods.deckpark` |
| UNREP | `seapowerIni.dllMods.unrep` |
| Spacewar | `seapowerIni.dllMods.spacewar` |
| Keel | `seapowerIni.dllMods.keel` |
| Observer | `seapowerIni.dllMods.observer` |
| OODA | `seapowerIni.dllMods.ooda` |

### Missing entry rules

Use **Missing Entry Rules**. Each sections setting maps section names to severity. Each properties setting uses `Section/Property`. Valid levels are `off`, `hint`, `information`, `warning` and `error`. Counts below show the default number of configured rules. An empty map has no defaults of its own.

| Sections | Count | Properties | Count |
| --- | ---: | --- | ---: |
| `seapowerIni.missingEntries.aircraft.untyped.sections` | 11 | `seapowerIni.missingEntries.aircraft.untyped.properties` | 103 |
| `seapowerIni.missingEntries.aircraft.aircraft.sections` | 13 | `seapowerIni.missingEntries.aircraft.aircraft.properties` | 75 |
| `seapowerIni.missingEntries.aircraft.helicopter.sections` | 14 | `seapowerIni.missingEntries.aircraft.helicopter.properties` | 117 |
| `seapowerIni.missingEntries.aircraft.vtol.sections` | 0 | `seapowerIni.missingEntries.aircraft.vtol.properties` | 0 |
| `seapowerIni.missingEntries.biologic.untyped.sections` | 0 | `seapowerIni.missingEntries.biologic.untyped.properties` | 0 |
| `seapowerIni.missingEntries.biologic.biologic.sections` | 0 | `seapowerIni.missingEntries.biologic.biologic.properties` | 0 |
| `seapowerIni.missingEntries.land_units.untyped.sections` | 8 | `seapowerIni.missingEntries.land_units.untyped.properties` | 34 |
| `seapowerIni.missingEntries.land_units.landunit.sections` | 8 | `seapowerIni.missingEntries.land_units.landunit.properties` | 34 |
| `seapowerIni.missingEntries.vessels.untyped.sections` | 13 | `seapowerIni.missingEntries.vessels.untyped.properties` | 107 |
| `seapowerIni.missingEntries.vessels.submarine.sections` | 19 | `seapowerIni.missingEntries.vessels.submarine.properties` | 168 |
| `seapowerIni.missingEntries.vessels.vessel.sections` | 9 | `seapowerIni.missingEntries.vessels.vessel.properties` | 99 |

[Back to the manual](../manual.md)
