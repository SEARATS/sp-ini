# Linear campaigns

[Manual](../manual.md) · [Reference](reference.md)

Open the campaign definition, usually `campaign.ini`, and choose **Open Campaign Editor**. Work on a local campaign with its referenced missions, events and rosters available. Opening a single mission gives you the [scenario editor](scenarios.md). A campaign also needs the links between those files.

## Build a branch

1. In **Graph** use **New entry**. Choose Mission, Story page or Newspaper. Select a file or specify the intended path. A link to a planned mission still needs a mission INI. Create that with **New Scenario…**.
2. Set the name and description. Mark the opening entry **Initially unlocked**. For a successor, choose prerequisites and review the minimum result on the preceding mission. Use the gear on each node to reopen the entry. Follow the file link to edit the actual scenario.
3. Use **Unlock conditions** to add checks. Every **Match all** condition must pass. If **Match any** contains checks, at least one of those must also pass. An empty group adds no requirement. Check the source entry used to read state. Use **Text mode** where `UnlockConditionsJSON` controls the value.
4. Enter the player-facing intro and mission note. Keep design reminders under **Author notes**. See [Events and translations](events.md) before switching language.
5. Review the connections, hover over a scenario or story preview, then select a node to inspect its details. Use search, fit and zoom for a large graph. The count beside **Graph** includes story entries. Entry #12 is the twelfth campaign slot and may be an event.

![Following a campaign node through to its mission and a ship in 3D](https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/campaign-walkthrough.gif)

**Example branch.** Let a mission set `Port_Open=True` when its objective succeeds. Give the next supply mission a Match all check for `Port_Open` being true. Give the diversion mission a false check. Check both missions' prerequisite and result rules. If defeat forces a retry, a false check alone does not make the diversion playable.

## Follow a variable

**Variables** groups related names by prefix. A shared prefix can form a nested branch. Switch to List for a flat comparison. Filter reads, writes and missing or conflicting defaults. Click a variable and follow the source locations.

1. Create a variable with a stable name, default and chosen missions. Use a consistent type. A Boolean works for a named ship's loss. A count works when only the number of remaining transports matters.
2. Inspect **Defaults** and edit the relevant source. Check whether later files declare the same name with a different value. Look for an action that writes the variable and a later test that reads it.
3. For a rename, start from the variable and review the affected campaign, missions and events. Save all changed documents. Search for the old spelling in custom text or scripts and run checks again.

![Campaign variable tree, defaults and references](https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/campaign-variables.png)

## Choose who supplies a mission's units

Under **Settings → Campaign**, check Task Force Mode, fleet builder access, multiple task forces, points, acquisition rules, stores, purchased loadouts, air wings and commander progression. Review the campaign's year, difficulty, names and opposing force settings. Bulk mission changes affect more than the selected node.

| Mission mode | What to inspect |
| --- | --- |
| Authored | Units come from the mission file. Check their own spawn conditions. |
| Generated | The selected force deploys using anchors and placeholders. Check deployment zones, designated anchors, ignored units and default disposition. |
| Replaced | The force fills numbered replacement slots. Unfilled slots are omitted. The replacement index can differ from the vessel section number. |

Turning off Task Force Mode leaves the settings in place. A named template can then appear as the authored ship. With the mode on, confirm that the mission actually uses the force. Deployment options can cause generation.

