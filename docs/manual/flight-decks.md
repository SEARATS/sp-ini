# Flight decks and airfields

[Manual](../manual.md) · [Reference](reference.md)

Open an editable carrier or airfield INI in **Visual Preview**. Choose **Edit flight deck** to work on an existing network or **Add flight deck** when the unit has no definition. The editor uses a top-down camera over the model. **Flight** in the main preview is useful for checking the result.

![All 14 taxi paths connecting recovery points, elevators and launch points on a carrier](https://raw.githubusercontent.com/SEARATS/sp-media/dd817b6d7f5e874fb5245f832a1a46c7b8f3e4eb/sp-ini/docs/screenshots/flight-deck-paths.png)

## Build a working route first

For a large airbase, establish one path from a landing point to parking and one from parking to takeoff. Verify both directions with one aircraft before adding the rest of the apron. On a carrier, include the elevator handoff in your first test.

1. In **Deck**, check capacity, crew, timing and ammunition settings. When starting from scratch, make sure the aircraft you intend to test can operate here.
2. In **Stations**, choose a station type in **Place** and click its placement button. Place the station on the model, drag it to align and turn it with the gold handle. Enter precise coordinates and heading in the inspector. Check the vertical position against the surface. Use **Duplicate** for repeated parking positions.
3. Choose the appropriate **Handle** where a station has more than one position. Check allowed aircraft types and station-specific settings, including blocking rules, takeoff and catapult properties where available. A station can have several connected paths.
4. In **Taxiways**, choose **+ Path**. Click a named start, click intermediate bends and finish on a different named endpoint. The arrows indicate travel direction. Create a separate return path if needed. Use **+ Junction** where several paths should meet. Two crossing lines alone do not create a shared endpoint.
5. Switch to **All paths**. Follow the arrows from the landing point through each handoff. Select a path from the plan or the list, then **Fit path** for precise work. Check **Slow**, **Backwards**, **Queue** and clearance on the relevant leg.
6. Apply to the INI and save. Reopen the plan and check the links. Test recovery, taxi, parking and departure in Sea Power before duplicating the layout.

## Round a turn

1. Select one taxi path. Double-click a straight segment to add a waypoint if you need another control point. Drag individual waypoints or edit their coordinates.
2. Choose **Curve**. Pick an existing waypoint to round a corner or a straight leg to bow that segment.
3. Drag the gold handle until the bend stays on the pavement. Adjust the number of points and inspect the preview. Use **Pick another leg** to change the target.
4. Select **Insert curve**. The bend becomes ordinary `Waypoints`. Its endpoints remain in their own sections. Subsequent edits move the sampled points.
5. Return to **All paths**. Moving a shared station or junction affects the paths connected to it. Check adjacent routes and leave room for the wingtips.

[See a six-point bend on an airbase](https://raw.githubusercontent.com/SEARATS/sp-media/16b68c6e6a651461b9db2ed3d93813e906607a6a/sp-ini/docs/screenshots/taxiway-curve.png)

## Air paths and zones

**Air paths** uses a source and route. Select the flight deck for holding or initial departure data, or select the recovery point for its approach. **Edit approach** on a recovery station is a shortcut. Place and order points, check horizontal distances in nautical miles and heights in feet, and check the final approach against the runway heading. Deck-space XYZ fields and air-path fields use different units.

**Zones → Draw zone** starts a polygon. Click at least three corners in perimeter order, undo a corner if necessary, finish the zone and set its purpose. Review deck, runway, parking and no-parking areas for overlaps. Select the polygon to move or reorder corners. Check the height as well as the outline.

## Helicopter in-flight refuelling

Use **HIFR** to position a refuelling hose and the hovering helicopter. An existing HIFR installation can be edited even on a ship without a flight deck.

1. Open the ship's **Visual Preview**. Choose **Edit flight deck → HIFR** or **Edit refuelling** on a refuelling-only unit. Choose **Enable HIFR** if the section is absent.
2. In **Handle**, select **Connection**, **Pickup** and **Station** in turn. Drag each point in the plan and set its height in the inspector. All three positions use the ship's local XYZ coordinates. Check the hose path and hover position in 3D.
3. Enter the supported helicopter IDs in `Helicopters`, separated by commas. Set `Rate` from 0.1 to 10 and `MaxSeaState` from 0 to 6. Apply and save.
4. Open the helicopter and choose **Edit refuelling**. Set its own **Connection** in helicopter coordinates. Check `[HIFR] Enabled=True` on both units. The lower sea state limit applies. Test the pair at that limit and one state above it if possible.

## Trace a taxi route

On **Taxiways**, choose **Trace route**. Set **From** to an elevator and **To** to a launch point. The highlighted route follows the direction of each taxi path through shared taxi points. The list shows the fewest legs and the total horizontal distance. Select a leg to edit it, or choose **All paths** to return without making changes.

Use **Reverse** to check the opposite direction. For a landing, trace from a recovery point to an elevator. A missing route can be intentional on a one-way network. The trace checks connectivity only. Test the aircraft type, queueing and clearance in the game.

## Work on a large network

Use **Fit all** for context, **F** for the current selection, the mouse wheel to zoom and empty space to pan. Select a station and follow its connected taxiways to limit the list. Use **Ctrl+Z** and **Ctrl+Y** in the plan to undo and redo. Finish or cancel the active drawing tool before applying. If you close with unapplied changes, choose **Keep editing** to return or **Discard** to leave. Applying updates the current document. Save the INI separately.

---

[Next · Scenario map and units](scenarios.md)
