# Reinforcements and fleet economy

[Manual](../manual.md) · [Linear campaigns](campaigns.md) · [Reference](reference.md)

Open `campaign.ini` and choose **Open Campaign Editor**. Choose **Units → Reinforcements**, or select a mission in **Graph** and click **Reinforcements** in its details. The book icon opens this chapter beside the editor. You can inspect an installed campaign. To change it, work in an editable local copy that includes the referenced files.

## Points or Waves?

Choose **Points** if the player should decide which ships to buy. Choose **Waves** if the story depends on specific ships joining or leaving the fleet. You can offer both choices when a player starts the campaign.

| Question | Points | Waves |
| --- | --- | --- |
| Where do units come from? | The player spends points on an eligible [roster](campaigns.md#build-a-roster). You can also give them a preset group. | You assign preset groups to campaign entries. |
| Can the player use the fleet builder? | Yes, when Task Force Mode and mission permissions allow it. | The game hides the builder. |
| Which presets arrive? | Only the IDs under `CampaignForcePresetsPoints`. | Only the IDs under `CampaignForcePresets`. |
| How does difficulty matter? | Presets can change starting points, the cap and costs. Delivery filters also apply. | A ship or flight can join on some difficulties and be absent on others. |

**Acquisition** determines what joins the fleet. **Use fleet** determines whether a mission deploys it. [Authored, Generated and Replaced](campaigns.md#choose-who-supplies-a-missions-units) determine how units appear in the scenario. A ship can be available to the player and still be absent from a mission.

## Compare Pacific Strike entry 14

1. Open `campaigns/pacific-strike-task-force/campaign.ini`. In **Units → Reinforcements**, search for **Strike on the Monster**. Select **#14**. The campaign counts events too, so the scenario filename starts with `05`.
2. Choose **Waves** and **Moderate**. Expand **Canberra FFG-2** to see its AS.350. One aircraft is embarked and 14 arrive independently. The first ship in the preset is Easy only, so the two visible ships keep stations 2 and 3.
3. Select **Easy** or **Difficult** to compare the same delivery. Switch to **Points**. The surface group disappears and a different air complement arrives. Purchased ships are outside this count.
4. Expand **Test delivery**. With **Mission12 complete** and **Unlocked** checked, select **Opened**. The status changes from **Waiting for mission to open** to **Ready to deliver**. Clear the milestone to see which dependency blocks the delivery.

![Pacific Strike entry 14 with the three difficulty totals, delivery switches and Canberra's embarked helicopter](https://raw.githubusercontent.com/SEARATS/sp-media/2e61464cb12130b8457642127f7b1835998f41fa/sp-ini/docs/screenshots/campaign-reinforcements.png)

| Entry 14 | Easy | Moderate | Difficult |
| --- | --- | --- | --- |
| Waves | 3 ships, 17 aircraft | 2 ships, 15 aircraft | 2 ships, 12 aircraft |
| Points | 8 aircraft | 8 aircraft | 8 aircraft |

The preview uses authored quantities before battle losses, ownership and transfers. Switching economy or difficulty here leaves the campaign defaults alone. **Test delivery** uses temporary progress switches and never reads or changes a player's save.

## Set up the campaign

1. Open the gear in the reinforcement toolbar or **Settings → Campaign**. Turn on **Task Force Mode**. Choose **Available economies** and a **Starting rule**. With one allowed economy the editor selects it automatically. With two, the player can choose at campaign start.
2. Under **Campaign rules and files**, select **Rosters and files** and choose **Edit settings**. Enter `campaign_formations.ini` as `FormationsFile`. The path is relative to `campaign.ini`. Set `RosterFile` for purchases and `CampaignLocalizationFile` for translated preset titles. Return to **Reinforcements** and use **Create file** if the named formations file is missing.
3. For Points, check **Points and crew**, **Years and acquisition**, and each **Difficulty** group. `StartingPoints` is the initial budget. `PointCap` limits the balance. Review prices in **Roster**, year restrictions, purchased loadouts and whether a ship includes its air wing. Check **Mission access → Fleet builder** on the entry where the player should spend points.
4. For Waves, check **Difficulty presets** and **Reinforcement waves**. `ShowDifficultyInWaves` controls whether players see the difficulty choice. If it is hidden, check the default difficulty carefully. Custom uses Moderate for reinforcement filters.

This example offers both economies and starts on Points.

```ini
[TaskForceMode]
Enabled=True
UnitAcquisitionRules=points|waves
DefaultUnitAcquisitionRule=points
FormationsFile=campaign_formations.ini
CampaignLocalizationFile=campaign_localizations.ini
TaskForceDifficultyPresets=Easy|Moderate|Difficult
DefaultTaskForceDifficultyPreset=Moderate
ShowDifficultyInWaves=True
```

## Create a group and assign it

**New preset** creates a reusable group in the formations file. **Edit delivery** assigns one or more groups to an entry. Creating a preset alone leaves it unassigned.

1. Choose **New preset** and enter a short stable ID such as `escort`. In **Ships**, choose **Add**. Select the vessel, variant, loadout and optional crew override. Pick a flagship station if the automatic choice is unsuitable.
2. Use **Embarked aircraft → Add** on a ship for its own flight. Set the aircraft, squadron and positive count. Use **Independent aircraft → Add** for flights without a host. An aircraft-only preset is valid.
3. Leave **All** checked for every difficulty or select the difficulties that receive each row. A ship's filter also removes all flights assigned to it. A flight's own filter can narrow eligibility further.
4. **Apply** the preset. Open **All presets** to see where each group is assigned. Click a numbered link to inspect that mission. Editing a shared preset changes every listed use. For a one-off change, choose **Copy preset**, give the copy a new ID and assign it in place of the original. The copy includes the editable fields. Check any custom keys in source separately.
5. Select the receiving mission and choose **Edit delivery**. Choose the completed milestone under **After completing**. Check the presets under **Waves**, **Points** or both. Leave a column empty to grant nothing under that economy. Choose **Wait until this mission opens** if the delivery should wait for selection.
6. Apply the assignment. Use **Save presets** for the formations file and save `campaign.ini` as well. **File → Save All** saves both. The source icon beside a preset opens its section. **Refresh** reloads the preview from the current documents.

Watch the totals change as you select groups. When titles repeat, check the ID. In Pacific Strike #14, both `airwing_05` and `waves_airwing_05` are called **Darwin Airfield Complement**. Pick `airwing_05` for Points and `waves_airwing_05` for Waves.

![Edit delivery with the milestone, opening requirement and separate Waves and Points assignments](https://raw.githubusercontent.com/SEARATS/sp-media/2e61464cb12130b8457642127f7b1835998f41fa/sp-ini/docs/screenshots/campaign-delivery.png)

## Try a small delivery

This miniature exercise uses the same milestone as Pacific Strike. On Moderate, Waves gives one ship, one embarked helicopter and two independent aircraft. Switch to Difficult to remove the helicopter. Points grants only the two independent aircraft.

In `campaign.ini`, add these keys to the existing `[Mission14]` section. Keep its scenario path, prerequisites and other fields.

```ini
[Mission14]
CampaignForcePresets=escort|patrol
CampaignForcePresetsPoints=patrol
HistoricalReinforcementsAfter=Mission12
HistoricalReinforcementsOnMissionOpen=True
```

In `campaign_formations.ini`, give each ID its own `Force_Preset_` section.

```ini
[Force_Preset_escort]
NumberOfUnits=1
FlagshipUnit=1
Unit1Vessel=ran_ffg_adelaide_shorthull
Unit1Variant=Variant2
Unit1Loadout=Default
Unit1CrewSkillOverride=Trained
Unit1FormationOffsetNm=0,0
Unit1Aircraft=fr_as-350,Squadron1,1,Easy,Moderate

[Force_Preset_patrol]
NumberOfUnits=0
IndependentAircraft=usn_p-3c,Squadron31,2
```

`NumberOfUnits` counts ships and submarines. Number them from 1. Each aircraft record uses `unit,squadron,count` followed by optional difficulty names. Separate flights with `|`. The editor maintains the count and station numbers when you remove a ship.

## Change a formation or detach a ship

- **Flagship and offsets.** Pick a surface ship for `FlagshipUnit`. Open **Station offsets**. Select a vessel and click the grid, drag a numbered station, or enter X and Z in nautical miles. The grid combines all difficulties. An empty offset leaves positioning to the game. Put the flagship at `0,0`. Leave submarine offsets unset. If the selected flagship is filtered out, inspect the remaining ships on that difficulty.
- **Detachments.** In **Edit preset → Detachments**, add the exact vessel and variant. For example, `DetachUnits=jmsdf_ddg_tachikaze_84,Variant1|jmsdf_dd_takatsuki_84,Variant2` requests two departures in Pacific Strike #6. A ship can leave only if present. A departure does not record a sinking. Include arrivals in the preset too. A preset with only detachments is empty to the loader.
- **Reserve.** Enable **Multiple task forces** and set `UseReserveTaskForce=True` in **Task forces**. In **Edit delivery**, choose **Destination**. The default is reserve when both options are enabled. `HistoricalReinforcementsToReserve=False` requests the active force.
- **Refit.** In Waves, choose **Wave refit**. Enter a compatible loadout and check every required entry. Pacific Strike uses `WavesAutoEquipLoadout=Late` and `WavesAutoEquipLoadoutAfterMissions=10,12`. Completing #12 alone skips the upgrade if optional #10 was missed. The last required completion triggers the refit. Later arrivals can inherit it. Clear the loadout and all entries to remove the rule.

## Use a different file for a campaign choice

Under **Player settings**, add a setting ID such as `Era`. In **Setting · Era**, choose `Choice`, supply options such as `Early` and `Late`, choose a default and set `EditableInCampaign=False` explicitly. Set `FormationsFileSetting=Era` under **Reinforcement waves**. Open **Formation files by choice** to set `FormationsFile_Early` and `FormationsFile_Late`. The base formations file supplies any omitted choice.

Switch the new selector in **Reinforcements** and check both economies for each file. A mission referencing `escort` needs a matching section in every file that can supply that delivery.

Use **Find mission, preset or unit** to trace a hull or aircraft by name or ID. Unit matches show arrivals, detachments and embarked or independent aircraft for the selected economy and difficulty. They describe possible deliveries. The campaign route and milestones still determine which ones happen.

For translated titles, add `ForcePreset_escortName=Darwin escorts` under `[Language_en]` in the campaign localization file. Add the same key under the other language sections. The editor looks for the selected language, then English, then the preset ID.

## Troubleshoot a delivery

| Symptom | Check |
| --- | --- |
| Nothing arrives | Enable Task Force Mode and the selected economy. Confirm the assignment and the exact milestone ID. A normal prerequisite or a map connection alone does not schedule delivery. |
| The milestone is complete but the group is waiting | The destination must be unlocked or completed. If **Wait until this mission opens** is on, open it. A completed destination also passes that check. **Already granted** prevents a second delivery. |
| A difficulty shows zero | Inspect ship and aircraft filters. Pacific Strike #10 legitimately has no arrivals on Moderate or Difficult. A preset with no authored ships or flights is a separate error. |
| Duplicate hull | Two eligible rows use the same vessel and variant in one delivery. Check all assigned presets on that difficulty. Different difficulty filters can make mutually exclusive rows valid. |
| Unknown preset or missing file | Check the campaign-relative filename, selected choice and `[Force_Preset_ID]` spelling. A translated title cannot replace the ID. |
| The ship is available but absent from the map | Check reserve assignment, **Use fleet**, roster restrictions and [mission generation](campaigns.md#choose-who-supplies-a-missions-units). Confirm the ship survived earlier play. |

For cash rewards, repairs, rearming and air group restoration, see [Mission preparation and completion](campaigns.md#mission-preparation-and-completion). Test a fresh start and a saved retry in Sea Power before publishing.

---

[Next · Events and translations](events.md)
