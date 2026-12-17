# SP.ini INI Editor for Sea Power

The Windows x64 plugin adds **INI EDITOR** to the main menu through SP Controls. Players need Keel and the Workshop item. The launcher runs `Editor/VSCodium.exe` beside the plugin, with Sea Power INI and SP Theme in `Editor/resources/app/extensions`. Steam updates the entire application. No separate editor, CLI or Game Bridge installation is needed.

## Build a local package

Use PowerShell 7 on Windows with the extension build dependencies, a .NET SDK, Sea Power and the AnchorChain reference assembly available. Run from the repository root.

```powershell
git submodule update --init external/crimean-tom external/sp-cli external/sp-controls
pnpm install --frozen-lockfile
pnpm run package
./scripts/build-workshop-editor.ps1
dotnet run --project external/sp-cli/src/SeaPower.Cli -- editor-status --mod-dir dist/dev/WorkshopEditor
```

Use an empty staging folder. The default is `dist/dev/WorkshopEditor`. Use `-OutputDirectory` for another location and `-Vsix` or `-VSCodiumZip` for local inputs. The builder verifies the pinned VSCodium archive, icon tool and extension identities, then expands the application during packaging. The DLL embeds the finished executable's SHA-256. Compare the hash from editor-status with the build output and check both extension versions before publishing. Keep the DLL and Editor folder together.

## Runtime checks

1. Launch **INI EDITOR** and verify the running executable is inside the Workshop item. Check that a second click reuses the editor window.
2. Verify that SP Theme is selected, a local INI opens with Sea Power INI support and workspace search works.
3. Change a setting, close the editor and reopen it. Check that the setting persists and the Workshop folder is unchanged.
4. In a disposable copy, replace the executable with an empty file. The launcher must reject it before starting any process.

The launcher sets `SEA_POWER_DIR` to the game directory and opens the local Sea Power Mods folder. It sets `VSCODE_PORTABLE` to `%LOCALAPPDATA%\SEARATS\SP.ini\data` for settings, caches and user extensions. Initial settings are seeded once. The launcher never installs or copies the editor or bundled extensions. Restart the editor after a Workshop update.
