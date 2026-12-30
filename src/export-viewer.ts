import type { ExportCategory, ExportChoice, ExportRow } from "./export-plan";
import type { RigAssets } from "./export-rig";
import { createRigViewer } from "./entity-rig-viewer";
import { categoryFor, lodLevel, specialRoles } from "./export-roles";
import { meshMoveButtons } from "./mesh-move-buttons";
import { surfaces, surfaceDefaults, type FlightBinding, type Surface } from "./flight-surfaces";

declare function acquireVsCodeApi(): {postMessage(message: unknown): void};
const vscode = acquireVsCodeApi();
const get = (id: string) => document.getElementById(id);
const button = (id: string) => get(id) as HTMLButtonElement;
const enabled = new Set<ExportCategory>(), overrides = new Map<string, ExportChoice>();
const controls = new Map<string, {row:HTMLDivElement; select:HTMLSelectElement; chips:HTMLDivElement; add:HTMLButtonElement; node:ExportRow}>();
const labels = {Mesh:"Meshes", Collider:"Colliders", LOD:"LODs", Damaged:"Damage models", Helper:"Transform helpers"};
const distances: number[] = [];
let generation = 0, request = 0;
const rig = get("rig") as HTMLDetailsElement, links = get("parent-links") as HTMLInputElement;
let assets: RigAssets, viewer: ReturnType<typeof createRigViewer>, assetsRequested = false;
let plannedIni = "", drawnIni: string, rigError = "";

let surfaceNames:string[]=[];
function movement() {
  const strip=get("movement"),model=get("surface-model") as HTMLSelectElement,slider=get("travel") as HTMLInputElement;
  const last=model.value;
  strip.hidden=!surfaceNames.length;
  model.replaceChildren(new Option("Test a control…",""),...surfaceNames.map(name=>new Option(name,name)));
  model.value=surfaceNames.includes(last)?last:"";
  function preview() {
    const b=flightControls[model.selectedIndex-1],fraction=Number(slider.value)/100;
    slider.disabled=!b;
    const defaults=b&&surfaceDefaults(b.surface);
    const offset=b?Math.abs(fraction)*(fraction<0?b.min??defaults.min:b.max??defaults.max):0;
    get("travel-value").textContent=b?Number(offset.toFixed(1))+"°":"";
    viewer.deflect(model.value,b?.axis??defaults?.axis,b?.base,offset);
  }
  slider.oninput=preview;
  slider.ondblclick=model.onchange=()=>{slider.value="0";preview();};
  if(surfaceNames.length)preview();
}

function updateRig() {
  if (!rig.open) return;
  const note = get("rig-note");
  if (rigError) { note.textContent = rigError; return; }
  if (!assets) {
    note.textContent = "Loading rig…";
    if (!assetsRequested) { assetsRequested = true; vscode.postMessage({type:"rigAssets"}); }
    return;
  }
  if (drawnIni === plannedIni) return;
  try {
    viewer ??= createRigViewer(rig.querySelector("canvas"), assets);
    note.textContent = viewer.update(plannedIni) || (plannedIni ? "" : "No rig to display.");
    viewer.showLinks(links.checked);
    movement();
    drawnIni = plannedIni;
  } catch (e) { note.textContent = "Rig preview unavailable: " + e.message; }
}
rig.querySelector("summary").onclick = event => {
  event.preventDefault();
  rig.open = !rig.open;
  vscode.postMessage({type:"showRig", visible:rig.open});
  updateRig();
};
button("fit-rig").onclick = () => viewer?.fit();
links.onchange = () => viewer?.showLinks(links.checked);
window.addEventListener("pagehide", () => viewer?.dispose(), {once:true});

