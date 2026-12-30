# Sea Power INI gallery

[README](../README.md) · [Ships](#ship-editing) · [Models](#model-inspection) · [Unit cards](#unit-cards) · [Cameras](#screenshot-cameras) · [INI editing](#ini-editing) · [Aircraft](#aircraft) · [Local mods](#local-mods) · [Campaigns](#campaign-stills)

## Ship editing

Select the ASROC mount in **Edit parts** to move all four launcher boxes together. Ctrl+click the mount in the preview to open its section in the ship INI.

[![Compare the mount and its INI][ini-editor]][ini-editor]

## Model inspection

Fold an OBJ in the text editor and hover over an object name. The hull wireframe on the left belongs to the tug on the right. The orange box marks the wheelhouse collider.

[![An OBJ hull hover beside the shaded tug, individual model parts and collider][obj-inspection]][obj-inspection]

| Inspect the wireframe and texture | Check a material and its maps |
| --- | --- |
| [![Inspect the wireframe and texture][mesh-hover]][mesh-hover] | [![Check a material and its maps][unity-material]][unity-material] |

| Jump from a repeated part to its INI template | Shift+click to open a collider definition |
| --- | --- |
| [![Jump from a repeated part to its INI template][hierarchy-definition]][hierarchy-definition] | [![Shift+click to open a collider definition][preview-definition]][preview-definition] |

| View a mesh collider | Compare sphere sizes |
| --- | --- |
| [![View a mesh collider][mesh-collider]][mesh-collider] | [![Compare sphere sizes][sphere-colliders]][sphere-colliders] |

Add **Box collider** or **Sphere collider** tags in **Export INI Data…** to fit colliders to individual parts.

[![Check generated box and sphere colliders][wrapped-colliders]][wrapped-colliders]

## Unit cards

Open **Preview Unit Card → Sensors & EW**. Choose **SPS-40B** and then **Open source INI** to jump to its radar definition.

[![Following the SPS-40B radar from a Spruance unit card to sensors.ini][sensor-source]][sensor-source]

## Screenshot cameras

Set the angle, distance and frame in the INI. Choose **Display options → Show cameras** to see the rig on the left. **Bake Screenshots in Game** produced the matching view of USS Kidd on the right.

[![Kidd camera settings and preview rig alongside the matching in-game screenshot][camera-comparison]][camera-comparison]

## INI editing

Use the Outline to jump between sections, fold entries you are finished with and check units beside numeric values. Press **Ctrl+Space** for completions.

[![Outline, folded sections, unit hints and the ArmorType completion in a destroyer INI][ini-editing]][ini-editing]

| Check a firing arc | See a mount in context |
| --- | --- |
| [![Check a firing arc][angle-hover]][angle-hover] | [![See a mount in context][system-hover]][system-hover] |

| Review mod dependencies in **Adjust Imports** | Check the entire workspace with **Analyze INI Files…** |
| --- | --- |
| [![Review mod dependencies in **Adjust Imports**][adjust-imports]][adjust-imports] | [![Check the entire workspace with **Analyze INI Files…**][workspace-analysis]][workspace-analysis] |

## Aircraft

Compare the F-14A's Ferry and AirToAirLongRange loadouts from the same angle.

[![Ferry and AirToAirLongRange loadouts on the F-14A][loadouts]][loadouts]

Select multiple clips under **Animations**, turn on **Finish together** and drag the slider. Here the F-14A’s wings, flaps, landing gear and gear doors move together.

[![Scrubbing four F-14A animation clips together][gear-scrubbing]][gear-scrubbing]

## Local mods

Press **Ctrl+Shift+P** and choose **Sea Power INI: Open Local Mod…** or **Sea Power INI: Create Local Mod…**.

[![Finding local mods and setting up Coastal Patrol with Git initialization selected][new-project]][new-project]

## Scenario and campaign stills

Select an image to inspect the [scenario editor](../README.md#scenario-editor) or [campaign editor](../README.md#linear-campaign-editor) at full size.

| Coordinate arrivals | Edit two traffic routes |
| --- | --- |
| [![Attack planner][attack-planner]][attack-planner] | [![Saved traffic group][traffic-group]][traffic-group] |

| Mission and messages | Weather and side relations |
| --- | --- |
| [![Translations under Messages][scenario-hierarchy]][scenario-hierarchy] | [![Environment and Sides][scenario-settings]][scenario-settings] |

| Inspect range rings | Position a unit in 3D |
| --- | --- |
| [![Inspect range rings][scenario-map]][scenario-map] | [![Position a unit in 3D][scenario-3d]][scenario-3d] |

| Read trigger conditions | Edit a newspaper headline |
| --- | --- |
| [![Read trigger conditions][scenario-triggers]][scenario-triggers] | [![Edit a newspaper headline][event-editor]][event-editor] |

[adjust-imports]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/adjust-imports.png
[angle-hover]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/angle-hover.png
[camera-comparison]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/camera-comparison.jpg
[event-editor]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/event-editor.png
[gear-scrubbing]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/gear-scrubbing.gif
[hierarchy-definition]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/hierarchy-definition.png
[ini-editing]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/ini-editing.png
[ini-editor]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/ini-editor.png
[loadouts]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/loadouts.png
[mesh-collider]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/mesh-collider.png
[mesh-hover]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/mesh-hover.png
[new-project]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/new-project.gif
[obj-inspection]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/obj-inspection.png
[preview-definition]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/preview-definition.png
[scenario-3d]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/scenario-3d.png
[scenario-map]: https://raw.githubusercontent.com/SEARATS/sp-media/f61ebb2fad562d6dedd13ae95c1ee4126e113ff0/sp-ini/docs/screenshots/scenario-map.png
[attack-planner]: https://raw.githubusercontent.com/SEARATS/sp-media/f61ebb2fad562d6dedd13ae95c1ee4126e113ff0/sp-ini/docs/screenshots/scenario-attack-planner.png
[traffic-group]: https://raw.githubusercontent.com/SEARATS/sp-media/f61ebb2fad562d6dedd13ae95c1ee4126e113ff0/sp-ini/docs/screenshots/scenario-traffic-groups.png
[scenario-hierarchy]: https://raw.githubusercontent.com/SEARATS/sp-media/f61ebb2fad562d6dedd13ae95c1ee4126e113ff0/sp-ini/docs/screenshots/scenario-hierarchy.png
[scenario-settings]: https://raw.githubusercontent.com/SEARATS/sp-media/f61ebb2fad562d6dedd13ae95c1ee4126e113ff0/sp-ini/docs/screenshots/scenario-settings.png
[scenario-triggers]: https://raw.githubusercontent.com/SEARATS/sp-media/f61ebb2fad562d6dedd13ae95c1ee4126e113ff0/sp-ini/docs/screenshots/scenario-triggers.png
[sensor-source]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/sensor-source.gif
[sphere-colliders]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/sphere-colliders.png
[system-hover]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/system-hover.png
[unity-material]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/unity-material.png
[workspace-analysis]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/workspace-analysis.png
[wrapped-colliders]: https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/wrapped-colliders.png
