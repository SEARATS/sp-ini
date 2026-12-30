# Sea Power INI

[Downloads](https://github.com/SEARATS/sp-ini/releases) | [Manual](docs/manual.md) | [Changelog](CHANGELOG.md) | [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=SEARATS.seapower-ini) | [Editor setup](https://github.com/SEARATS/sp-ini/blob/main/docs/setup.md) | [VSCodium (Open VSX)](https://open-vsx.org/extension/searats/seapower-ini) | [Steam Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3857779200) | [Notepad++](https://github.com/SEARATS/sp-ini/blob/main/notepadpp/README.md)

Sea Power INI is an editor extension for Sea Power modders. It flags errors, autocompletes INI entries and lets you Ctrl+click references to open their definitions. You can also edit ships in 3D, inspect firing arcs and colliders, and fit parts from other units.

**All-in-one editor for Windows x64** · [Portable ZIP](https://github.com/SEARATS/sp-ini/releases/latest/download/Sea-Power-INI-Portable-x64.zip) · [Installer](https://github.com/SEARATS/sp-ini/releases/latest/download/Sea-Power-INI-Setup-x64.exe)

Both include [VSCodium](https://vscodium.com/), Sea Power INI and SP Theme. Extract the ZIP and run **VSCodium.exe**, or use the installer to add **Sea Power INI** to your Start menu.

Already using [Visual Studio Code](https://code.visualstudio.com/) or VSCodium? Install just the extension from [Marketplace](https://marketplace.visualstudio.com/items?itemName=SEARATS.seapower-ini) or [Open VSX](https://open-vsx.org/extension/searats/seapower-ini).

[Error checking](#error-checking) · [Ship editor](#ship-editor) · [Kitbashing](#kitbashing) · [FBX export](#export-from-fbx) · [Scenarios](#scenario-editor) · [Campaigns](#linear-campaign-editor) · [Events](#campaign-events) · [Gallery](docs/gallery.md)

## Error checking

The **Problems** panel lists INI issues. In a ship’s `[General]` section, `Medium` is an invalid value for `ArmorType`. Put the cursor on the underlined value, press **Ctrl+.** and choose **Set ArmorType to Moderate**.

[![VS Code flags ArmorType=Medium and the Quick Fix changes it to ArmorType=Moderate][diagnostic-edit]][diagnostic-edit]

Repeating a key in the same section gives a warning when the values match and an error when they differ. The extension also flags keys that Sea Power ignores in the current section.

When you add, change or remove files in an indexed mod or Workshop folder, the extension refreshes references even if the folder is outside your workspace.

To suppress an issue, right-click its line in the INI editor and choose **Suppress Diagnostic on This Line**. This adds a comment to that line.
To comment out or restore a whole section, including its header, right-click anywhere in it and choose **Comment or Uncomment INI Section**.

## Ship editor

Open a ship INI and choose **Visual Preview → Edit parts**. Select a mount to move or rotate it with all its attached parts. Use **World** or **Local** axes, then choose **Apply to INI** to write the changes.

[![Lowering the ASROC assembly onto the deck and rotating it into position][kitbash-editing]][kitbash-editing]

*A five-part ASROC launcher from a Spruance-class destroyer replaces the forward gun model on a copy of the Kidd-class INI. [See the mount and its INI side by side](docs/gallery.md#ship-editing).*

### Visual previews

Expand **Meshes**, **Colliders** or **Objects** to show or hide parts. Select a weapon system to see its firing arcs.

[![Spruance VLS with the hierarchy, system markers, firing arcs and the forward Mk 41 collider tooltip][ship-inspection]][ship-inspection]

Ctrl+click a mesh or system to open its INI section. Shift+click a collider to open its definition. In the text editor, Ctrl+click an underlined value to follow the reference. Hover over a mesh to compare the wireframe and textured model, or over a material to inspect its texture maps.

### Flight deck and unit card

Choose **Flight** mode to inspect taxi paths and recovery points. On Tarawa, follow a helicopter from the recovery route to the side elevator and down to the hangar.

[![Selecting a helicopter recovery route and watching Tarawa’s elevator lower the aircraft][flight-operations]][flight-operations]

On an editable carrier or airfield, choose **Edit flight deck → Taxiways → All paths**. Follow the arrows from recovery points to elevators and launch stations, then select a path to [round a turn or move a waypoint](docs/manual/flight-decks.md#round-a-turn).

[![Fourteen directed taxi paths on a carrier in the flight deck editor][flight-deck-paths]][flight-deck-paths]

Use **Preview Unit Card** to see a unit’s specifications and equipment. [Follow a radar from its unit card to the source INI](docs/gallery.md#unit-cards).

### Model files

OBJ and FBX files open in a 3D preview with shaded and wireframe views.
In text view, fold FBX branches and OBJ objects or groups.
Mesh names containing `coll` or tagged `_col` are marked as likely colliders.

## Kitbashing

Open **My kit** in Visual Preview to browse parts from other units. The kitbash references models and materials in the installed game. Keep the donor mod as a dependency when you use its parts.

In **Subassemblies**, search for `asroc_mount`. Open the launcher, select its mount and choose **Add to kit**. Use **Copy assembly INI** to include the four boxes as well.

[![Finding an ASROC launcher in the mesh browser, inspecting its five parts and saving the mount to My kit][launcher-part]][launcher-part]

### Mesh cutouts

Visual Preview understands `CutOutMesh` from the Anchor Chain Expansion Pack. The same ship appears below with its full hull on the left and a box-shaped cutout below the waterline on the right. The source mesh stays intact.

[![Two views of the Spruance hull before and after the waterline cutout][mesh-cutout]][mesh-cutout]

## Export from FBX

Right-click a `.blend` file and choose **Export Referenced Meshes…** to save the meshes used by your INIs in one OBJ or BLEND.

Right-click an OBJ, FBX or Blend file and choose **Export INI Data…** to review object roles, the rig and the generated INI.

[![Export INI window with mesh tags, rig preview and planned INI][export-ini]][export-ini]

Add a **Box collider** or **Sphere collider** tag to fit a collider around a mesh. The mesh keeps its visual role.

Right-click an FBX in the Explorer or its 3D preview and choose **Copy Hierarchy as INI** to copy submodels and colliders.
To set custom object roles, right-click a parent in the **FBX hierarchy** and choose **Generate Submodels and Colliders…**.

Choose **Copy Colliders as INI** to copy just the mesh collider definitions.
Right-click a tree row to limit the picker to that branch.

## Scenario editor

Open a mission INI and choose **Visual Preview**. To start from scratch, run **Sea Power INI: New Scenario…** from the Command Palette.

Select a unit on the chart or in the list to see its orders, waypoints and model. Right-click the map to add a unit. Zoom out to see the globe.

### Plan an attack and preview arrivals

Select a unit and open **Attack planner**. Pick attackers and targets on the chart. Choose **Order time** to issue an order at a given mission second, or **Time on target** to coordinate several missile types against one target. **Playback** previews estimated flight paths before you save.

[![Two attackers using different missiles, a saved attack reopened for a timing change and the estimated arrivals in Playback][attack-planner]][attack-planner]

Choose **Create attack** to write the timed triggers. Reopen a coordinated attack with the pencil beside its name in **Triggers**. [How timing and updates work](docs/manual/traffic.md#plan-an-attack).

### Place a formation and set orders

Choose **+ Group**, set the spacing and drag on the chart to turn the formation. After placement, select a member and add a waypoint. Expand **Orders** to change its weapon status. Open **Equipment & ranges** and choose **Fit rings** to see its nominal coverage.

[![Rotating a formation off New York, setting Weapons Tight at a waypoint and fitting range rings][scenario-editor-demo]][scenario-editor-demo]

### Edit civilian traffic

Choose **+ Traffic** or the **+** beside **Neutral**. Draw a route, press **Enter** and choose **Generate group**. [Reopen a saved group](docs/manual/traffic.md#change-a-saved-group) to change its side, adjust individual routes or try a different traffic type.

[![Changing the count and circuit on two routes, moving the group to another side, previewing a fishing area and converting the routes to air corridors][traffic-groups]][traffic-groups]

### Set weather and side relations

Under **Mission**, open **Environment** to set the clock, wind and weather. Open **Sides** to choose day and night colors and set each pair of sides to friendly, neutral or hostile.

[![Environment controls alongside the side colors and relations grid][scenario-settings]][scenario-settings]

### Inspect a unit in 3D

Choose **3D Edit** to move or rotate the selection in **World** or **Local** space. Press **F** to center the camera on it. Moving a unit writes `GeoPosition`. For older scenarios, use **Convert to GeoPosition** on one unit or convert all positions the editor can resolve.

[![Switching from the chart to 3D Edit, orbiting HMS Invincible and zooming in on the flight deck][scenario-3d-edit]][scenario-3d-edit]

### Triggers

Choose **+ Trigger** on the toolbar. In a narrow window, open the arrow beside **Add** and choose **Trigger**. Use the folder button beside **Triggers** to organize entries, then drag them into groups. Grouping changes the list order without changing when triggers fire.

Open **Logic** to follow connections, edit AND, OR and NOT gates and check the truth table. Review **Simplify logic** when available, then apply or discard the proposed change.

[![Grouping triggers, connecting logic gates and checking the simplified expression against its truth table][trigger-editing]][trigger-editing]

**Affected units** lists the targets of unit actions. Actions that enable other triggers or set campaign variables have their own controls.

## Linear campaign editor

Open `campaign.ini` and choose **Open Campaign Editor**. Follow the arrows from a mission to the scenarios and story pages it can unlock. Select a node to preview its map or page. Use the gear on the node to edit prerequisites, the minimum result and unlock conditions. Switch to **Text mode** in the dialog to edit the underlying INI fields.

[![Mission settings, INI text and campaign variables for Settlement at San Carlos, followed by HMS Invincible on the chart][campaign-walkthrough]][campaign-walkthrough]

*Open Settlement at San Carlos and switch between mission settings and INI text. Trace `UK_CarrierB_Sunk` across missions, inspect HMS Invincible in the Units tab, then locate her on the chart.*

Edit the mission introduction in the side panel. Set `seapowerIni.campaignLanguage` to choose which translation to edit. With English selected, the editor writes `MissionIntro_en`. If the editor shows a fallback translation, your edits still go to the selected language.

### Track variables and units

| Follow a variable | Follow a ship |
| --- | --- |
| [![The variable tree shows where ARG_Belgrano_Sunk is read and written][campaign-variables]][campaign-variables] | [![Antrim D18 and four campaign appearances grouped by ship][campaign-persistence]][campaign-persistence] |

- **Variables** groups names by prefix. Switch to a flat list, edit defaults or rename a variable across the missions and events that reference it. When creating a variable, choose which missions receive it.
- **Units** groups ships, aircraft and ground units by side or mission. Select a name to see every appearance. Choose **Make persistent** on an eligible fixed unit to track its loss and control whether it spawns in later missions. A deployment anchor places a force, so the ship that deploys can differ from the one named in the INI. **Units → Info** explains how losses carry forward.
- **Settings** controls Task Force Mode, the fleet builder and commander settings. In each mission’s settings, choose **Authored**, **Generated** or **Replaced** to control how the game fills its unit slots.
- **Roster** lets you choose the ship classes and variants available to each force. For an eligible enemy ship, the link button in **Units** adds its variant to the persistent roster.

[![Editing the Type 42 destroyer variants in the British task force roster][campaign-roster]][campaign-roster]

### Campaign checks

Open **Problems** on the campaign graph to see which entries need attention. The analyzer follows mission results and variable changes across branches to find entries it cannot reach. Select a problem to inspect the entry, then test the route in Sea Power.

[![The graph reports that no modeled path unlocks mission 23][campaign-diagnostics]][campaign-diagnostics]

*In this test copy, mission 23 requires `AR07_ContinueCampaign` to be both true and false. We added this contradiction to demonstrate the check.*

## Campaign events

Choose **New entry → Story page** on the graph. Pick one of 14 template families, then choose a vanilla event as a layout reference. This example uses the Argentine campaign’s Clarín newspaper layout.

[![Creating a newspaper story page, editing the headline and changing the photograph][event-creation]][event-creation]

For an existing campaign XML or XAML file, choose **Open Event Editor**. Select an element on the page or in the tree to edit its properties. The preview shows the layout. Test bindings and triggers in Sea Power.

## More examples

[Open the screenshot gallery](docs/gallery.md) for ship models, camera setup, source navigation, aircraft loadouts, local mods and campaign stills.

[flight-deck-paths]: https://raw.githubusercontent.com/SEARATS/sp-media/dd817b6d7f5e874fb5245f832a1a46c7b8f3e4eb/sp-ini/docs/screenshots/flight-deck-paths.png
[attack-planner]: https://raw.githubusercontent.com/SEARATS/sp-media/f61ebb2fad562d6dedd13ae95c1ee4126e113ff0/sp-ini/docs/screenshots/scenario-attack-planner.gif
[scenario-editor-demo]: https://raw.githubusercontent.com/SEARATS/sp-media/f61ebb2fad562d6dedd13ae95c1ee4126e113ff0/sp-ini/docs/screenshots/scenario-editor.gif
[traffic-groups]: https://raw.githubusercontent.com/SEARATS/sp-media/f61ebb2fad562d6dedd13ae95c1ee4126e113ff0/sp-ini/docs/screenshots/scenario-traffic.gif
[scenario-settings]: https://raw.githubusercontent.com/SEARATS/sp-media/f61ebb2fad562d6dedd13ae95c1ee4126e113ff0/sp-ini/docs/screenshots/scenario-settings.png

[campaign-diagnostics]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/campaign-diagnostics.png
[campaign-persistence]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/campaign-persistence.png
[campaign-roster]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/campaign-roster.png
[campaign-variables]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/campaign-variables.png
[scenario-3d-edit]: https://raw.githubusercontent.com/SEARATS/sp-media/32199adda008cf1b3588d8fbe3af9a6a97e5dd22/sp-ini/docs/screenshots/scenario-3d-edit.gif
[campaign-walkthrough]: https://raw.githubusercontent.com/SEARATS/sp-media/6a1b98c0b4200359b14cb339cab0394f77782e6a/sp-ini/docs/screenshots/linear-campaign.gif
[diagnostic-edit]: https://raw.githubusercontent.com/SEARATS/sp-media/af921e5b8990f050b1a901eb4809bc2a9731811b/sp-ini/docs/screenshots/diagnostic-edit.gif
[event-creation]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/event-creation.gif
[export-ini]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/export-ini.png
[flight-operations]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/flight-operations.gif
[kitbash-editing]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/kitbash-editing.gif
[launcher-part]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/launcher-part.gif
[mesh-cutout]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/mesh-cutout.png
[ship-inspection]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/ship-inspection.png
[trigger-editing]: https://raw.githubusercontent.com/SEARATS/sp-media/f61ebb2fad562d6dedd13ae95c1ee4126e113ff0/sp-ini/docs/screenshots/trigger-editing.gif