**How do players get ships?** Choose **Points** to let players buy from a roster or **Waves** to send groups at campaign milestones. Either economy can receive scripted reinforcements. Open **Units → Reinforcements** to [compare both economies in Pacific Strike](reinforcements.md#compare-pacific-strike-entry-14). The mission mode above controls how the fleet gets onto the map.

Open a mission's gear to inspect fleet, air wing and submarine inclusion, whether the entire force is required, and ship, air, submarine and land threat profiles. Check each enabled profile's value. Edit deployment zones and air-tasking flights as rows. Check flight ID, label, role, count and loadout. **Text mode** exposes the numbered fields. A list such as allowed roster units can also constrain what a player can deploy. Review completion rewards before testing the next mission.

**Settings → Commander** covers progression, ranks and ribbons. If `CommanderSettingsFile` is unset, settings can live in `campaign.ini`. Use the offered create or link action for `commander_settings.ini` when you want a separate file. Check the active filename and enable Commander under Campaign.

## Mission preparation and completion

Open a mission's gear in **Graph**. Use the settings groups below to separate what the player can do before departure from what they receive after finishing. An empty switch leaves the game default in effect. An explicit **False** can change that behavior.

| When | Editor group | What to configure |
| --- | --- | --- |
| Before the mission | **Support and air operations** | Check `TaskForceModeRearm`, `TaskForceModeRepair`, preparation slots, airbase assignment and variable checks. The rearm hint shows what happens if you leave the switch unset. |
| After the mission | **Completion services** | Choose automatic rearming, repair or air group restoration. Check the AND and OR lists for each service. |
| When paying rewards | **Completion and rewards** | Set flat points and cap changes, conditional awards, rewarded units, loadout unlocks, rank increases and ribbons. Review each eligible unit and variant. |
| Before a later entry | **Units → Reinforcements** | [Assign a group to the receiving entry](reinforcements.md#create-a-group-and-assign-it) and select the completed milestone. |

**Service checks.** A false completion switch blocks that service. When the AND list has checks, all must pass and the game ignores the OR list. Otherwise one OR check can grant the service. With neither list set, turn on the switch for an unconditional grant. `TaskForceModeCompletionRestoreHistoricalAirgroupByVariableAND` controls restoration of the historical complement separately. Check the surviving host and the campaign's air wing settings.

**A common rearming surprise.** Setting `AutoRearmOnMissionComplete=False` still defines a completion rule. With no preparation switch or preparation checks, this also changes the default before departure to off. Set `TaskForceModeRearm=True` explicitly if the player should always rearm before this mission.

**Example reward.** A rescue earns 200 points and increases the cap by 10. Having more than five units of fuel earns another 40 points. In the conditional reward rows, choose the variable and comparison, then enter the reward separately.

```ini
RewardPointsByVariable=Saved,IsTrue,200|Fuel,NumberGreaterThan,5,40
RewardCapByVariable=Saved,IsTrue,10
CampaignCompletionRepair=True
CampaignCompletionRepairByVariableAND=Saved,IsTrue
```

The last number in each term is the award. In the fuel term, `5` is the threshold and `40` is the award. Matching positive whole amounts add up. The cap controls how much the player can hold. Check that it leaves room for the award. Use **Variables** to follow the conditions back to their writers, including after a rename.

## Build a roster

Open **Roster**. The standard tabs are `enemy_theater_roster.ini` and `player_task_force_roster.ini`. An absent file can be created on first edit. Use **+** for another file.

- **Enemy roster** holds persistent and reusable units, aircraft pools by nation and generated formations.
- **Task force** holds player ships, submarines, helicopters, aircraft and loadout prices.
- **SP.ini** combines both sides and opposing pools in one file.

Choose a pool, add a unit, then add variants or squadrons. Verify names as they resolve. Use the raw field for entries with specialized tags. Check which roster the campaign actually assigns to each side. Changing the assignment updates the campaign reference and leaves the existing files in place. A saved roster can also seed [scenario placement](scenarios.md#add-a-unit).

![Editing eligible destroyer variants in a roster](https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/campaign-roster.png)

## Build an opposing formation

Open **Roster → enemy_theater_roster.ini** and choose a generated formation, or use **+ Formation**. These are groups the mission generator can place in a single slot. A mission unit refers to the formation ID with `DynamicGenerationFormation`. This is separate from a reinforcement preset.

1. Pick a nation, a minimum number of stations and Loose or Circle. Place stations on the plot or enter X and Z in nautical miles. Circle uses the game's spacing but still needs valid offsets to read the stations.
2. Select a station and choose a type from the roster. Enter a variant to narrow the choice. Use **Alternative** to allow another type. Blank types allow any eligible candidate. Tags narrow the selection. Shared custom fields use `key,value|key,value`. Station fields override the shared keys.
3. Compare difficulty presets. The generator scales the highest station number and applies the minimum. Grey stations exceed the limit. The remaining number is an upper bound. Losses and the available pool can prevent the group from spawning. Removing a station leaves other station numbers intact.
4. **Apply** updates the open roster. Use **Save roster** to write it. If the editor reports repeated keys, review the source before changing those fields.

## Track a unit across missions

In **Units**, choose Ships, Aircraft or Ground. Group by unit to see each side's history, or by mission to inspect each placement and its side. Click the name for the complete history, a mission row for one placement or right-click for actions. **Info** is searchable by rule and INI key. Appearance counts include templates. They do not say how often a hull survived or even deployed.

| Label | What it means for continuity |
| --- | --- |
| Fixed ship | The named type and variant are authored. Check whether a separate loss rule controls later spawns. |
| Deployment anchor | Its position and movement place the force. A different ship can appear there. |
| Campaign fleet | The campaign supplies the actual hulls and tracks the ships that deployed. |
| Replacement slot | A numbered position in the selected force. The displayed template is not a guaranteed identity. |
| Dynamic slot | The roster, allowed types and pool determine eligible draws. A dynamic formation may also use a zone, count range or points budget. |

**Carry a loss forward.** Pick the earliest eligible fixed unit and use the blue link. Review later appearances and select only those representing the same individual. For a variable-based link, the loss flag starts false. A destruction trigger sets it true. Selected later placements require the flag to remain false and can record their own losses. Review existing OR conditions and check any reused trigger really requires destruction of this unit alone.

**Opposing ships.** The player fleet's anchors do not manage the enemy roster. For an eligible fixed OPFOR ship the link moves its variant into the persistent theater roster. Check the editable Taskforce2 roster and the affected missions first. Reusable variants may be drawn again. A previous loss does not always mean every ship with that display name must disappear.

**Import or change assignment.** An import places the unit into a later mission. Choose the side, assignment and position. Recreate orders, waypoints, base assignments and formations at the destination. For aircraft check altitude, squadron and loadout. A squadron can contain different airframes. A placement flag is separate from airbase inventory. For a pool, selecting the whole pool copies its current candidates. Revisit it after expanding the roster. A loss flag attached to a dynamic slot follows that slot.

## Investigate an unreachable entry

Open **Problems** on the graph. Follow the entry and related lines. Resolve missing files, gaps and counts first. Trace prerequisite results, variable defaults, writes, chronology and unlock groups. Check for mutually exclusive conditions or a write that happens only after the reader.

The analyzer explores modeled paths. A retry can carry state from a failed mission into a later successful attempt. Compare a clean victory with a failure followed by a retry before dismissing a surprising route. Analysis limits, unavailable files and behavior determined during play can leave outcomes unresolved. Confirm important branches in Sea Power with a fresh campaign and a saved retry.

---

[Next · Reinforcements and fleet economy](reinforcements.md)
