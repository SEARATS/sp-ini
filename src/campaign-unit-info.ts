import type {Fleet} from "./campaign-units";

type Rule=[label:string,explanation:string,setting?:string];
const topics:{title:string;rules:Rule[]}[]=[
  {title:"Reading the list",rules:[
    ["Appearance count","The number beside a name counts placements in mission files. A template counts even if another ship takes its place. Numbers starting with # identify campaign entries, which also include events."],
    ["Sides","Group by unit to see each side’s ships, aircraft or ground units together. Group by mission to see the side on each row. OPFOR means the opposing force. Friendly and neutral forces can have their own sides.","PlayerTaskforce / EnemyTaskforce"],
    ["Unit history","Click a name to see all its appearances, even when the list is filtered. Click a mission row to inspect one placement. Right-click it for editing, import and source navigation."]
  ]},
  {title:"Task Force Mode",rules:[
    ["On","The campaign can supply the player’s fleet. Each mission decides whether to use it. The campaign records losses against the ships that actually deploy.","[TaskForceMode] Enabled=True"],
    ["Off","The game loads the mission as written. An anchor or replacement can spawn as the named ship. A loss in an earlier mission alone won’t prevent it returning. Check its spawn rules.","[TaskForceMode] Enabled=False"],
    ["Mission settings","Generated missions place the selected force. Replaced missions fill numbered slots. Authored missions use the units in the file. Deployment options can also make the game generate the player’s force.","TaskForceModeMissionGenerationType / TaskForceModeDeploymentOptions"],
    ["Builder access","Open Settings to change access for one mission or all missions. The builder requires Task Force Mode and points. Historical reinforcements hide it. Turn off Use fleet for a mission that should use its own ships.","TaskForceModeEnableTaskForceBuilder=False / TaskForceModeIncludesTaskForce=False"]
  ]},
  {title:"Reinforcements",rules:[
    ["Points","Players spend points on eligible roster units when the builder is available. A mission can also deliver preset units. The Points list is independent of Waves.","UnitAcquisitionRules / DefaultUnitAcquisitionRule / CampaignForcePresetsPoints"],
    ["Waves","Preset groups supply the force. Compare difficulties in Units → Reinforcements. Filtering out a ship removes its assigned aircraft. Independent flights use their own filters.","CampaignForcePresets / Unit1Difficulties / Unit1Aircraft / IndependentAircraft"],
    ["Delivery","Complete the milestone and unlock the receiving mission. The grant can wait until the mission opens. Test delivery simulates that state. A requested detachment only affects a hull that is present.","HistoricalReinforcementsAfter / HistoricalReinforcementsOnMissionOpen / HistoricalReinforcementsToReserve / DetachUnits"],
    ["Wave refit","The last required entry to finish triggers a loadout change for compatible ships. Later arrivals can inherit the refit.","WavesAutoEquipLoadout / WavesAutoEquipLoadoutAfterMissions"]
  ]},
  {title:"Ship assignments",rules:[
    ["Fixed ship","The mission specifies the ship type and variant. Check its roster and variable conditions to learn whether a previous loss prevents it spawning.","Type / VariantReference"],
    ["Deployment anchor","The position and movement of this template place the deployed force. The named ship is only a starting point. A mission can also specify an anchor for each deployment zone.","TaskForceModeAnchor / TaskForceModeDeploymentZone#_SpawnAnchor"],
    ["Campaign fleet","The campaign supplies the actual ships. In a Generated mission the game normally replaces the player’s Vessel1 and any marked placeholders. With deployment options it replaces all player surface ships except those marked to be ignored.","TaskForceModePlaceholderUnit / TaskForceModeIgnoreUnit"],
    ["Player submarines","In Generated and Replaced missions that use the campaign fleet, the first player submarine section acts as an anchor. The campaign supplies the remaining submarine slots."],
    ["Replacement slot","The game fills this position from the assigned force in replacement order. The replacement index can differ from the vessel number. Unfilled replacement slots are omitted.","TaskForceModeReplacedUnitIndex"]
  ]},
  {title:"Example · USS Scott",rules:[
    ["10 appearances","In vanilla Pacific Strike, Scott DDG-995 appears in ten mission files. Nine use Scott as a deployment anchor, including #19 Action in the Java Sea."],
    ["Entry #22","In Defense of North Borneo, Taskforce1Vessel3 is replacement slot 1. It takes the first ship in the assigned force. That ship could be Scott or another hull.","TaskForceModeReplacedUnitIndex=1"],
    ["If the mode is off","Those ten placements use Scott as written. They have no loss-variable spawn check for Scott, so sinking her once would not prevent a later appearance."]
  ]},
  {title:"Enemy fleets (OPFOR)",rules:[
    ["Enemy roster","Taskforce2 can use its own theater roster. The player’s deployment anchors and fleet controls do not assign enemy ships. The Units view reads campaign definitions. It cannot tell you which ships have sunk in a saved game.","[DynamicUnitGeneration] Taskforce2RosterFile"],
    ["Persistent enemy ship","When the game applies theater persistence, a recorded loss can prevent a later ship with the same type and variant from spawning. This includes major flagships and persistent submarines.","SurfacePersistent / SurfaceMajorFlagships / SubmarinesPersistent"],
    ["Reusable enemy ship","The campaign counts losses but can draw this variant again. Several placements can represent different ships of the same variant.","SurfaceReusable"],
    ["Add to persistent roster","The blue link on an eligible fixed OPFOR ship adds its variant to a persistent pool. If it was reusable, it moves out of that pool. Review the affected missions first. The editor changes only the roster file."]
  ]},
  {title:"Dynamic slots and formations",rules:[
    ["Dynamic slot","The game chooses an eligible unit from a roster. A pool supplies candidates and the allowed types narrow the choice. The name in the mission is a template.","DynamicGenerationSlot / DynamicGenerationRoster / DynamicGenerationAllowedTypes"],
    ["Whole pool","The editor copies the current list of eligible units into the slot. If you later expand the pool, select it again to include the new entries. Choose individual units to limit the draw."],
    ["Dynamic formation","One placement can generate a group. The mission may specify a formation, a unit count range or a points budget. A spawn zone controls where the group appears.","DynamicGenerationFormation / DynamicGenerationSpawnZone / DynamicGenerationMinUnits / DynamicGenerationMaxUnits / DynamicGenerationPointBudget"],
    ["Tracking a slot","A loss variable follows the slot even if another ship fills it later. Pin the assignment to a fixed unit when the same individual must return. For an OPFOR ship, choose a fixed variant before adding it to the roster."]
  ]},
  {title:"Loss rules and imports",rules:[
    ["Blue link","For a player ship, aircraft or ground unit, start from the first appearance and choose which later placements to link. The editor can create a loss flag or reuse an existing trigger. Click a tracked unit’s name to review its rules."],
    ["How a loss carries over","A new flag starts False. A destruction trigger sets it to True. Each selected later placement requires the flag to be False and records its own loss. Branches and other spawn conditions still apply.","UnitDestroyed / Action_VariableSet / SpawnByVariableAND"],
    ["Direct loss trigger","The editor looks for a required destruction condition on this unit alone that sets the flag to True. A damage check, a group objective or a trigger with alternative outcomes may fire while this unit is still alive."],
    ["Existing conditions","The editor preserves compatible conditions. If a spawn rule offers several alternatives, review it in source before adding another condition.","SpawnByVariableOR"],
    ["Import","Import adds a placement to a later mission. Choose the destination side, position and assignment. Orders, waypoints, base assignments and formations stay in the source mission."],
    ["No blue link","Check whether the unit is already tracked, campaign-managed or read-only. An OPFOR ship needs an editable Taskforce2 roster. Missions with INI directives require source edits."]
  ]},
  {title:"Aircraft and ground units",rules:[
    ["Aircraft","Aircraft includes fixed-wing aircraft and helicopters. Choose a squadron and loadout for a fixed flight, or use a compatible pool. Set the altitude when importing.","SquadronReference / LoadoutVariant"],
    ["Flight identity","Confirm each later aircraft placement. Two aircraft from the same squadron can be different airframes. A placement’s loss flag is separate from airbase inventory.","CampaignAirbase"],
    ["Ground units","Ground lists land units by side. You can change a fixed assignment, import it into another mission or link its loss to later appearances with a variable.","LandUnit"]
  ]}
];

