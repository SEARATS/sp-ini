# Changelog

## Unreleased

### Under the hood
- **Restore Windows checksums before publishing** — generate the manifest from the downloaded artifacts before the final hash check.

## 1.4.0 - 2026-12-30 - Scenario planning and playback

### Scenario editor
- **Plan coordinated attacks on the chart** — choose attackers, targets and salvos. Schedule an order or estimate a common arrival time for different missiles. Reopen a saved plan to adjust its triggers.
- **Preview missile paths in Playback** — scrub through the planned launches and compare estimated arrivals with unit movement.
- **Organize triggers and messages in the hierarchy** — use + Trigger, drag triggers into named groups and find Translations under Messages just below Mission.
- **Set waypoint orders and inspect weapon ranges** — see orders on the map, add triggered routes from the unit inspector and check range rings for the selected equipment.
- **Move and reshape saved traffic groups** — change side or traffic type, close a route into a circuit and review removals before updating the mission.
- **Edit weather and side relations visually** — set date and time, choose weather effects and adjust day and night colors beside a relations grid.
- **Preview formations and unit changes** — inspect ground sites, turn a unit with the heading dial and adjust station offsets on a labeled range plot.

### Under the hood
- **Refresh the illustrated scenario guide** — follow the new planning, waypoint, traffic and trigger workflows in the manual and README.

## 1.3.0 - 2026-12-28 - Visual trigger logic

### Scenario editor
- **Edit trigger logic with AND, OR and NOT gates** — open Logic, pick a trigger and drag inputs onto gates. Right-click an input to invert it or a gate to change its type. The diagram and When editor update together.
- **Check trigger conditions with live truth tables** — follow a column heading to its condition or a numbered connection to its source. Simplify redundant expressions and review the result before applying it.
- **Arrange connected triggers on a zoomable canvas** — move several triggers at once, snap to the grid and preview connections. Wires follow the selection and take simpler paths around cards.

### VS Code and VSCodium
- **Check and format open INIs in Restricted Mode** — document symbols, folding and the manual work without workspace trust. Trust the workspace to enable indexing, imports and game integrations.
- **Improve shutdown and workspace settings handling** — avoid saving partial indexes on shutdown and use the correct configuration scope when no mesh is active.

### Under the hood
- Verify release downloads before publication and report scan progress in GitHub Actions.
- Update the scenario, 3D editing and linear campaign walkthroughs.

## 1.2.1 - 2026-12-28
- VS Code Marketplace and Open VSX can now receive the verified extension while Windows packages finish their separate scan. This release changes distribution only. Editor features and the bundled reader are unchanged.

## 1.2.0 - 2026-12-28
- Edit carrier and airbase flight decks in Visual Preview. Move takeoff points, lay out straight or curved taxiways and inspect every route together.
- Preview CutOutMesh edits on hulls and submodels.
- Build scenarios on the map. Drag to place units and orient formations, edit equipment and ranges, and convert legacy coordinates to GeoPosition.
- Generate editable civilian traffic from trade routes, fishing areas and air corridors, or import historical ship tracks. Scrub through a preview of default orders and formation movement.
- Edit triggers, conditions, actions and messages visually. Trace trigger connections and apply quick fixes from the Problems panel.
- Track campaign units across missions, manage rosters and edit shared variables. Check branches for unreachable entries, retry requirements and invalid loadouts.
- Preview campaign reinforcement waves, costs and delivery rules. Edit refits, mission rewards and other Sea Power beta settings.
- Support beta scenario maps, weighted unit choices and helicopter refuelling.
- Open the searchable manual beside your work in VS Code or VSCodium. Run **Sea Power INI: Open Manual** or choose **Manual** in Sea Power Projects. Try the heading dial and variable conditions without editing a mission. The text and controls work offline. Images load from GitHub.
- View points of interest within scenario bounds. Open a layer to edit locations on the same chart, extend vanilla airports and ports, or switch to replacement terrain such as Strangereal.
- Start a story page from a vanilla event’s actual layout and reference its installed artwork. Edit the new XML in your campaign without changing the original.
- Get VSCodium, Sea Power INI and SP Theme together in a portable Windows x64 ZIP or a per-user installer.
- Open the Campaign Editor from `campaign.ini` to trace branching missions and events, edit prerequisites and create mission, story page and newspaper entries.
- Author linear campaigns with mission and event completions, Ctrl+click navigation between entries and checks for broken branches, missing files and incorrect mission counts.
- Refresh reference diagnostics and Visual Preview when meshes, materials, textures or INIs change outside the workspace, including installed mods and Workshop dependencies.