const flightControls:FlightBinding[]=[];
function flightRows() {
  const list=get("bindings");
  const available=[...controls.values()].filter(({node})=>
    node.mesh&&enabled.has("Mesh")&&(overrides.get(node.path)??node.category)==="Mesh");
  const counts=new Map<Surface,number>();
  list.replaceChildren();
  for(const binding of flightControls) {
    const row=document.createElement("div"),top=document.createElement("div"),inputs=document.createElement("div");
    row.className="binding";
    const {surface}=binding,defaults=surfaceDefaults(surface);
    const number=(counts.get(surface)??0)+1;
    counts.set(surface,number);
    const id=surface+" "+number;
    function select(title:string,options:readonly string[],value:string,change:(value:string)=>void) {
      const field=document.createElement("select");
      field.setAttribute("aria-label",title+" for "+id);
      for(const option of options)field.add(new Option(option||"Auto",option));
      field.value=value??"";
      field.onchange=()=>{change(field.value);changed();};
      return field;
    }
    const type=select("Surface",surfaces,surface,value=>{
      binding.surface=value as Surface;
      if(!surfaceDefaults(binding.surface).sided)delete binding.side;
      flightRows();
    });
    type.className="surface";
    const model=select("Mesh",[],binding.path,value=>{binding.path=value;flightRows();});
    model.className="model";
    model.add(new Option("Select a mesh…",""));
    for(const {node} of available) {
      const option=new Option(node.name,node.path);
      option.title=node.path;
      option.disabled=flightControls.some(b=>b!==binding&&b.path===node.path);
      model.add(option);
    }
    if(binding.path&&!available.some(({node})=>node.path===binding.path))
      model.add(new Option("Unavailable · "+binding.path,binding.path));
    model.value=binding.path;
    model.title=binding.path;
    const remove=document.createElement("button");
    remove.textContent="×";remove.title="Remove "+id;remove.setAttribute("aria-label",remove.title);
    remove.onclick=()=>{flightControls.splice(flightControls.indexOf(binding),1);flightRows();changed();};
    top.append(type,String(number),model,remove);
    function field(title:string,input:HTMLElement) {
      const label=document.createElement("label");
      label.append(title,input);inputs.append(label);
    }
    const axis=select("Axis",["","X","Y","Z"],binding.axis,v=>binding.axis=v||undefined);
    axis.options[0].text="Auto · "+defaults.axis;
    field("Axis",axis);
    if(defaults.sided)field("Side",select("Side",["","Left","Right"],binding.side,v=>binding.side=v||undefined));
    for(const key of ["min","max","base"] as const) {
      const angle=document.createElement("input");
      const label=key==="min"?"Min °":key==="max"?"Max °":"Base °";
      angle.type="number";angle.step="any";angle.placeholder=key==="base"?"Model":String(defaults[key]);
      angle.setAttribute("aria-label",label+" for "+id);
      angle.value=String(binding[key]??"");
      angle.oninput=()=>{
        binding[key]=angle.value||angle.validity.badInput?angle.valueAsNumber:undefined;
        changed();
      };
      field(label,angle);
    }
    row.append(top,inputs);list.append(row);
  }
}
button("add-binding").onclick=()=>{
  flightControls.push({surface:"Aileron",path:""});
  flightRows();changed();
  get("bindings").lastElementChild.querySelector("select").focus();
};

function changed() {
  updateControls();
  for (const action of ["copy","new","save","apply"]) button(action).disabled = true;
  vscode.postMessage({type:"selection", categories:[...enabled], roles:[...overrides], distances, flightControls, request:++request});
}

function updateControls() {
  let levels = 0;
  for (const {node,row} of controls.values()) {
    const role = categoryFor(overrides.get(node.path) ?? node.category);
    row.classList.toggle("off", role === "Skip" || !enabled.has(role));
    if (role === "LOD" && enabled.has(role)) levels = Math.max(levels,lodLevel(node.name,node.mesh) || 0);
  }
  const settings = get("lod-settings");
  levels = Math.min(levels,64);
  while (settings.children.length > levels) settings.lastElementChild.remove();
  while (settings.children.length < levels) {
    const i = settings.children.length, label = document.createElement("label"), input = document.createElement("input");
    distances[i] ??= (i + 1) * 0.5;
    input.type = "number"; input.min = "0"; input.step = "any"; input.value = String(distances[i]);
    input.oninput = () => { distances[i] = input.valueAsNumber; changed(); };
    label.append("LOD" + (i + 1) + " distance (nmi) ", input);
    settings.append(label);
  }
}

function updateTags(rows: ExportRow[]) {
  const parent = (row:ExportRow) => row.path.slice(0,row.path.lastIndexOf("/"));
  const key = (row:ExportRow) => row.name + (/\[(\d+)\]$/.exec(row.path)?.[0]?.replace("["," [") ?? "");
  const groups = new Map<string,string[]>();
  for (const row of rows) {
    const path = parent(row);
    if (!groups.has(path)) groups.set(path,[]);
    groups.get(path).push(key(row));
  }
  const list = get("objects");
  for (const [index,node] of rows.entries()) {
    const control = controls.get(node.path);
    if (!control) continue;
    control.node = node;
    control.select.options[0].text = "Auto · " + node.category;
    const {chips,add} = control;
    const tagKey = JSON.stringify(node.tags);
    if (chips.dataset.tags !== tagKey) {
      if (chips.contains(document.activeElement)) add.focus();
      chips.dataset.tags = tagKey;
      chips.replaceChildren(...node.tags.map(tag => {
        const chip = document.createElement("span"), label = document.createElement("span"), remove = document.createElement("button");
        chip.className = "tag-chip";
        label.textContent = label.title = tag;
        remove.textContent = "×";
        remove.title = "Remove " + tag + " from " + node.name;
        remove.setAttribute("aria-label",remove.title);
        remove.onclick = () => vscode.postMessage({type:"removeTag",path:node.path,tag});
        chip.append(label,remove);
        return chip;
      }));
    }
    const siblings = groups.get(parent(node)), id = key(node);
    const moves = meshMoveButtons(node.name,id,siblings,direction => vscode.postMessage({type:"moveMesh",key:id,siblings,direction}));
    control.row.querySelector(".moves")?.remove();
    control.row.insertBefore(moves,control.select);
    const current = list.children[index];
    if (current !== control.row) list.insertBefore(control.row,current ?? null);
  }
  updateControls();flightRows();
}

