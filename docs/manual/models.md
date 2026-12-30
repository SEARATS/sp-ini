# Model files and export

[Manual](../manual.md) · [Reference](reference.md)

## Inspect the source model

Use your own source files or ones you have permission to redistribute. The kit browser and stock preview supply visual references. Keep packed game assets in the game.

| File | What to inspect |
| --- | --- |
| OBJ | Open **Preview OBJ**. Compare shaded and wireframe views. Fold object and group blocks in source and follow named objects to their lines. Check the adjacent MTL and texture paths. |
| FBX | Inspect the hierarchy, parent transforms and pivots. Binary and ASCII models are supported. Pick the parent that contains the parts you intend to export. |
| BLEND | Set `seapowerIni.blenderPath` if detection fails. **Preview Blender Scene** shows the saved static scene. Save in Blender to refresh. Check procedural materials and animation separately in Blender. |

Check object scale and origin with one known dimension before generating a whole ship. An OBJ carries model-space vertices. Its exported offsets start at zero. FBX and Blender use local hierarchy positions. Inspect a child under a rotated parent before applying offsets throughout a rig.

## Pick an output

| Goal | Action |
| --- | --- |
| Export a saved Blender scene | Right-click the BLEND file and use **Export Blender Scene as OBJ…** or **Export Blender Scene as FBX…**. |
| Keep only the Blender meshes referenced by your INIs | Use **Export Referenced Meshes…** and check the references. The default format is OBJ. BLEND is also available. |
| Describe a model in an existing or new unit | Choose **Export INI Data…** and review the planned sections. |
| Generate just the children of an FBX parent | Choose **Generate Submodels and Colliders…** from the hierarchy or **Generate from Model Hierarchy…** from the INI reference. |
| Copy a hierarchy or only collisions | Use **Copy Hierarchy as INI** or **Copy Colliders as INI**. Start from a tree row to limit the branch. |

## Turn a rig into INI sections

1. Open **Export INI Data…**. Start with a small branch. Toggle meshes, colliders and transform helpers, then assign object roles. Check automatic collider, damage and LOD tags. Name patterns are suggestions. A visual mesh can also have a fitted **Box collider** or **Sphere collider** tag.
2. Expand **Rig preview**. Check shaded meshes, wireframe collisions and **Parent links**. Verify that rotating a mount would turn its children around the expected pivot.
3. Inspect the planned INI. Confirm unique section names, attachment points, materials and list numbering. Role changes in this panel apply to this export. Use **Tags** to adjust one mesh or change `seapowerIni.meshFlags` for recurring name patterns.
4. Copy the output, open a new INI tab or target an existing file. For the existing file, review the diff and apply. Save after checking the generated references. Open **Visual Preview** from the target INI to test the actual result.

![Object roles, rig and proposed sections in Export INI Data](https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/export-ini.png)

For the smaller hierarchy generator, choose a parent and set each child to **Submodel**, **Collider** or **Skip**. File mode offers an undoable diff. Clipboard mode leaves numbering and insertion to you.

## Bind aircraft controls

In **Export INI Data…**, keep each moving part as a **Mesh** and expand **Aircraft flight controls**. Add an aileron, elevator, rudder, speedbrake, spoileron or elevon, then choose its mesh. The order of the rows within each type determines the numbering. Ailerons, spoilerons and elevons can specify a side. Flaps use separate animations.

Check each axis in **Rig preview**. Select a control and drag the slider between its minimum and maximum deflections. Double-click to return to zero. Mirrored surfaces can have reversed limits. Leave the base angle blank to use the model's rotation. This checks pivots and travel only.

Under **Planned INI**, check that each `_Model` points to the exported submodel section. The exporter keeps `[FlightControls]` outside the generated mesh block so refreshing meshes preserves the controls. If your target already has different controls, use **Back to generated INI** and compare the bindings before adding them by hand.

## Diagnose a broken import

- **Parts displaced twice** — compare baked OBJ positions with the INI offsets. For a hierarchy, check whether a transform was applied at both parent and child.
- **Whole model missing** — check the root filename, resource folder and selected model source before changing individual mesh names.
- **Geometry present but untextured** — set a distinctive missing-texture color. Compare the model material, MTL, INI and texture filenames. Open the material in **Visual Preview** and follow any missing texture warnings.
- **Wrong collider chosen** — check the source object name, overrides and export role. Test a single branch before regenerating the whole model.

---

[Next · Flight decks](flight-decks.md)
