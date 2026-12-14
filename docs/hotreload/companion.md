# Hotreload companion

SP.ini owns [the plugin](../../src/Hotreload/Hotreload.csproj) starting with the unpublished 0.2.2 build. The source was moved from agm-114/crimean-tom at 9ae1b89850f2f50512a0fd652827cf7bc3a456ab. The [Workshop item](https://steamcommunity.com/sharedfiles/filedetails/?id=3848094519), plugin ID and Keel requirement are unchanged. Enable only one copy.

## Build

From the SP.ini root, initialize only the top-level dependency. Its pinned source supplies the shared MSBuild properties. The nested tools/sp-ini checkout is unnecessary. Extension-only builds can skip this step.

```powershell
git submodule update --init -- external/crimean-tom
dotnet build src/Hotreload/Hotreload.csproj -c Release
```

Use a current .NET SDK with the Sea Power managed assemblies and AnchorChain.dll available. For other Steam libraries, pass -p:SeaPowerDir and -p:AnchorChainDll with their absolute paths. The build writes to src/Hotreload/bin/Release. Close Sea Power before adding -p:DeployToGame=true to deploy locally. The VSIX excludes both the plugin and the submodule.

## Preview

Open a supported unit in the Encyclopedia, then save an INI, OBJ, MTL or image in an enabled local mod. The watcher also accepts vanilla INI changes. It skips Workshop sources. Saves are coalesced for 400 ms before the selected unit is rebuilt. Game load order still applies.

For a disposable preview scenario, set PreviewUnit under [Hotreload] to the unit INI name. Rebuilding replaces the unit and can discard runtime state. See the [example](../../external/crimean-tom/docs/hotreload/pylon-preview.ini). Check Player.log for reload results and file errors.

## Migration checks

The Release build was tested with .NET SDK 11.0.101. A simulated game directory stayed untouched on a default build. Explicit deployment copied Hotreload.dll, _info.ini and CHANGELOG.md. The watcher and unit reload code are unchanged. No in-game test was run for this move.

A local watcher check observed mod INI, OBJ, MTL and PNG files, a rename and a vanilla INI. It ignored a DLL and a vanilla OBJ. The extension build and type check passed, and the VSIX file list excluded companion and submodule files.

## Connection status

Hotreload 0.2.3 writes a local heartbeat every five seconds under %LOCALAPPDATA%/SeaPowerHotreload. The Windows extension shows the version and last reload result. A gap longer than 20 seconds shows as stale, including during long game loads. Older builds can still reload files without reporting status.

## Open in Game

Use [SEARATS/sp-cli](../../external/sp-cli) as the source for the CLI and Game Bridge. From the SP.ini root, publish the CLI with the .NET 10 SDK or a compatible newer SDK.

~~~powershell
git submodule update --init -- external/sp-cli
dotnet publish external/sp-cli/src/SeaPower.Cli/SeaPower.Cli.csproj -c Release -o external/sp-cli/artifacts/seapower-cli
~~~

The Windows extension development host uses that build when the CLI setting is empty. An explicit path always wins. The VSIX excludes the submodule and its binaries. For the installed extension, set seapowerIni.gameCliPath to the absolute path of seapower-cli.exe from [Sea Power CLI](https://github.com/SEARATS/sp-cli). Run the game with its Game Bridge enabled. From the idle menu or encyclopedia, right-click a unit INI in VS Code Explorer and choose Open in Game. The game resolves the unit by name in its active load order. Unsaved changes and files outside enabled content are not transferred. This command works independently of the Hotreload watcher.