## 1.1.0 - 2026-12-18

- Keep copied launchers, guns and radars attached to their moving mounts. A hint flags detached kitbash parts without editing your INI.
- Browse cached vanilla lists in all seven Mesh Browser tabs. Cards fill the window and keep their preview visible until the model appears.
- Share identical mesh buffers and texture previews across resource paths. The editor remembers local matches and rechecks predicted duplicates after loading.
- Show small BlurHash previews on vanilla meshes while the full textures load in Visual Preview and the Mesh Browser.

## 1.0.0 - 2026-12-17

- Launch [SP.ini INI Editor](https://steamcommunity.com/sharedfiles/filedetails/?id=3857779200) straight from the Sea Power Workshop folder. Subscribe to the editor and Keel, then choose **INI EDITOR** from the main menu.
- VSCodium, Sea Power INI and SP Theme ship unpacked and update together through Steam. Your local mods and editor settings stay separate from the Workshop download.

## 0.20.0 - 2026-12-17

### Visual Preview and kitbashing

- Scrub aircraft and deck animations on one timeline. Select Finish together to synchronize clips of different lengths.
- Search My kit and the Mesh Browser, place parts or assemblies with a live preview, and snap to surfaces and mounting points. My kit works in editable model INIs in any folder.
- Browse similar assemblies and new component tags. The browser reuses mesh measurements between sessions.
- Preview models and materials in one editor. Tint individual parts using mod-owned material INIs that reference supported vanilla textures.
- Open Unit Card beside the selected unit. Trace inherited missile properties to source files and look up the aircraft and loadouts that carry a weapon.

### Optimization and diagnostics

- Compare equivalent meshes and reuse verified references while preserving submodel placement.
- Inspect original and fitted collider shapes, compare multi-box fits and replace eligible near-perfect matches with a primitive. Ctrl/Cmd+click opens the collider definition and Shift+click opens the visible mesh.
- Flag aircraft weapon arcs narrower than 5° with a hint.

### Projects and game integration

- Find or create a local mod in Sea Power Projects, with optional Git initialization. The separate Windows x64 Workshop editor bundles VSCodium, SP.ini and SP Theme and adds INI EDITOR to the main menu with Keel.
- Match Hotreload results to individual saves and show reload errors in Problems with the Hotreload 0.2.3 companion.
- Plan named screenshot cameras and preview the framing. Bake batches of in-game PNGs using a compatible Sea Power CLI and Game Bridge.
- Use read-only MCP tools on saved project INIs. Opt in to a live editor session for loadout selection, PNG views and mesh clearance measurements.

### Distribution

- Add the standalone SP Theme, Open VSX publishing support and AGPL-3.0-only licensing for SP.ini.

## 0.19.0 - 2026-12-15

### Build and edit in 3D

- Drag saved parts from **My kit** onto a vessel in the entity editor. SP.ini adds the donor reference, selects the new part for adjustment and lets you undo the insertion in one step.
- Highlight the selected surface with a subtle gold tint by default. Turn it off under Inspect model.
- Preview all objects sharing the same OBJ mesh name, including repeated geometry that previously disappeared.

### INI diagnostics

- Warn when a primary OBJ shadows a same-named mesh in an explicit donor OBJ.
- Warn when a main mesh ignores Scale and offer a Quick Fix to move the mesh into a submodel.
- Flag unsupported texture assignments on the Marmoset cutout diffuse shader.
- Handle axis placeholders in compact animations and move optional LOD checks to VS Code settings.

### Game integration

- Open a local vessel, aircraft or land unit INI in the running Sea Power encyclopedia with Open in Game.
- Show the Hotreload companion version, connection state and reload outcome in the Windows status bar.

## 0.18.1 - 2026-12-13

- Warn about missing English vessel labels and active variant names in INI and JSON dictionaries.
- When a mesh is missing, Quick Fixes suggest other OBJ files containing that mesh and update the affected model reference.
- Quick Fixes rank valid INI values by spelling similarity. A clear match is preferred, while ties leave the choice to you.

## 0.18.0 - 2026-12-13

### Build and edit in 3D

- Open **Sea Power INI: Open Kitbash Mesh Browser** to browse textured donors, switch variants, and find reusable parts. Filter by source, nation, donor type or part tags. Stack similar meshes and expand a subassembly to inspect its parts or copy the complete INI.
- Move, rotate, scale and mirror submodels directly in the entity preview. Edit primitive colliders, preview material tints and undo changes in the INI editor. Packed game assets stay in the game. Kitbashes use INI references.
- Compare aircraft loadouts, scrub animations, check the estimated waterline and hide the controls for a presentation.
- Follow texture warnings to the relevant INI entries, check donor LOD bounds and preview TGA and legacy DDS materials.
- See runway exits in the preview and catch invalid airfield taxi paths in the editor.

### Faster previews and diagnostics

- Reuse parsed INIs across restarts, refresh stale thumbnails after edits and preload the next browser page. The entity viewer requests preview choices and assets together.
- PSPad now uses the shared INI diagnostics.

### Sensor previews

- The INI editor warns when a Search radar has authored viewing arcs. The warning highlights the sector in the sensor definition or unit override.

- Set the global and per-side reaction times for radar previews in VS Code Settings. Enable **Sync Settings With Game** to follow Sea Power's saved values.

- The entity preview's **System arcs** toggle shows sensor viewing angles in teal alongside weapon arcs. Select a sensor to inspect its horizontal and vertical limits.
- Hover `ViewArcs` in an INI to see bearing, elevation and isometric diagrams. For rotating search radar, the isometric sector sweeps at the configured RPM and direction.

### Model import and INI generation

- Export submodels with stock-style section names by default. Each model's sidecar can disable smart renaming or track names by object path. Empty keys default to comments and can also be omitted or written directly.
- Regenerate a model's INI in place. One pair of versioned comments identifies the generated region and preserves hand-written sections outside it.
- VS Code warns when a matching MTL and Sea Power material INI disagree on diffuse texture or base color. Right-click to align them. The recommended fix uses the INI value when present.
- Open FBX previews, hierarchy trees and export panels reload after external saves and Reload Folder. Incomplete saves keep the last usable preview visible and disable stale exports.
- Mesh sidecars can assign a material, material folder and per-part texture overrides for model previews and INI export.
- Exported submodels retain their local rotation when a helper is skipped.
- Generated INI transforms default to four decimal places. Set `seapowerIni.export.decimalPlaces` from 0 to 7 to change the export precision and editor hints.
- Preserve handwritten rows during regeneration and reject stale export plans after edits.

## 0.16.0 - 2026-12-03

- The Problems panel reports a mesh missing from its configured prefabs and offers to point the INI at a prefab that contains it. If a submodel's parent is registered later, the preview places the child at the model root and offers to move the parent earlier.
- The Flight preview draws stock deck zones, shows aircraft heading during taxi and elevator travel, and lets you display elevators colored, shaded, or in wireframe. Hiding Objects also hides taxi and airborne paths.
- Submodel previews check the hull before the alternate model. A quick fix adds a missing .obj extension when a loose file contains the requested mesh.

## 0.15.0 - 2026-11-29

- Open **Supported Code Mods** to check DLL detection and choose Auto, On or Off. **Missing Entry Rules** lets you filter, add and change section or property warnings by unit profile. Both pages are available from Settings and Adjust Imports.

- Open **Adjust Imports** from the Explorer menu to see which projects your INIs use, exclude a donor from static analysis, or add its folder to the workspace for text search. Turn on **Only project** to limit indexing to the first workspace folder. Game and Workshop imports default to read-only. Use their **Access** dropdown to allow edits.

- Expand **Particles** to toggle emitters. **Widget** is the default and shows emission points, bounds, and velocity. Hover an emitter in the INI to see its widget on the hull. Ctrl+click an emitter in the preview to open its INI assignment. The **Objects** checkbox controls object markers.

- Right-click a Blender file and choose **Export Referenced Meshes…** to save the meshes used by project INIs in one OBJ or BLEND. The default format is configurable.

- Ship and submarine propellers turn in their configured directions. Fixed-wing aircraft spin their idle blades during engine startup, then switch to their in-flight propeller meshes.

## 0.14.0 - 2026-11-29

- Unit previews can find stock assets from an open mod INI. The camera frames the hull, and arcs and aircraft markers use a consistent world scale.
- The Problems panel flags distant system placements and allows more room for flight paths. A quick fix can create a missing flight-deck point or remove its index from the list.
- Quick fixes and completion can estimate frontal, side and bottom area from the model silhouette.
- Completion prioritizes missing common properties. Suppressing one adds a commented assignment in its section. Existing header-wide suppressions need a separate comment for each property you want to silence.
- Variant hull-number textures and optical views resolve in more files. Section headers with trailing notes are indexed, and cavitation parameters have unit hints.

## 0.13.0 - 2026-11-29

- The Marketplace screenshot gallery now uses two columns so previews are easier to read.

## 0.12.0 - 2026-11-29

- Choose the graphical INI editor from the editor dropdown to edit sections, categories, colliders, lists and waypoints. Section and property suggestions use bundled vanilla data.
- The Outline groups sections and shows system names, header comments and taxi path endpoints. Click a reference count to see uses, press F2 to rename a declared collider or submodel, or use Ctrl+T to search across files.
- Section tooltips show mesh placement, linked systems, collider layouts and flight deck plans. Hover an angle for bearing and elevation diagrams. Taxi path tooltips highlight the route and its waypoints in yellow.
- Unit previews open in Colored mode to show which meshes belong to each system. INI source links open in the text editor.
- Configure missing-section and property diagnostics. Quick fixes can add missing entries, resolve duplicate keys, correct invalid choices and repair numbered counts. Supported DLL mods can supply additional INI completions and checks.
- The text editor adds formatting, parameter hints, inline completions, material color pickers and divider promotion. Unit hints cover camera distances, vessel speeds, rudder turn rate and trim.

## 0.11.0 - 2026-11-29

- Hangar doors follow aircraft during launch and recovery. Expand **Elevators** to animate each set of doors or park it open or closed.

## 0.10.0 - 2026-11-28

- Select a flight path or deck point to highlight its full route in the hierarchy and follow one aircraft cube. Selecting an elevator path highlights every connected launch and recovery branch. Clear the selection with Escape to see concurrent operations. Toggle the cubes with **Aircraft**. Each elevator set to **Animate** carries its aircraft during launch and recovery. Cubes use the carrier’s taxi speeds and the embarked aircraft’s performance when available.
- Flight-deck traffic shares taxi routes. Departing aircraft free the elevator as they clear it. Returning aircraft wait in the holding pattern for deck clearance.
- Unit hints abbreviate Unity units as `uu`.

- Flight-deck values show unit hints. Ctrl-click an elevator’s launch-point numbers to open their definitions. Static analysis checks flight-deck counts against numbered sections and deck-zone points.

- The INI preview draws meshes while textures load in the background. It caches unchanged assets across reloads and watches the model, material and texture files used by each open preview.
- Taxi, holding and approach paths use a darker blue than deck points.

- Recovery taxi paths continue down the elevator to `DespawnPosition`, or `SpawnPosition` when omitted. The descent follows the platform’s configured lowering animation.

- Toggle individual taxi, holding and approach paths in the hierarchy. Routes are visible from either side of the hull. Hover highlights flight points and paths ahead of the deck underneath. Clicking selects the first item in the tooltip.
- Expand **Elevators** to set each platform independently. Lifts with timed animations cycle by default and appear in blue. Choose a pose to park a lift or inspect a keyframe. Preview notes identify broken animation references.
- Launch and recovery squares rotate with the point’s `Rotation`. A tapered pointer marks the forward edge.
- The INI preview draws deck points as dark blue squares and connects taxi paths through their waypoints. Flight systems are blue, sensors yellow, and weapon arcs orange.
- Search radars and helicopter rotors turn in the INI hierarchy preview. Use **Animations** to pause them.
- The INI preview can filter system markers, colliders and arcs by weapons, flight, sensors or propulsion.

- The INI preview matches Sea Power's X orientation for loose OBJ mounts, including models that use `CORRECT_OBJ_ORIENTATION`.
- Model previews use daylight and authored OBJ normals. Assembled units cast shadows and respect `CastShadows=False`.
- Releases are deliberate: merges collect here, only a pushed `v*` tag publishes ([release-process.md](docs/release-process.md))
- Release notes come from this file instead of GitHub's generated list

## 0.9.31 - 2026-11-27

- INI export, fitted colliders and editor previews; earlier versions: [GitHub releases](https://github.com/SEARATS/sp-ini/releases)
