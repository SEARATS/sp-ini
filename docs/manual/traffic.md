# Traffic and playback

[Manual](../manual.md) · [Reference](reference.md)

## Draw a trade route

1. Set [mission bounds](scenarios.md#set-the-play-area) first. Choose **+** beside **Neutral** or open **Add → Traffic**. Use **+** beside **Saved traffic** for a new group. Give it a name such as `Harbor traffic`.
2. Choose **Trade route** and check the side. A blank route starts ready to draw. Click the chart for a starting point and each bend. **Enter** finishes. Drag points to adjust the track.
3. Set **Count** to 5. Choose **Both directions** for traffic traveling both ways. **Width ± NM** allows lateral variation on each side of the route. Reduce it in narrow channels.
4. Select a unit pool. Use role filters to find cargo ships, tankers, passenger vessels or fishing boats. Check the seed, telegraph and direction. Inspect the preview and run **Check terrain**. A clear start does not guarantee every bend clears land.
5. Choose **Generate group**. Find the named group under Neutral. Close the panel and use **Playback** to check separation through the turn.

![A five-ship traffic group created off New York, then played at accelerated speed](https://raw.githubusercontent.com/SEARATS/sp-media/dd817b6d7f5e874fb5245f832a1a46c7b8f3e4eb/sp-ini/docs/screenshots/scenario-traffic-playback.gif)

## Mix routes in one group

Suggested routes depend on the indexed map data and mission area. The list combines matching paths. Click a row to edit it and use its checkbox to enable it. **Draw custom route** inserts another route at the top. Set counts per route and check the combined total before generating.

**Circular** connects the last point directly to the first. **Loop route** repeats the trip and is on by default for new routes. Leave Circular off to follow the return path when present or retrace the route. Use **Edit return** where available for a different return leg. Both directions controls how traffic starts. Looping controls what it does at the end.

| Traffic type | How to use it |
| --- | --- |
| Trade route | Choose port suggestions crossing the mission or draw your own. Add extra fishing boats from a fishing zone when available. |
| NOAA / AIS | Import an observed passage, inspect the track and choose its in-game hull. |
| Air corridor | Choose airport pairs, copy an aircraft route or draw corridors. Enable several in one group. Set a height range and check terrain clearance. |
| Fishing area | Draw an area or choose a fishing zone. Weight the available patterns and inspect their counts. |
| Port anchorage | Use the same area outline to distribute ships around an anchorage. |
| Biological area | Check the biological unit pool and the looping tracks in water. |
| Aircraft area | Set the aircraft pool, height range and movement within the area. |
| Spawn area | Choose the unit type, shape, distribution, course and movement pattern. |

Switching between fishing and anchorage keeps the area. Route and area drawings are separate while you switch modes. Save each intended group explicitly.

## Use a real passage

In **NOAA / AIS → Import real shipping data**, choose the latest archived day, a historical UTC date or local data. NOAA coverage here is US coastal. The latest option uses an archive, so it can show a passage with an end. The panel estimates about 200 MB for a published day. Use a local CSV, CSV.gz or CSV.zst for other coverage. Include timestamps, MMSI, position and vessel type. Length and beam improve hull matching.

Keep **Complete passages only** on to exclude fragments. Filter the list, select a passage and choose **Preview**. If no results appear, check the bounds, source and date before including partial tracks. Gaps are kept separate. Compare the proposed **Sea Power hull** with the recorded role and dimensions. Choose **Add to group**, review the route, then generate. The chosen hull follows mission orders. Timing and behavior can differ from the recorded voyage.

## Tune an area

- **Fishing mix** — weights are relative. For roughly three trawlers making passes per boat looping, set Trawl passes to 3, Loop to 1 and the remaining weights to 0. Check the assigned counts. Expanding square, Spiral and Stationary are also available.
- **Spawn area** — choose Circle, Square, Oval, Custom shape or Mission bounds. Drag the size handles to resize a centered shape. Use both axes on an oval. Compare Random with Grid before committing.
- **Movement** — check the preview for Wander, Random turns, Hold course, Search pattern or Spiral. An expanding square starts along the chosen course. **Legs** defaults to 12 and accepts 1–128. **Leg spacing NM** sets the length of the first pair and the increase for each subsequent pair. Clear it for automatic sizing. To cover more ground at the same leg count, increase spacing and check the outer legs.
- **Variation** — keep the seed fixed to compare settings. **Reroll** changes it. Check height, speed, course range, chance, repeat, variant and fuel controls where offered. Terrain checks can relocate invalid starts. Inspect warnings for unresolved conflicts and out-of-bounds routes.

## Change a saved group

Click the pencil beside a generated group, select it in **Saved traffic** or right-click a member and choose **Edit generated traffic…**. Change the routes, area, pool or counts and choose **Update group**. The editor records the recipe in INI comments alongside ordinary mission units. Preserve those comments if you want to regenerate after reopening the file.

Change **Side** to transfer the group or **Traffic** to change how it moves. Switching between trade routes and air corridors carries over the custom paths. Check the new unit pool, altitude and speed before saving. Switching to an area uses the active outline. Switch back before saving to recover the other routes. NOAA / AIS needs an imported passage.

Choose **Update group** and review the transfer or removal prompt. **Confirm** updates section IDs, counts and supported references together. If a formation or an unfamiliar reference blocks the move, resolve it in the mission first. Use the trash icon beside a custom route to drop only that path. **Delete group** removes the generated units, subject to reference checks.

![Revising two routes, changing side and previewing other traffic types](https://raw.githubusercontent.com/SEARATS/sp-media/f61ebb2fad562d6dedd13ae95c1ee4126e113ff0/sp-ini/docs/screenshots/scenario-traffic.gif)

The editor tries to reuse nearby existing units on the route and prioritizes referenced or hand-edited members. Review proposed removals when reducing the count. If a protected member blocks the reduction, keep it or explicitly address the reference. **Detach units** keeps the units and removes the group relationship. Save a copy first if you want to keep the recipe.

## Plan an attack

1. Select a unit and open **Attack planner**. Give the plan a name. Switch between **Attackers** and **Targets** and select units on the map, in the hierarchy or by searching. Choose targets on another side.
2. For a single order, choose **Order time**. Enter seconds from mission start. Use **Automatic** or choose ammunition shared by the attackers.
3. For a coordinated arrival, choose **Time on target** and one target. Select a missile for each attacker. Use **+ Missile** for additional types where available. **Salvo** applies per missile type, attacker and target.
4. Enter the desired arrival in seconds from mission start. For example, 1,400 seconds means 23 minutes 20 seconds into the mission. Review the estimated launch and arrival for each row. If no solution is available, check range and try a later time.
5. Choose **Playback** to preview the draft. Enable **Preview missile paths** and scrub through the launches. Open **Equipment & ranges** on a unit to inspect its stores and nominal coverage. Estimates use planned movement and weapon speed. Verify launch timing and outcomes in Sea Power.
6. Choose **Create attack** to save. The editor groups the timed triggers for a coordinated arrival under **Triggers**. Use the pencil beside the plan, make changes and choose **Update attack**. The editor tries to reuse matching triggers and checks for conflicting edits. If the triggers have diverged, review them before replacing anything.

![Coordinating different missiles and reopening an attack for a playback check](https://raw.githubusercontent.com/SEARATS/sp-media/f61ebb2fad562d6dedd13ae95c1ee4126e113ff0/sp-ini/docs/screenshots/scenario-attack-planner.gif)

## Preview orders

Open **Playback** from the toolbar, **Preview orders…** from a unit or the play icon beside an event in **Logic → Timeline**. Select a time span, play at 1× to 1200×, pause or scrub backward. Choose a tracked unit, follow or center it, show its trail and compare moving range overlays. Check the mission clock and time to the next waypoint.

Choose **Compare with** to plot horizontal separation from a second unit. Click the plot to seek, or choose **Closest** to frame the pair at their estimated closest pass. Gaps indicate inactive units. Playback samples the selected time span and checks the nearest interval at one-second resolution. Fast passes can fall between samples. Shorten the span for a finer check. The plot ignores altitude and depth.

The preview is read-only. Closing restores authored positions. It estimates turns, speed changes and station keeping, including slower group members. Direct unconditional timers can change activation, routes and speed. Conditional events and launch attempts can appear as markers. Combat, AI decisions, pathfinding, randomized starts and spawned flights require an in-game test.

---

[Next · Mission logic](logic.md)
