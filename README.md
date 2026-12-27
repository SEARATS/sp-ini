# Sea Power INI

[Downloads](https://github.com/SEARATS/sp-ini/releases) | [Changelog](CHANGELOG.md) | [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=SEARATS.seapower-ini) | [Editor setup](https://github.com/SEARATS/sp-ini/blob/main/docs/setup.md) | [VSCodium (Open VSX)](https://open-vsx.org/extension/searats/seapower-ini) | [Steam Workshop](https://steamcommunity.com/sharedfiles/filedetails/?id=3857779200) | [Notepad++](https://github.com/SEARATS/sp-ini/blob/main/notepadpp/README.md)

Sea Power INI is an editor extension for Sea Power modders. It autocompletes INI entries, flags errors and lets you Ctrl+click references to open their definitions. You can also build a linear campaign, edit scenarios on a map and inspect ships and aircraft in 3D.

We recommend [VSCodium](https://vscodium.com/) or [Visual Studio Code](https://code.visualstudio.com/).

[![Follow Settlement at San Carlos from the campaign graph to HMS Invincible on the chart and in 3D][campaign-walkthrough]][campaign-walkthrough]

*From the Argentine campaign, open Settlement at San Carlos and inspect HMS Invincible in 3D.*

[Scenarios](#scenario-editor) · [Campaigns](#linear-campaign-editor) · [Events](#campaign-events) · [3D previews](#visual-previews) · [Kitbashing](#kitbashing) · [FBX export](#export-from-fbx) · [Error checking](#error-checking) · [Screenshots](#screenshots)

## Scenario editor

Open a mission INI and choose **Visual Preview**. To start from scratch, run **Sea Power INI: New Scenario…** from the Command Palette.

| Plan on the chart | Position units in 3D |
| --- | --- |
| [![HMS Invincible selected on the San Carlos chart with routes, areas and a ship preview][scenario-map]][scenario-map] | [![HMS Invincible at sea with the move handles active][scenario-3d]][scenario-3d] |

Select a unit on the chart or in the list to see its orders, waypoints and model. Right-click the map to add a unit. Zoom out to see the globe.

Choose **3D Edit** to move or rotate the selection in **World** or **Local** space. Press **F** to center the camera on it. Moving a unit writes `GeoPosition`. For older scenarios, use **Convert to GeoPosition** on one unit or convert all positions the editor can resolve.

### Triggers

Choose **Triggers** in the section list. Give each condition a name, then use **When** to combine them. Drag a condition between groups to change which tests must pass. Switch on **Text mode** to see the resulting `ConditionsCompleted` expression and edit the whole trigger as INI.

| Inspect a trigger | Regroup conditions and check the INI |
| --- | --- |
| [![Trigger 30 with a timer, patrol area and campaign variable action][scenario-triggers]][scenario-triggers] | [![Moving a condition between groups and inspecting ConditionsCompleted in Text mode][trigger-editing]][trigger-editing] |

**Affected units** lists the targets of unit actions. Actions that enable other triggers or set campaign variables have their own controls.

## Linear campaign editor

Open `campaign.ini` and choose **Open Campaign Editor**. Follow the arrows from a mission to the scenarios and story pages it can unlock. Select a node to preview its map or page. Use the gear on the node to edit prerequisites, the minimum result and unlock conditions. Switch to **Text mode** in the dialog to edit the underlying INI fields.

[![Branches leading to and from Settlement at San Carlos, with a mission preview and introduction][campaign-graph]][campaign-graph]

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

## Campaign events

Choose **New entry → Story page** on the graph. Pick one of 14 template families, then choose a vanilla event as a layout reference. This example uses the Argentine campaign’s Clarín newspaper layout.

[![Creating a newspaper story page, editing the headline and changing the photograph][event-creation]][event-creation]

For an existing campaign XML or XAML file, choose **Open Event Editor**. Select an element on the page or in the tree to edit its properties. The preview shows the layout. Test bindings and triggers in Sea Power.

[![Newspaper preview beside the element tree and headline properties][event-editor]][event-editor]

## Visual previews

Open a unit INI and choose **Visual Preview** to see the assembled model. Expand **Meshes**, **Colliders** or **Objects** to show or hide parts. Select a weapon system to see its firing arcs.

[![Spruance VLS with wireframe colliders and system arcs][entity-overview]][entity-overview]

Ctrl+click a mesh or system to open its INI section. Shift+click a collider to open its definition. In the text editor, Ctrl+click an underlined value to follow the reference. Hover over a mesh to compare the wireframe and textured model, or over a material to inspect its texture maps.

[![Wireframe and textured mesh][mesh-hover]][mesh-hover]

### Flight deck and unit card

Choose **Flight** mode to see deck points and taxi paths, animations, and simulated flight ops.

[![Selecting a recovery route and helicopter models on Tarawa][flight-deck]][flight-deck]

[![A returning aircraft rides Tarawa's side elevator down to the hangar][elevator-recovery]][elevator-recovery]

Use **Preview Unit Card** to see the unit's profile, specifications and equipment.

[![Spruance VLS unit reference card][unit-card]][unit-card]

### Model files

OBJ and FBX files open in a 3D preview with shaded and wireframe views.
In text view, fold FBX branches and OBJ objects or groups.
Mesh names containing `coll` or tagged `_col` are marked as likely colliders.

## Kitbashing

Open **My kit** in Visual Preview to browse parts from other units. The kitbash references models and materials in the installed game. Keep the donor mod as a dependency when you use its parts.

### Kitbash Mesh Browser

| Browse textured hulls | Filter submeshes by part type |
| --- | --- |
| [![Stock hulls in the Kitbash Mesh Browser](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/mesh-browser.png)](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/mesh-browser.png) | [![Boat meshes with included and excluded tags](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/mesh-filters.png)](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/mesh-filters.png) |
| **Compare turrets and launchers** | **Inspect a donor** |
| [![A turret stack expanded to show its parts and donor instances](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/subassemblies.png)](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/subassemblies.png) | [![Boats selected on a Spruance-class destroyer](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/donor-inspection.png)](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/donor-inspection.png) |

Search for Spruance, filter by nation, open a hull and select a part.

[![Finding and selecting a reusable part in the mesh browser](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/mesh-walkthrough.gif)](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/mesh-walkthrough.gif)

### Editing in 3D

On this copy of the Kidd-class INI, a five-part ASROC launcher from a Spruance-class destroyer replaces the forward gun model. Select the mount in **Edit parts** to move all four boxes with it.

[![ASROC mount and its INI definition beside the move handles][ini-editor]][ini-editor]

Use **Move** and **Rotate** in **World** or **Local** space. Choose **Apply to INI** when the assembly is in place.

[![Lowering the ASROC assembly onto the deck and rotating it into position][kitbash-editing]][kitbash-editing]

### Mesh cutouts

Visual Preview understands `CutOutMesh` from the Anchor Chain Expansion Pack. The same ship appears below with its full hull on the left and a box-shaped cutout below the waterline on the right. The source mesh stays intact.

[![Two views of the Spruance hull before and after the waterline cutout][mesh-cutout]][mesh-cutout]

## Export from FBX

Right-click a `.blend` file and choose **Export Referenced Meshes…** to save the meshes used by your INIs in one OBJ or BLEND.

Right-click an OBJ, FBX or Blend file and choose **Export INI Data…** to review object roles, the rig and the generated INI.

[![Export INI window with mesh tags, rig preview and planned INI][export-ini]][export-ini]

Add a **Box collider** or **Sphere collider** tag to fit a collider around a mesh. The mesh keeps its visual role.

[![Spruance deck and port propeller with their generated box and sphere colliders off and on][wrapped-colliders]][wrapped-colliders]

Right-click an FBX in the Explorer or its 3D preview and choose **Copy Hierarchy as INI** to copy submodels and colliders. 
To set custom object roles, right-click a parent in the **FBX hierarchy** and choose **Generate Submodels and Colliders…**.

Choose **Copy Colliders as INI** to copy just the mesh collider definitions. 
Right-click a tree row to limit the picker to that branch.

## Error checking

The **Problems** panel lists INI issues. Repeating a key in the same section gives a warning when the values match and an error when they differ. The extension also flags keys that Sea Power ignores in the current section.

When you add, change or remove files in an indexed mod or Workshop folder, the extension refreshes references even if the folder is outside your workspace.

To suppress an issue, right-click its line in the INI editor and choose **Suppress Diagnostic on This Line**. This adds a comment to that line. 
To comment out or restore a whole section, including its header, right-click anywhere in it and choose **Comment or Uncomment INI Section**.

### Campaign checks

Open **Problems** on the graph to see which entries need attention. The analyzer follows mission results and variable changes across branches to find entries it cannot reach. Select a problem to inspect the entry, then test the route in Sea Power.

[![The graph reports that no modeled path unlocks mission 23][campaign-diagnostics]][campaign-diagnostics]

*In this test copy, mission 23 requires `AR07_ContinueCampaign` to be both true and false. We added this contradiction to demonstrate the check.*

## Screenshots

### Local mods

Press **Ctrl+Shift+P** and choose **Sea Power INI: Open Local Mod…** or **Sea Power INI: Create Local Mod…**.

| Search and open a local mod | Create a mod and optionally initialize Git |
| --- | --- |
| [![Sea Power Projects showing the local mod list](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/local-mod-projects.png)](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/local-mod-projects.png) | [![New local mod form with a destination preview and Git option](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/local-mod-create.png)](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/local-mod-create.png) |

### Screenshot cameras

Set the camera angle, distance and frame in the INI. **Display options → Show cameras** shows the rig in Visual Preview.

[![The Kidd bow shot and its 16:10 camera frame in Visual Preview](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/screenshot-rig.png)](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/screenshot-rig.png)

The same bow shot captured in Sea Power with **Bake Screenshots in Game**.

[![USS Kidd photographed from the bow in the Sea Power Encyclopedia](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/screenshot-bake.png)](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/screenshot-bake.png)

### Aircraft previews

Compare the F-14A's Ferry and AirToAirLongRange loadouts from the same angle.

[![Two stock F-14A loadouts side by side](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/loadouts.png)](https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/loadouts.png)

Select multiple clips under **Animations**, turn on **Finish together** and drag the slider. Here the F-14A’s wings, flaps, landing gear and gear doors move together.

[![Scrubbing four F-14A animation clips together][gear-scrubbing]][gear-scrubbing]

### Spruance VLS previews

The examples use the stock Spruance VLS destroyer.

| Entity previews and tooltips | INI navigation |
| --- | --- |
| Hover over an assembled mesh<br>[![Mesh tooltip on the Spruance][entity-mesh]][entity-mesh] | Ctrl+click a hierarchy row to open its repeat template<br>[![Repeated mesh and its INI template][hierarchy-definition]][hierarchy-definition] |
| Sphere colliders at different in-game sizes<br>[![Sphere wireframes and collider tooltip][sphere-colliders]][sphere-colliders] | Shift+click a collider to open its definition<br>[![Selected collider section beside the preview][preview-definition]][preview-definition] |
| Search radars in motion<br>[![Spruance VLS radar animation in the INI hierarchy preview][radar-animation]][radar-animation] | Follow a unit card link to its sensor and source INI<br>[![SPS-40 sensor reference][sensor-card]][sensor-card] |
| Hover a system header to see where it sits on the ship<br>[![Tarawa gun mount in context and close-up][system-hover]][system-hover] | The Outline provides a quick overview of the ini.<br>[![Tarawa recovery points in the Outline][ini-outline]][ini-outline] |
| Hover an angle to see a visualization<br>[![Bearing, elevation and isometric arc diagrams][angle-hover]][angle-hover] | See which projects your INIs use. Turn on **Only project** to check the mod on its own.<br>[![Import types, reference counts and read-only controls][adjust-imports]][adjust-imports] |

| System markers | Collider highlights |
| --- | --- |
| Meshes, colliders and objects in the hierarchy<br>[![Spruance hierarchy and system markers][entity-trees]][entity-trees] | Hover over overlapping colliders<br>[![Highlighted colliders with the weapon system first in the tooltip][collider-highlight]][collider-highlight] |

| INI editing | Diagnostics and quick fixes |
| --- | --- |
| Value completion<br>[![Value completion][completion]][completion] | Duplicate warning and conflicting-value error<br>[![Duplicate warning and conflicting-value error][duplicate-diagnostics]][duplicate-diagnostics] |
| Collapsed INI section<br>[![Collapsed INI section][ini-folding]][ini-folding] | Diagnostic quick fix<br>[![Diagnostic quick fix][quick-fix]][quick-fix] |
| Commented INI section<br>[![Commented INI section][section-toggle]][section-toggle] | Same-line diagnostic suppression<br>[![Same-line diagnostic suppression][inline-suppression]][inline-suppression] |
| Units beside values in the stock Victor K2 INI<br>[![Inline units on the Victor K2][unit-hints]][unit-hints] | **Analyze INI Files… → Entire workspace** lists issues across files in Problems<br>[![Conflicting values in three stock aircraft INIs][workspace-analysis]][workspace-analysis] |

| Go to Definition | Reference files |
| --- | --- |
| Mesh and material links<br>[![Mesh and material links][mesh-links]][mesh-links] | Read-only stock reference<br>[![Read-only stock reference][read-only-reference]][read-only-reference] |
| Mount and barrel definitions<br>[![Mount and barrel definitions][model-part-links]][model-part-links] | Object preview in OBJ source<br>[![Object preview in OBJ source][obj-source-hover]][obj-source-hover] |

| Geometry | Materials and models |
| --- | --- |
| Mesh collider geometry<br>[![Mesh collider geometry][mesh-collider]][mesh-collider] | Lit material and texture maps<br>[![Lit material and texture maps][material-hover]][material-hover] |
| Mesh wireframe and textured hover<br>[![Mesh wireframe and textured preview][mesh-hover]][mesh-hover] | Open a Unity `.mat` to preview its lit surface and texture maps<br>[![Spruance VLS deck material with normal, diffuse and specular maps][unity-material]][unity-material] |
| Box collider shape and dimensions<br>[![Box collider shape and dimensions][box-collider]][box-collider] | Spruance VLS in the 3D preview<br>[![Spruance VLS in the 3D preview][obj-preview]][obj-preview] |
| Collapsed OBJ objects<br>[![Collapsed OBJ objects][obj-folding]][obj-folding] | Spruance VLS in the FBX viewer<br>[![Spruance VLS in the FBX viewer][fbx-preview]][fbx-preview] |

[campaign-diagnostics]: https://raw.githubusercontent.com/SEARATS/sp-media/eb7b7749d793185d4c7285b3ded47096214144ff/sp-ini/docs/screenshots/campaign-diagnostics.png
[campaign-graph]: https://raw.githubusercontent.com/SEARATS/sp-media/eb7b7749d793185d4c7285b3ded47096214144ff/sp-ini/docs/screenshots/campaign-graph.png
[campaign-persistence]: https://raw.githubusercontent.com/SEARATS/sp-media/eb7b7749d793185d4c7285b3ded47096214144ff/sp-ini/docs/screenshots/campaign-persistence.png
[campaign-roster]: https://raw.githubusercontent.com/SEARATS/sp-media/eb7b7749d793185d4c7285b3ded47096214144ff/sp-ini/docs/screenshots/campaign-roster.png
[campaign-variables]: https://raw.githubusercontent.com/SEARATS/sp-media/eb7b7749d793185d4c7285b3ded47096214144ff/sp-ini/docs/screenshots/campaign-variables.png
[campaign-walkthrough]: https://raw.githubusercontent.com/SEARATS/sp-media/eb7b7749d793185d4c7285b3ded47096214144ff/sp-ini/docs/screenshots/campaign-walkthrough.gif
[event-creation]: https://raw.githubusercontent.com/SEARATS/sp-media/eb7b7749d793185d4c7285b3ded47096214144ff/sp-ini/docs/screenshots/event-creation.gif
[event-editor]: https://raw.githubusercontent.com/SEARATS/sp-media/eb7b7749d793185d4c7285b3ded47096214144ff/sp-ini/docs/screenshots/event-editor.png
[gear-scrubbing]: https://raw.githubusercontent.com/SEARATS/sp-media/eb7b7749d793185d4c7285b3ded47096214144ff/sp-ini/docs/screenshots/gear-scrubbing.gif
[ini-editor]: https://raw.githubusercontent.com/SEARATS/sp-media/eb7b7749d793185d4c7285b3ded47096214144ff/sp-ini/docs/screenshots/ini-editor.png
[kitbash-editing]: https://raw.githubusercontent.com/SEARATS/sp-media/eb7b7749d793185d4c7285b3ded47096214144ff/sp-ini/docs/screenshots/kitbash-editing.gif
[mesh-cutout]: https://raw.githubusercontent.com/SEARATS/sp-media/eb7b7749d793185d4c7285b3ded47096214144ff/sp-ini/docs/screenshots/mesh-cutout.png
[scenario-3d]: https://raw.githubusercontent.com/SEARATS/sp-media/eb7b7749d793185d4c7285b3ded47096214144ff/sp-ini/docs/screenshots/scenario-3d.png
[scenario-map]: https://raw.githubusercontent.com/SEARATS/sp-media/eb7b7749d793185d4c7285b3ded47096214144ff/sp-ini/docs/screenshots/scenario-map.png
[scenario-triggers]: https://raw.githubusercontent.com/SEARATS/sp-media/eb7b7749d793185d4c7285b3ded47096214144ff/sp-ini/docs/screenshots/scenario-triggers.png
[trigger-editing]: https://raw.githubusercontent.com/SEARATS/sp-media/eb7b7749d793185d4c7285b3ded47096214144ff/sp-ini/docs/screenshots/trigger-editing.gif
[adjust-imports]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/adjust-imports.png
[ini-outline]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/ini-outline.png
[system-hover]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/system-hover.png
[angle-hover]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/angle-hover.png
[flight-deck]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/flight-deck.gif
[elevator-recovery]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/elevator-recovery.gif
[radar-animation]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/radar-animation.gif
[mesh-links]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/mesh-links.png
[mesh-hover]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/mesh-hover.png
[material-hover]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/material-hover.png
[mesh-collider]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/mesh-collider.png
[box-collider]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/box-collider.png
[model-part-links]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/model-part-links.png
[obj-source-hover]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/obj-source-hover.png
[obj-folding]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/obj-folding.png
[obj-preview]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/obj-preview.png
[ini-folding]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/ini-folding.png
[completion]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/completion.png
[duplicate-diagnostics]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/duplicate-diagnostics.png
[quick-fix]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/quick-fix.png
[inline-suppression]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/inline-suppression.png
[section-toggle]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/section-toggle.png
[read-only-reference]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/read-only-reference.png
[fbx-preview]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/fbx-preview.png
[entity-mesh]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/entity-mesh-hover.png
[sphere-colliders]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/sphere-colliders.png
[preview-definition]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/preview-definition.png
[hierarchy-definition]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/hierarchy-definition.png
[entity-trees]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/entity-trees.png
[collider-highlight]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/collider-highlight.png
[unit-card]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/unit-card.png
[unit-hints]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/unit-hints.png
[sensor-card]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/sensor-card.png
[entity-overview]: https://raw.githubusercontent.com/SEARATS/sp-media/eb7b7749d793185d4c7285b3ded47096214144ff/sp-ini/docs/screenshots/entity-preview.png
[workspace-analysis]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/workspace-analysis.png
[unity-material]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/unity-material.png
[export-ini]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/export-ini.png
[wrapped-colliders]: https://raw.githubusercontent.com/SEARATS/sp-media/main/sp-ini/docs/screenshots/wrapped-colliders.png
