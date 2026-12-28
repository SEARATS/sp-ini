# Sea Power INI manual

[Project and downloads](../README.md) · [Commands and settings](manual/reference.md) · [Troubleshooting](manual/testing.md#troubleshooting) · [Screenshot gallery](gallery.md)

**New to modding?** [Build a small mission in a local mod](manual/first-mod.md). You can finish that exercise with the installed game, an editor and a few stock units. You can leave Blender and the game bridge until you need them.

This manual follows the extension in this checkout. If you are using a published build, check its version against the [changelog](../CHANGELOG.md). The visual workflows use VS Code or VSCodium. [Notepad++](../notepadpp/README.md) uses the language server through NppLspClient.

## Find a task

| I want to… | Start here |
| --- | --- |
| Install the editor, create a mod, choose a file layout or share a submod | [1. Your first mod](manual/first-mod.md) |
| Get completions, trace a reference, resolve errors, configure imports or support a code mod | [2. INI editing and checks](manual/editing.md) |
| Inspect a ship, aircraft or land unit, fit parts, tint a material or check a collider | [3. Units and kitbashing](manual/units.md) |
| Bring in an OBJ, FBX or Blender scene and generate INI sections | [4. Model files and export](manual/models.md) |
| Lay out an airfield or carrier, connect stations and build a taxi curve | [5. Flight decks](manual/flight-decks.md) |
| Set the play area, edit terrain layers and POIs, place units and formations or draw on the map | [6. Scenario map and units](manual/scenarios.md) |
| Generate shipping, fishing boats or air traffic, import AIS tracks or preview orders | [7. Traffic and playback](manual/traffic.md) |
| Build triggers, combine conditions, assign actions or edit messages | [8. Mission logic](manual/logic.md) |
| Author branches, edit campaign settings, manage variables, fleets, rosters and persistent losses | [9. Linear campaigns](manual/campaigns.md) |
| Create a story page, change a layout, localize an introduction or debug an event | [10. Events and translations](manual/events.md) |
| Run a test, set up screenshot cameras, automate checks or diagnose missing content | [11. Testing and tools](manual/testing.md) |
| Find a command, setting, shortcut or default | [12. Reference](manual/reference.md) |

## Which file do I open?

| Source | Entry point | What to check |
| --- | --- | --- |
| Unit INI under `vessels`, `aircraft`, `land_units` or `biologic` | **Visual Preview** | Model, variant, hierarchy and attachments |
| Mission INI | **Visual Preview** | Scenario chart and mission sections |
| Campaign definition | **Open Campaign Editor** | Entry graph and the files it references |
| Event XML or XAML | **Open Event Editor** | Layout, text and image references |
| POI dataset | **Open Points of Interest…** | Locations and layers on the selected map |
| Model file | Open the file or use its Explorer menu | Object hierarchy, geometry and export roles |
| Screenshot INI | **Visual Preview** | Camera markers and framing |

## Before you apply an edit

Work in a local mod. Keep the game and subscribed mods available as references. When a panel has **Apply changes** or **Apply to INI**, review the pending edits, apply them, then save the affected documents. Some chart gestures edit the document directly. Check the source diff before saving, especially after a rename, bulk conversion, import or regeneration. A campaign operation can touch several files.

Use the editor to check structure and preview intent. Run the mission in Sea Power to confirm game load order, AI behavior, trigger timing, deck operations and campaign progression.
