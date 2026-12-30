# Scenario map and units

[Manual](../manual.md) · [Reference](reference.md)

Open a mission INI in **Visual Preview** or run **New Scenario…**. Keep the left hierarchy open to see sections, formations, messages and triggers. The inspector edits the current selection. The **Source** button takes you back to the INI. Apply or discard pending form edits before switching tools.

**Mission** comes first in the hierarchy. **Messages** holds individual popups and a **Translations** subtree for the language sections. Choose a message to edit its formatted fields or open a language section to review all of its keys. The message count excludes translations. Search finds keys and translated text inside collapsed groups.

![The mission hierarchy with a message and its language section visible](https://raw.githubusercontent.com/SEARATS/sp-media/f61ebb2fad562d6dedd13ae95c1ee4126e113ff0/sp-ini/docs/screenshots/scenario-hierarchy.png)

## Set the play area

Use **Fit units** to find the action, **Fit bounds** to see the play area and **Fit all** for context. Zoom out for the globe and back in for the local chart. Hover land to check elevation where terrain data is available. Use the line and circle beside the scale for a distance and a radius. Both measurements can stay on the chart. Remove each with its own ×.

When bounds are missing, the editor warns and draws a suggested area. The outline is a preview until you edit and apply it. Select a corner, adjust the area and choose **Apply play area**. Check outlying aircraft, approach routes and reinforcements before deciding how much space to include.

- **Keep existing center** preserves the origin used by relative coordinates. This is the simplest choice when only the extent needs changing.
- **Recenter and preserve positions** adjusts supported relative coordinates for the new origin. If conversion is blocked, inspect the indicated section or keep the center. Check positions before and after.
- For older units use **Convert to GeoPosition** on the selected unit or **Convert Unit Positions to GeoPosition** for resolvable positions. Moving a unit writes `GeoPosition`. Review any entries that still have relative or generated placement.

## Map layers and points of interest

A port can have its own exit offshore. Select the port and use **Add exit on map** to set one. **Fit port and exit** frames both points. Drag the gold diamond to move just the exit. The distance and bearing run from the port to its exit.

For cities, **Show as** controls the marker. A city can display both Port and Airport. Enter the actual section IDs in **Port IDs** and **Airport IDs**. Follow the **Open** links to check matching sites on the active map.

Click a site marker in a scenario to inspect it without changing your unit selection. **Override in mod** looks for a local replacement or a simple extension of the same layer. If needed, choose a new INI in your mod's `campaigns` folder. Check the destination and section, then pick a position on the map or enter coordinates. Apply opens the edited INI beside the scenario. Undo in that text editor to restore the old position. Save the local file when ready.

Use **Map layers → Review sites** to check visible layers or all loaded layers. Search by site, country or file. Open a result to locate it, or use its file icon to jump to the source line. Coordinates, duplicate IDs and references are checked separately from terrain hints. An airport gets a hint only when the center and four neighboring samples are all below −5 m. Mixed port and airport sites are excluded. Missing terrain is marked unknown. Review never moves sites.

1. In **Map layers**, check **Map source**. On a custom map such as Strangereal, index the terrain mod and confirm its coastline and points line up before placing units. If only adding airports to the standard map, keep the base terrain. In a POI editor this choice is remembered for the current file in your workspace. Your open layer stays editable when you switch maps. A same-path replacement hides the original file. A simple `#!extend` keeps untouched sites and can inherit coordinates, nation and display roles. Select a modified site and follow its original location link to compare files.
2. **Load background data** controls the mission's background data. Enable individual files or turn on **Auto** to choose files containing points inside the play area. Set bounds first. Use **Update layers** if offered after changing bounds or content. Turn Auto off for individual control.
3. Switch between the prefix tree and a flat list. Counts refer to points inside the scenario bounds. Mission file checkboxes edit the scenario. Entries marked **preview** affect display only. **POIs** toggles the chart overlay.
4. To edit a dataset, open it from its row or run **Open Points of Interest…**. For stock data use the new-file icon to extend that layer in a local mod. A matching ID in the same target layer shadows the original. Give a new location its own ID.
5. Right-click the map to add a location or move the selected one. Use **Pick on map** for a position field. Check the name, kind, coordinates and other fields, then save the layer. Reopen the mission and verify both the marker and the layer selection.

## Add a unit

Use **+** beside a task force or **Add → Unit**. On a wide window the four Add actions have separate buttons. **+** beside Neutral opens [Traffic](traffic.md). To place just one neutral ship, select **Unit** and set its side to Neutral.

1. Search by name or internal ID. Choose the category and side. Use **Load roster…** if you already have a roster. Class and variant labels can replace IDs as the index fills in.
2. Select a result to enter placement. Check the thumbnail, model and variant. The cursor shows the map symbol. Click to place or drag from the intended position to set heading. Placement stays active for repeated additions. Close it when finished.
3. Select a placed unit. Adjust **Heading** with the dial or number, then check latitude, longitude and height. Expand **Status** to inspect activation. Set the telegraph and add waypoints. Right-click a unit for **Add waypoint…**, lock, enable, duplicate, source and removal actions.
4. Use **Text mode** to inspect the entire section, including raw lists and conditional expressions. Apply changes and save. For repositioning, unlock the position first.

## Choose between units at spawn time

Select a placed unit and open **Properties → Type**. Use **+ Add alternative** to create a choice. A simple comma list gives equal chances and shares the placement's variant and loadout. **Set weights** turns an existing simple list into editable rows. Choose each row's variants or squadrons, loadout and weight. Use `/` to separate specific variants. Use `Default` or `Random` by itself.

Weights of 3 and 2 give 60% and 40%. Zero excludes a row and at least one weight must be positive. The preview shows the highest-weight alternative, with ties going to the first row. Sea Power makes the actual choice. For aircraft, **Flight count** can set `Count=1` through `Count=12` per row.

Use **Remove** until one row remains and **Use fixed type** to return to a single identity. Check the shared variant and loadout before linking that unit across [campaign missions](campaigns.md#track-a-unit-across-missions).

## Set scenario and weather properties

Under **Mission**, select **Environment**. Use the date and time pickers, check local time conversion, and set sea state, wind direction and clouds. Tick the individual weather effects you want. Clear every effect to remove the weather entry on apply. **Automatic** restores the fog default. Leave initial zoom blank to use the game default. Expand **Scenario bounds** at the bottom to inspect map fields.

Use **Add property** for any extra fields. Set `ScenarioAuthor` and `ScenarioType` (Historical or Fictional) in **General**. In **Environment**, include `Fog` in `Weather` before choosing `FogAmount` from 0 to 4. On aircraft and helicopters, `OnboardFuelState` and `CargoFuelState` take whole percentages from 0 to 100. Check both when planning refuelling flights.

Open **Sides** and use **+ Side** to add another participant. In **Relations**, select a cell to change the relationship for both directions. F means friendly, N neutral and H hostile. Italics indicate an inherited value. Check the player, enemy and neutral assignments in **Mission** separately.

![Weather, day and night colors and the relations grid](https://raw.githubusercontent.com/SEARATS/sp-media/f61ebb2fad562d6dedd13ae95c1ee4126e113ff0/sp-ini/docs/screenshots/scenario-settings.png)

The two color pickers set `Side1MapColor` and `Side1MapColorNight`, replacing 1 with the side number. The preview prefers the night color and falls back to the day color. Set `MissionBriefingMapTheme` to Auto, Light or Dark in the relevant language section. Check marker contrast in both themes.

## Add sides, zones and operations

The **Item** selector in **Add → Unit** also creates non-unit sections. Choose the item before trying to place it. Items with a location use **Place on map**. Others add a named section.

| Item | What to edit after adding it |
| --- | --- |
| Side | Choose a unique ID. Review **Sides → Relations** and the player, enemy and neutral assignments in **Mission**. |
| Formation | Choose a leader and at least one other existing member. Use Stations to adjust the result. |
| Trigger or Objective | Set conditions, localized labels and outcome actions. [Build a mission objective](logic.md#connect-an-objective-to-the-result). |
| Zone, Symbol or Anchor | Check side, position and label. Adjust the deployment rectangle, map visibility or aircraft recovery radius for the selected kind. |
| PatrolZone | Check its center and perimeter. Set patrol altitude, attached units and supporting airbases. |
| CivilianRoute | This game-managed operation starts disabled. Set the owner, unit types, endpoints, intervals, limit and waypoints before enabling it. Use [Traffic](traffic.md) instead when you want to generate individually editable units up front. |

## Waypoint orders and aircraft launches

Open the selected unit’s waypoints and expand **Orders** for a point. Choose a speed, weapons status or return order. **None** clears that order. Open **Sensors** or **Attack** to edit more detailed orders. Select the required target, quantity or recovery point. For sensors, leave unaffected channels at **Unchanged**. Choose **Apply orders**, then apply the section. In text mode the route uses pipes between points and slashes between orders at a point.

Hover a waypoint on the chart to read its orders. **Triggered route** beside **+ Waypoint** creates a route assigned at a mission time or after another trigger. Toggle **Trigger routes** on the map to show or hide these paths. For attacks coordinated across units, use the [attack planner](traffic.md#plan-an-attack).

For an aircraft or helicopter operation, compare **Launch queue** with the mission clock. Check **SpawnFrom** and the allowed aircraft against the host’s embarked wing. The queue shows scheduled attempts. Activation, readiness and capacity can delay departure.

## Move and inspect

**Shift+click** adjusts the selection. **Shift+drag** selects an area. Dragging previews all selected units together. Hold **Alt** to move their routes too. With a unit active and focus outside a text field, **Ctrl+C** and **Ctrl+V** copy and paste a unit. Review its new ID and references. Use **Remove unit…** to check dependencies before deletion.

Choose **3D Edit** for terrain and local placement. Switch between **World** and **Local** transform axes. Use **F** to center on the selection or pick the unit in the hierarchy. Check altitude against land and water. Return to the chart to review the formation and routes at mission scale.

## Place and station a group

1. In **Group**, search the library. Filter by US, USSR, Saved, Scenarios or Campaigns and by ships, aircraft or ground. Turn off **Hide single ships** to find a one-ship preset. **Hide fictional groups** filters out authored and fictional groups. You can also import `groups.ini`.
2. Check the source and missing members. An inferred ground site groups nearby units for reuse. Verify its composition against the source mission. Expand a member to adjust its unit ID or variant. Uncheck members you do not need.
3. Set the side, pattern, spacing and heading. Leave **Start in group** checked to create a mission formation or clear it for independent units. Position the leader on the chart and drag to rotate the preview. Check the whole footprint, then place the group.
4. To customize offsets after placement, select the formation or multiple units and open **Stations**. Toggle the arrow or compass for **Heading up** or **North up**. Choose **Fit all stations**, read the range rings and drag a member or enter a range and bearing. Check the leader and member offsets before applying. Look in the hierarchy under the owning side to find the group again.

## Equipment and ranges

On a placed unit or formation, open **Equipment & ranges**. For a formation, pick the member to edit. Inspect the resolved definition, year, variant, loadout and any overrides. Check mission stores, ready aircraft and launch tasks where available. Restore defaults when an override is present. Confirm the available wing and loadout for each task.

Expand **Nominal ranges**, choose a scope and systems, then **Fit rings**. When a weapon has a published minimum and maximum, check both ends of the range. Wait for equipment resolution. An unresolved definition or missing fixed position can prevent a ring appearing. A nominal ring shows distance only. Terrain, target type, sensors, firing arcs and game behavior affect actual engagements.

## Draw mission graphics

New scenarios use `FormatVersion=2.0.0`. In this format, the chart writes drawings and zones together into `[MapContent] Data`. Edit them on the chart and check the result after reopening the mission. The encoded data can change in a single long line. Keep `[MapSave]` separate. Older missions can retain their existing section-based drawings. If the editor reports unreadable map data, recover the original value from a backup before editing.

Use **Drawing** for a line, circle, label, threat arrow or polygon. Choose the side, label and color, then place the requested points on the chart. Check the result with the intended side selected. Use the ruler tools for temporary measurements.

---

[Next · Traffic and playback](traffic.md)
