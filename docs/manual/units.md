# Units and kitbashing

[Manual](../manual.md) · [Reference](reference.md)

## Inspect a unit

Open the unit INI and choose **Visual Preview**. Use the entity and variant selectors to pick the exact configuration. Check **Model sources** if a mod and vanilla define the same item. Orbit and zoom, use **Fit model** to recover a lost view, then expand the hierarchy. Toggle meshes, colliders and objects independently. Hiding an item in this view leaves the INI unchanged.

![A destroyer with its hierarchy, weapon coverage and collider inspection visible](https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/ship-inspection.png)

- Select a weapon system to inspect its position and firing arcs. Hover a part for identification. **Ctrl+click** opens its source section. **Shift+click** a collider to open the collider definition. Check parent orientation before changing an arc.
- Follow a mesh, material or sensor from the text editor by hovering or opening the reference. The radar example uses the selected side's reaction time. Gold markers show sample checks during rotation. Adjust [sensor hover settings](reference.md#sensor-hovers) or enable **Sync Settings With Game**.
- On aircraft, compare the bare model and each **Loadout**. Check stores from the nose, side and underside. Under **Animations**, select multiple clips, enable **Finish together** and scrub through the whole motion. Check gear clearance and wing sweep between endpoints. [Aircraft examples](../gallery.md#aircraft)
- Use **Flight** to inspect routes and recovery points on a carrier. [Edit flight deck](flight-decks.md) opens a separate plan view for authoring.
- Turn on `seapowerIni.entityPreview.checkLods` for a lower-detail check. Inspect **Preview notes** for missing levels and large size changes. Disable the check when repeated refreshes are slow.

## Trace a system

Expand **System links** in Visual Preview. Choose a sensor, weapon, decoy or magazine, or select its mount or collider in the hierarchy. Follow a link to select the other end. **Source** opens the selected section.

For example, try `land_units/wp_sam_site_sa-2.ini`. Choose **WeaponSystem1**, follow **SensorSystem3**, then use **Used by** to see the launchers that name this sensor. Return to a launcher and open its magazine to check the ammunition and count. The inventory comes from the unit definition. A mission can override it.

**Unlinked** means the preview has no corresponding section. **Mesh only** offers a unique mesh-name match for inspection. Check the INI before changing a reference. Only explicit section links count toward **Used by**.

## Read a unit from the hull outward

For a worked example, open `vessels/usn_ddg_kidd.ini` as a reference. Compare the following layers before changing an attachment in your own unit.

1. **Geometry.** Under `[Models]` follow the resource folder, root, mesh, damaged mesh and material. The root identifies the container. A mesh selects an object inside it. Inspect both normal and damaged appearances when available.
2. **Attachments.** Under `[Submodels]` follow the numbered entries to their named sections. For example, `SubModel6=Rudder_1` identifies a section, not a filename. Check the parent and transform there. Register a parent before its children. If a child appears at the hull origin, check ordering and the spelling of the parent first.
3. **Systems.** Follow the sensor and weapon assignments to the parts they use. Turn on **System arcs** and inspect the horizontal and vertical limits. Hover `ViewArcs` for bearing, elevation and isometric diagrams. Rotating search radars can warn about authored sectors. Aircraft weapon arcs narrower than five degrees receive a hint. Check whether the narrow arc is intentional.
4. **Effects.** Expand **Particles** and use **Widget** to see emitter origins, bounds and velocity. Ctrl+click the emitter to inspect its assignment. Check propeller and rudder motion, the estimated waterline and the moving part’s clearance. Use **Inspect model** to turn off the selected surface tint when checking colors.

## Check measurements and weapon readiness

When reviewing a hull, hover over `FrontalArea`, `SideArea`, `BottomArea` and `Volume`. Positive values in `[Measured]` can supply the effective measurements. Check those overrides before adding apparently missing `[General]` fields.

In a numbered `[WeaponSystem1]` section, use completion for `EarlyLoad`, `AirReadyTrainPosition` and `AirReadyElevationAngles`. Check the Boolean and numeric values in **Problems** and verify the ready position in Sea Power. For helicopter support, see [in-flight refuelling](flight-decks.md#helicopter-in-flight-refuelling).

## Follow an aircraft loadout

Open `aircraft/usn_f-14a.ini` and find `AvailableLoadouts` under `[WeaponSystems]`. Select `AirToAirLongRange` in the preview. Trace `[WeaponSystem1AirToAirLongRange]` and `[WeaponSystem2AirToAirLongRange]`. A station number belongs to a particular weapon system. A loadout can therefore use `Station1` in more than one section.

When changing a loadout in your own aircraft, check the name in the available list, the matching sections for each affected hardpoint system, the station assignments, rack suffixes and date-dependent ammunition references. Keep untouched loadouts available. Check the service date, ready-up and cooldown settings. Preview the new combination with gear extended and retracted. Test the actual stores, loadout name and rearming in a mission.

[Compare loadouts and animation clips](../gallery.md#aircraft)

## Trace a definition

Open **Preview Unit Card** on a supported INI. Follow an equipment entry such as a radar in **Sensors & EW**, then open its source. Inspect inherited properties and contributing files before changing a shared definition. A change high in the chain may affect several units. On an ammunition card, aircraft compatibility comes from indexed hardpoints and loadouts. A result across service dates does not guarantee the loadout is available in your mission year.

## Fit an assembly

1. Start with an editable copy of a unit definition and enable its dependencies. Choose **Edit parts**. Select the parent of the assembly so the attached parts follow it.
2. Open **My kit** or **Open Kitbash Mesh Browser**. Browse hulls, aircraft, munitions, ground vehicles, statics or subassemblies. Filter by name. A blurred thumbnail is a loading preview. Wait for the model and textures before judging the fit. If textures fail, refresh the library and check the source.
3. In **Subassemblies**, try `asroc_mount`. Inspect the parent and four boxes. Use **Add to kit** for the selected part or **Copy assembly INI** to carry the full hierarchy. Drag a saved part from **My kit** onto the destination surface. With a manual paste, check for name collisions and update parent links and section counts.
4. Position the part on the destination. Use the surface placement and snapping controls for an initial fit. Switch between **Local** axes for movement along the part and **World** axes for alignment to the scene. Use numeric values for precise spacing. Mirroring reflects across the parent origin and requires a complete local section.
5. Inspect the assembly from several directions. **Reset** abandons pending edits. **Apply to INI** writes them to the document. Save, reopen and check the parent, mesh and material references.

![Positioning a launcher with its children attached](https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/kitbash-editing.gif)

A visible launcher is only the model. Check the unit's weapon systems, ammunition, sensors, fire control, colliders and animation references separately. A visual kitbash can reference game or donor resources without including them in the mod.

## Change appearance

Open a material INI or Unity `.mat` in **Visual Preview** to inspect its properties and maps. For a text-serialized Unity material, keep each texture’s `.meta` file alongside it so GUID lookup can resolve it. A problem reported against the material can affect every unit using it.

Select an editable mesh with a supported local material assignment. Use the color picker or enter a six-digit hex value. **Apply to INI** creates or reuses a separate `tint_*.ini` and updates the selected assignment. The root model supports color changes only. Verify the new file and the assignment together. Other users of the original material retain their color.

Supported stock materials keep references to their standalone textures. An unavailable picker can mean an embedded texture, unsupported shader, transformed texture or ambiguous path. Check for a Marmoset Bumped Specular IBL material or its Self-Illumin variant. For a local INI and MTL disagreement, select **Fix Material Mismatch…** and check which file the proposed change will update.

With Anchor Chain Expansion Pack support, the preview can display `CutOutMesh`. Compare the cutout against the hull and inspect collision separately. The source geometry remains intact. The mod that implements the effect must be present in game.

## Review collision and mesh reuse

To adjust an existing primitive, choose **Edit parts** and select it from **Colliders**. Set its position and rotation, then check its size in model units. A mesh’s scale is a multiplier. A collider’s size describes the shape itself. Compare wireframe and shaded views before applying.

In **Collider Fit**, **Ctrl+click** on a fit opens the collider definition. **Shift+click** follows the overlapping visual mesh when available. These shortcuts differ from the ordinary unit view.

**Open Collider Fit** on the unit. Isolate a candidate and compare the original outline with the fitted primitive. Check the extra volume at corners, decks and adjacent compartments. A box-shaped outline may still come from a mesh. Follow the source and check its definition. Review hull and moving parts especially carefully. Use **Replace Mesh Collider with Fitted Primitive** only after checking the change, then inspect the resulting section and repeat the visual check.

**Find Similar Meshes** helps compare candidates. For verified duplicates, **Normalize Mesh References…** can redirect references and adjust transforms. Review each edit for placement, orientation and material. Keep distinct meshes if they serve different roles. Recheck the preview before removing anything from your own asset folder.

---

[Next · Model files and export](models.md)
