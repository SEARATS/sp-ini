# Mission logic

[Manual](../manual.md) · [Reference](reference.md)

## Make a timed message

1. In a test mission, choose **+ Trigger** in the toolbar or **+** beside **Triggers**. In a narrow window choose **Trigger** from the Add menu. Name the new trigger `Harbor report`. Make sure it is active at the start.
2. Under **Conditions**, expand the initial `Condition1`. It starts as a 60-second **Time** check. Change the value to 150 seconds and use the pencil to rename it `Delay`. If starting with an empty trigger, use **New condition** to add the time check.
3. Under **When**, check that `Delay` is the first condition. Add it with **Use existing condition** if necessary. Apply the trigger.
4. Click **+** beside **Messages**. Choose the language, the trigger you just created and the receiving side. Select **Popup**. Keep the suggested unique message key. Enter a title, body and button text, then **Create message**.
5. Expand **Messages** and select the message. Inspect **Formatted preview** and follow **Used by** back to its trigger. Open **Logic → Timeline** and check the timer at +00:02:30. Test the popup in game on the receiving side.

The following excerpt illustrates the link. Match the actual trigger number, side and language in your file. The language value is a single line with literal `\n` separators.

```ini
[Trigger1]
Name=Harbor report
Condition_Delay_Type=Time
Condition_Delay_Time=150
ConditionsCompleted=<Delay>
Action_Taskforce1_Message=Side0Trigger1Message

[Language_en]
Side0Trigger1Message=Title=HARBOR REPORT\nBody=Traffic is entering the channel.\nButtonText=Close\nPopupStyle=Notification
```

In **Logic**, click a message under **Actions** to check the formatted popup. **Edit language** marks missing text among the mission's language sections. Switch to a missing translation and choose **Start from** to copy the reference as an editable draft. Translate the player-facing fields, keep the field names and formatting, then apply or discard before returning to the graph.

Use **Naval** for routing fields such as From, To, subject and precedence. **Classic** uses a caption, text and buttons separated by pipes. **Unattached** creates text without scheduling it. Check the receiving side on the action even when the message key contains a side number.

## Organize triggers

Use **New trigger group** beside **Triggers**, give it a name and choose **Create group**. An empty group can stay in the list until you need it. Drag a trigger onto a group header to add it, or between entries to reorder it. Right-click a trigger to remove it from its group. **Ungroup triggers** keeps the individual triggers. The hierarchy order does not set activation times.

