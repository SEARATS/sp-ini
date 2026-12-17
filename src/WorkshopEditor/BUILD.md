# SP.ini Text Editor for Sea Power

The Windows x64 plugin registers **Text Editor** in the main menu. SP Controls owns the button and its pending and retry states. The SP CLI repository supplies the archive builder, icon packaging and portable launcher. Both helpers compile into the plugin. Players need the game’s mod loader and the Workshop package. There is no dependency on a running Game Bridge, Node, the CLI executable or an existing editor installation.

## Build a local package

Use PowerShell 7 on Windows with the extension build dependencies, a .NET SDK, Sea Power and the AnchorChain reference assembly available. Run from the repository root.

```powershell
git submodule update --init external/crimean-tom external/sp-cli external/sp-controls
pnpm install --frozen-lockfile
pnpm run package
./scripts/build-workshop-editor.ps1
```

The build checks the extension ID and version, builds SP Theme, verifies the pinned VSCodium archive and Electron icon tool and stages the package under `dist/dev/WorkshopEditor`. Use `-Vsix` or `-VSCodiumZip` to supply local files. An editor package must ship with its matching plugin DLL. The DLL embeds the digest of the finished archive.

```powershell
dotnet run --project external/sp-cli/src/SeaPower.Cli -- editor-status --mod-dir dist/dev/WorkshopEditor
```

Compare the reported hash with the build output and check both extension IDs. This command reads the archive without executing it. Building does not install or publish the mod.

## Runtime checks

1. On a disposable profile launch from the main menu. Check that the button becomes busy during extraction and that repeated clicks start only one launch.
2. Confirm that the title bar and Windows icon use SP.ini, the theme is SP Theme, and a local INI opens with Sea Power INI language support.
3. Change the color theme, close the editor and reopen it. Verify that the selection persists.
4. Test a new bundle against an existing profile, including an extension newer than the bundled version. Check that it stays installed. Test a mismatched archive on a cold start and check that no editor starts.

The game supplies its installation directory through `SEA_POWER_DIR`. The editor opens the user's local Sea Power Mods folder. Initial extraction is under `%LOCALAPPDATA%\SEARATS\SP.ini`, with a versioned app folder and a shared portable profile. The editor binary updates with the Workshop bundle. The profile can also receive extension updates from Open VSX when listed there. Restart an already open editor before testing a new bundle.

For an independent portable copy, extract `Editor.zip` to a writable directory and use `Text Editor.cmd`. That copy keeps its own profile under `data` and must be updated separately.
