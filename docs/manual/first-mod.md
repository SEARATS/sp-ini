# Your first mod

[Manual](../manual.md) · [Reference](reference.md)

## Set up the editor

1. Install **Sea Power INI** in VS Code or VSCodium using [Marketplace](https://marketplace.visualstudio.com/items?itemName=SEARATS.seapower-ini) or [Open VSX](https://open-vsx.org/extension/searats/seapower-ini). For an offline extension package use **Extensions: Install from VSIX…**. If you have the all-in-one ZIP, extract the whole folder and run `VSCodium.exe`. The installer build adds a Start menu entry. The Workshop editor runs from its Workshop folder. Keep your projects elsewhere so updates leave them alone.
2. Open **Settings** with **Ctrl+,** and search for `@ext:searats.seapower-ini`. Leave **Game Directory** empty for Steam detection. For a custom location select the installation containing `Sea Power_Data`. The `original` directory is one level below `StreamingAssets` and holds useful reference INIs.
3. Open the Command Palette with **Ctrl+Shift+P**. Run **Create Local Mod…**, choose the parent folder and enter a distinct name such as `Harbor Practice`. Check the destination before creating it. If you have Git, you can initialize a repository to track changes. Use **Open Local Mod…** to come back later.
4. Open the mod root in Explorer. On Windows, the usual user folder is `%USERPROFILE%\AppData\LocalLow\Triassic Games\Sea Power\Mods`. The new mod has an `_info.ini`. Give it a useful description and save.

```ini
[Language_en]
Name=Harbor Practice
Description=A short navigation exercise with neutral shipping.
```

If the status bar treats the file as plain text or generic INI, click the language name and choose **Sea Power INI**. To apply this to all INIs in this mod, run **Preferences: Open Workspace Settings (JSON)** and add `"files.associations": { "*.ini": "seapower-ini" }` inside the settings object. Merge the entry into any existing file associations. Use **Preferences: Color Theme** to select SP Theme if installed.

**Using Steam Workshop?** Subscribe to the [INI Editor](https://steamcommunity.com/sharedfiles/filedetails/?id=3857779200) and its required items, including Keel. Enable them, then select **INI EDITOR** on the game’s main menu. The Workshop package includes the portable editor. Keep the mod you create in a separate local directory.

## Make a mission you can recognize

1. Create a `missions` folder in the mod. Run **New Scenario…**, save as `missions/harbor_practice.ini` and open **Visual Preview**. Set a distinctive English name in the language section. The mod name, mission display name and file ID serve different purposes.
2. Choose a stretch of open water on the chart. Set the [play area](scenarios.md#set-the-play-area) around it. Check the date, time and weather under **Environment**.
3. Use the **+** beside **Taskforce1**. Search for a destroyer, select a variant, then click and drag on the water to set its heading. Close placement so another click won't add a second ship.
4. Select the ship, add a waypoint ahead of it and choose a moving telegraph setting. Use **Playback** to confirm it starts on the intended course. Close playback to resume editing.
5. Add [neutral traffic](traffic.md#draw-a-trade-route) and a [timed message](logic.md#make-a-timed-message). Save, run **Analyze INI Files… → Entire workspace** and review the Problems panel.
6. Enable the mod in Sea Power, check its priority and start the mission. Verify the ship, course and message. If you have a working Game Bridge you can also [launch the saved scenario from the editor](testing.md#test-in-sea-power).

This is a navigation exercise. For a playable objective, add a success condition and a matching mission action. Test both the success and failure paths.

## Start with an editable example

In **Create Local Mod…**, use **Start with** to choose the files to create. **Empty mod** is the default and creates only `_info.ini`.

- **Scenario** creates `missions/<mod name>.ini`. Open it in the Scenario Editor, select the frigate and drag its second waypoint. Use Playback to compare the track with the neutral merchant.
- **Linear campaign** creates `campaigns/<mod name>/campaign.ini` and two missions. Open the campaign graph and follow **Outbound passage** to **Night watch**. The second mission requires the first. Open either mission from the graph to change its course or briefing.

The exercises use stock units. **Show briefing** runs one second in and **Finish exercise** awards Taskforce 1 a win after three minutes regardless of position. Replace that timer with your own victory condition before publishing.

## Choose what belongs in the mod

Keep the same relative directory structure used by game content. Add only the files your project needs.

| Folder | Typical contents |
| --- | --- |
| `missions`, `campaigns` | Scenarios, campaign definitions and their supporting files |
| `vessels`, `aircraft`, `land_units`, `biologic` | Unit definitions |
| `systems`, `ammunition`, `animations` | Shared definitions referenced by units |
| `language_en` and other `language_*` folders | Localized names and descriptions |
| `assets` | Your own models, textures and material definitions |

**A new unit alongside an existing ship.** Give the unit a unique filename stem and use it consistently in the scenario and name tables. Start from a unit definition you have permission to adapt. Keep references to the installed model and materials. Check the new unit's own section names, linked systems, nation, dates, variants, flags and markings separately. A display-name change alone cannot change the hull number painted on a texture.

For example, compare `vessels/usn_ddg_kidd.ini` with `[usn_ddg_kidd]` in `language_en/vessel_names.ini`. The default names the class. `Variant1` through `Variant4` name individual ships. A scenario can select Scott with the following two fields in a vessel section.

```ini
Type=usn_ddg_kidd
VariantReference=Variant3
```

**An intentional override.** Use the original relative path and ID only when you want consumers of the existing definition to see your change. Check how that particular file is loaded. Do not assume that supplying one key merges it with the rest of another mod's file. Test with both mods active and check an unrelated mission that uses the original. Keep a small diff so you can reapply it after donor updates.

**A submod.** Index the donor with **Adjust Imports**, enable it in game and list it as a required Workshop item when publishing. These are three separate steps. Credit the author and ask before redistributing a modified texture or another author's work. Reference installed resources by path. Ship only your own or licensed content.

## Share a reproducible build

Keep a backup or commit the working version locally. Review the folder from the outside. The selected mod root should contain `_info.ini` directly. Remove test files, local absolute paths, credentials, caches and editor output from the upload. Try a clean install with just the declared dependencies. Verify the name, localization and entry points, then state the required mods, tested game version and any load-order constraints in your description.

---

[Next · INI editing and checks](editing.md)