A [time-on-target plan](traffic.md#plan-an-attack) has a dedicated group. Use its pencil to edit the plan. **Unlink plan and keep triggers** makes the triggers independent and removes the saved plan.

![A named trigger group and a route assigned by its first trigger](https://raw.githubusercontent.com/SEARATS/sp-media/f61ebb2fad562d6dedd13ae95c1ee4126e113ff0/sp-ini/docs/screenshots/scenario-triggers.png)

## Build an expression

A condition defines a test. **When** combines tests. **Actions** run when the expression succeeds. Adding another reference under **When** reuses a test. **New condition** creates a new definition.

- Collapse a condition to read its type and a short value. Expand it to edit the type, select units or use the relevant time, area, threshold, variable or trigger controls. Rename with the pencil and check the updated expression.
- Use **New group** for a nested expression. Choose the joining operator, then add or drag conditions into the group. Reorder them by dragging. The existing-condition menu prioritizes less frequently used tests.
- For example, `(<Entered> OR <Detected>) AND NOT <Lost>` requires at least one of the first two events and excludes a loss. Compare that with `<Entered> OR (<Detected> AND NOT <Lost>)`, which can still pass on entry after a loss.
- **Text mode** shows the entire trigger section. Check `ConditionsCompleted` and the `Condition_Name_…` keys together. Use this mode for unfamiliar expressions, then switch back and confirm the grouping.

![Moving a condition between groups in the When editor](https://raw.githubusercontent.com/SEARATS/sp-media/032b4f852a0b325707b591940e78b98b51e487e3/sp-ini/docs/screenshots/trigger-editing.gif)

## Choose the right target

| Intended effect | What to set |
| --- | --- |
| Enable a flight | Add a unit action, choose **Affected units** and set the enabled status. Check its initial state under the unit's **Status**. |
| Enable a second trigger | Use **Enable Triggers** and choose trigger IDs. If the same trigger also enables a flight, only the unit action uses **Affected units**. |
| Change orders | Select the affected unit or matching condition as supported. Review its route, waypoint orders and speed. Check launch tasks against the base's ready aircraft. |
| Record an outcome | Set the variable and its value, or use the arithmetic operation and amount. Check campaign defaults and later reads. |
| Display information | Attach a message to the trigger and choose the side. A message key without an action cannot schedule itself. |

Shared unit targets apply to the unit actions in the trigger. If different actions need different lists, separate them. For conditional spawning, rearming or repair, open the unit's **Variable conditions**. Use All to require each test or Any for alternatives. Verify the comparison and the variable type. Check initial status separately from spawn eligibility.

## Connect an objective to the result

In **Add → Unit**, change **Item** to **Objective** and choose a side. Use a unique ID such as `HarborVisited` with letters, digits and underscores. Edit its player-facing `Objective_HarborVisited` text in the language section. Inspect the score, outcome and objective category under the side’s objectives.

Create a trigger with a **Units In The Area** condition. Choose the player ship, mark the area and check the required unit count. Attach the objective completion action to the same ID. Test by entering the area and by staying outside. A completed objective and the overall mission result are separate checks. Verify the result against the campaign’s minimum result if this mission is part of a branch.

## Trace and test the sequence

Open **Logic**. **Connections** shows the selected trigger and its neighbours. Follow an incoming or outgoing link in the inspector, or select an affected unit. Dashed amber lines mark links that close a cycle.

**Logic gates** opens automatically for a compound **When** expression. Read from the named conditions on the left to the trigger on the right. Sea Power combines conditions from left to right within each group. For example, `A OR B AND C` first tests whether A or B passes, then requires C. A **NOT** gate after a group reverses the whole group.

Click an input or gate to focus its control in **When**. Drag the grips to reorder conditions or move them between groups. **New group** adds a nested pair. The diagram updates as you work. **Apply changes** writes the expression to `ConditionsCompleted`. **Discard** restores the original. Use the pencil for condition definitions and actions.

Use **+ Gate** or right-click the background to add an AND, OR or NOT gate to the current expression. **+ Trigger** opens the new trigger form. Right-click a gate to change its type. Hover near an AND or OR gate to reveal a dashed spare input. Drag a condition or another gate's output to it, or click it to choose a condition. Right-click a connected input to invert it, or right-click the spare before connecting. Reusing a gate copies its expression with the same condition names. Editing one copy later leaves the other unchanged.

**Simplify NOT** is on by default. A small circle on an AND or OR input means that input is inverted. Click the circle to edit the operator or turn off **Simplify NOT** to see separate gates. A final NOT always stays visible. This setting only changes the drawing.

Scroll to **Truth table** at the bottom of the graph sidebar or the trigger inspector. In **Connections**, a lettered condition and its source trigger share a row. Click the condition to focus it or the trigger number to follow the link. Hover over the number for the full title. Click a table heading to focus its input in **When** or open its condition in the inspector. The columns stay evenly spaced. Long headings tilt up to 45 degrees. Hover over a clipped heading for the full name. Each column represents one named condition, even if you use it several times. Green rows satisfy the current **When** expression. The table updates before you apply edits. For more than 16 combinations, use the arrows to page through the results. A true result alone cannot tell you whether the trigger is enabled or the combination is possible in the mission.

Use the dropdown under an input to hold it **True** or **False**, then filter **Result** to see which combinations remain. For instance, if a radio call has already happened, set that condition to **True** and look for **False** results to see which reports could still be blocking victory. For large expressions, fix a few inputs first to enable the result filter. **Clear truth table filters** restores all combinations. Filters do not edit the mission.

**Simplify logic** appears when a branch can be removed without changing the Boolean result for any combination of the original inputs. For example, `A AND (NOT B OR C) AND NOT B` reduces to `A AND NOT B`. C stays available as an unused condition. Review the draft and choose **Apply changes** or **Discard**. The search checks up to 12 distinct inputs and 160 diagram elements. It does not model timing or side effects of evaluating conditions in the game.

In **All triggers**, drag the background to pan and scroll to zoom at the pointer. Press **Home** to fit the graph or **F** to frame the selected chain. Drag a node to rearrange it, or **Shift-click** more nodes and drag them together. Hold **Shift** to snap to the grid or press **Escape** to cancel the drag. **Auto arrange** groups connected triggers together. Wires try a single curve around nearby cards before using a detour. **Save layout** records positions in `[EditorLogicLayout]`.

Choose a link type and drag from the right socket to another trigger, or use **Review link**. Check the proposed INI change before you apply it.

Use **Timeline** to compare elapsed time with mission time. Jump to [Playback](traffic.md#preview-orders) to see where the units would be. A timer gated by another condition or activation can fire later or never fire. Test once with the criteria met and once with a required unit missing.

Review **Problems** for broken targets, numbering, counts, initial courses and other mission checks. Use **Ctrl+.** on the relevant INI line. When offered, **Set all scenario counts from sections** updates counts and **Face all initial courses** changes headings. Review deliberate headings before applying the latter. When duplicating or deleting triggers, inspect the proposed reference changes and any remaining message or variable links.

---

[Next · Linear campaigns](campaigns.md)