function el<K extends keyof HTMLElementTagNameMap>(tag:K,text="") {
  const node=document.createElement(tag);
  node.textContent=text;
  return node;
}

export function unitInfoView() {
  const root=el("div"),nav=el("nav"),search=el("input"),index=el("div");
  root.className="unit-info";root.hidden=true;
  nav.setAttribute("aria-label","Unit guide topics");
  search.type="search";search.placeholder="Find a rule or INI key";
  search.setAttribute("aria-label",search.placeholder);
  nav.append(search,index);
  const reader=el("article"),heading=el("h2","Unit persistence"),mode=el("strong"),roster=el("code");
  reader.tabIndex=0;reader.setAttribute("aria-label","Unit persistence guide");
  const settings=el("div"),modeLabel=el("span","Task Force Mode "),rosterLabel=el("span","OPFOR roster ");
  modeLabel.append(mode);rosterLabel.append(roster);
  settings.className="unit-info-settings";settings.append(modeLabel,rosterLabel);
  const empty=el("p","No matching rules. Try a unit label or an INI key.");
  empty.setAttribute("role","status");empty.hidden=true;
  reader.append(heading,settings,empty);root.append(nav,reader);

  const sections=topics.map(({title,rules})=>{
    const section=el("section"),jump=el("button",title),list=el("dl");
    const rows=rules.map(([label,description,keys])=>{
      const term=el("dt",label),body=el("dd",description);
      if(keys)for(const key of keys.split(" / "))body.append(el("code",key));
      list.append(term,body);
      return {term,body,text:[title,label,description,keys].join(" ").toLowerCase()};
    });
    jump.onclick=()=>{reader.scrollTop=section.offsetTop;reader.focus({preventScroll:true});};
    section.append(el("h3",title),list);index.append(jump);reader.append(section);
    return {jump,section,rows};
  });
  function highlight() {
    const visible=sections.filter(s=>!s.section.hidden);
    const bottom=reader.scrollTop>0&&reader.scrollTop+reader.clientHeight>=reader.scrollHeight-1;
    const current=bottom?visible.at(-1):visible.filter(s=>s.section.offsetTop<=reader.scrollTop+10).at(-1)??visible[0];
    for(const s of sections)s.jump.setAttribute("aria-current",String(s===current));
  }
  function filter() {
    const words=search.value.toLowerCase().trim().split(/\s+/);
    for(const {section,jump,rows} of sections) {
      for(const {term,body,text} of rows)term.hidden=body.hidden=!words.every(word=>text.includes(word));
      jump.hidden=section.hidden=rows.every(row=>row.term.hidden);
    }
    empty.hidden=sections.some(s=>!s.section.hidden);
    reader.scrollTop=0;
    highlight();
  }
  search.oninput=filter;
  reader.onscroll=highlight;
  function update(fleet?:Fleet) {
    mode.textContent=fleet?.taskForceMode==null?"Unavailable":fleet.taskForceMode?"On":"Off";
    roster.textContent=fleet?(fleet.enemyRoster?.file||"None configured"):"Unavailable";
    roster.title=fleet?.enemyRoster?.problem??"";
    roster.classList.toggle("warning",!!roster.title);
  }
  mode.textContent=roster.textContent="Loading…";
  return {root,search,update,highlight};
}