function render(rows: ExportRow[], categories: ExportCategory[], reload = false) {
  controls.clear();
  const checks = categories.map(category => {
    if (!reload) enabled.add(category);
    const input = document.createElement("input"), label = document.createElement("label");
    input.type = "checkbox"; input.checked = enabled.has(category);
    input.value = category;
    if (category === "LOD") label.title = "Write LOD levels and switching distances in [Models]. Sea Power finds each mesh by its _lodN suffix.";
    if (category === "Damaged") label.title = "Write damage model entries in [Models]. Sea Power finds unnumbered _d variants automatically.";
    input.onchange = () => {
      if (input.checked) enabled.add(category); else enabled.delete(category);
      flightRows();changed();
    };
    label.append(input, labels[category]);
    return label;
  });
  document.querySelector(".categories").replaceChildren(...checks);
  const list = document.createDocumentFragment();
  for (const node of rows) {
    const row = document.createElement("div"), name = document.createElement("span"), select = document.createElement("select");
    row.className = "row";
    name.style.paddingInlineStart = Math.min(node.depth, 8) + "em";
    name.textContent = node.name;
    name.title = node.path + (node.mesh && node.mesh !== node.name ? "\nMesh: " + node.mesh : "") + (node.mesh ? "\n" + (node.triangles ?? 0).toLocaleString() + " triangles" : "");
    select.setAttribute("aria-label", "Export role for " + node.path);
    select.add(new Option("Auto", "Auto"));
    for (const role of [...(node.mesh ? [...categories,...specialRoles] : ["Helper"]), "Skip"]) select.add(new Option(role, role));
    select.value = overrides.get(node.path) ?? "Auto";
    select.onchange = () => {
      if (select.value === "Auto") overrides.delete(node.path);
      else overrides.set(node.path, select.value as ExportChoice);
      flightRows();changed();
    };
    const tags = document.createElement("div"), chips = document.createElement("div"), add = document.createElement("button");
    tags.className = "tags"; tags.hidden = !node.mesh;
    chips.className = "tag-list";
    add.className = "add-tag";
    add.textContent = "+";
    add.title = "Add tags to " + node.name;
    add.setAttribute("aria-label",add.title);
    add.onclick = () => vscode.postMessage({type:"addTags",path:node.path});
    tags.append(chips,add);
    controls.set(node.path,{node,row,select,chips,add});
    row.append(name, tags, select);
    list.append(row);
  }
  get("objects").replaceChildren(list);
  updateTags(rows);
}

for (const type of ["copy","new","save","target","apply","clearTarget"]) {
  button(type).onclick = () => vscode.postMessage({type, generation});
}
const smartRenames = get("smart-renames") as HTMLInputElement;
smartRenames.onchange = () => {
  for (const action of ["copy","new","save","apply"]) button(action).disabled = true;
  vscode.postMessage({type:"smartRenames",enabled:smartRenames.checked});
};
const emptyKeys = get("empty-keys") as HTMLSelectElement;
emptyKeys.onchange = () => {
  for (const action of ["copy","new","save","apply"]) button(action).disabled = true;
  vscode.postMessage({type:"emptyKeys",mode:emptyKeys.value});
};
const trackRenames = get("track-renames") as HTMLInputElement;
trackRenames.onchange = () => vscode.postMessage({type:"trackRenames",enabled:trackRenames.checked});
window.addEventListener("message", ({data}) => {
  if (typeof data.emptyKeys === "string") emptyKeys.value = data.emptyKeys;
  if (typeof data.trackRenames === "boolean") trackRenames.checked = data.trackRenames;
  if (typeof data.smartRenames === "boolean") smartRenames.checked = data.smartRenames;
  if (data.type === "model") { render(data.rows, data.categories); rig.open = data.showRig; updateRig(); }
  if (data.type === "stale") {
    generation = data.generation;
    get("status").textContent = data.error;
    for (const action of ["copy","new","save","apply"]) button(action).disabled = true;
    return;
  }
  if (data.type === "reloaded") {
    viewer?.dispose();
    viewer = undefined; assets = undefined; assetsRequested = false; drawnIni = undefined; rigError = "";
    render(data.rows,data.categories,true);
    for (const path of overrides.keys()) if (!controls.has(path)) overrides.delete(path);
  }
  if (data.type === "tags") updateTags(data.rows);
  if (data.type === "rigAssets") {
    assets = data.assets; rigError = data.error || "";
    updateRig();
  }
  if (data.type !== "preview" || data.request !== request || data.generation < generation) return;
  generation = data.generation;
  surfaceNames=data.surfaceNames??[];
  plannedIni = data.rigIni ?? data.preview;
  updateRig();
  get("heading").textContent = data.target ? "Planned changes" : "Planned INI";
  get("targetName").textContent = data.target ?? "";
  get("preview").textContent = data.preview;
  get("status").textContent = data.error || data.note || (data.count ? data.count + (data.count === 1 ? " object" : " objects") : "No exportable objects selected.");
  for (const action of ["copy","new","save"]) {
    button(action).hidden = !!data.target;
    button(action).disabled = !data.count || !!data.error;
  }
  button("apply").hidden = button("clearTarget").hidden = !data.target;
  button("apply").disabled = !data.changed || !!data.error;
});
vscode.postMessage({type:"ready"});
