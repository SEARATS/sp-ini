import type {EntityScene} from "./entity-model";
import {systemIndex} from "./system-links";

export function systemLinksView(select:(id:string)=>void,open:(id:string)=>void,redraw:()=>void) {
  const panel=document.querySelector<HTMLDetailsElement>("#system-links");
  if(!panel)return;
  const picker=document.createElement("select"),body=document.createElement("div");
  picker.ariaLabel="Inspect system";
  picker.onchange=()=>select(picker.value);
  panel.append(picker,body);
  let index:ReturnType<typeof systemIndex>,picked:string;
  function label(id:string) {
    const node=index.nodes.get(id);
    return node&&"system" in node&&node.system?node.name+" · "+node.system:node?.name;
  }
  function render(id:string) {
    picked=id;
    if(!panel.open||!index)return;
    body.replaceChildren();
    const node=index.nodes.get(id);
    picker.value=node&&"connections" in node?id:"";
    if(!node||!("connections" in node)&&!index.incoming.has(id)) {
      body.textContent="Choose a system or select a linked part in the preview.";
      return;
    }
    function row(text:string,name:string,target?:string) {
      const line=document.createElement("div"),key=document.createElement("span");
      key.textContent=text;line.append(key);
      if(target) {
        const go=document.createElement("button");
        go.textContent=name;go.title="Select "+name;go.onclick=()=>select(target);
        line.append(go);
      } else line.append(name);
      body.append(line);return line;
    }
    const title=row("Section",node.name);
    if(node.source) {
      const jump=document.createElement("button");
      jump.textContent="Source";
      jump.title=jump.ariaLabel="Open ["+node.name+"] in source";jump.onclick=()=>open(id);
      title.append(jump);
    }
    if("connections" in node) {
      for(const {key,name,target} of node.connections.links) {
        const role=key.replace(/^Associated/i,"").replace(/([a-z])([A-Z0-9])/g,"$1 $2");
        if(index.nodes.has(target))row(role,label(target),target);
        else {
          const match=index.meshNames.get(target);
          const missing=match?row(role,name+" · mesh only",match):row(role,name+" · unlinked");
          missing.className="unlinked";
          missing.title=match?"Only the mesh name matches. Check ["+label(match)+"].":key+"="+name+" has no target in this preview.";
        }
      }
      for(const store of node.connections.stores)row("Ammunition",store.name+(store.count?" × "+store.count:""));
    }
    const incoming=index.incoming.get(id);
    if(incoming) {
      const heading=document.createElement("strong");
      heading.textContent="Used by · "+incoming.size;
      body.append(heading);
      for(const target of incoming) {
        const system=index.nodes.get(target);
        const choice=document.createElement("button");
        choice.textContent=label(system.id);choice.onclick=()=>select(system.id);
        body.append(choice);
      }
    }
  }
  panel.ontoggle=()=>{render(picked);redraw();};
  return {
    update(scene:EntityScene) {
      index=systemIndex(scene);
      panel.hidden=!index.systems.length;
      picker.replaceChildren(new Option("Choose a system…",""));
      picker.options[0].disabled=true;
      for(const group of new Set(index.systems.map(o=>o.group))) {
        const list=document.createElement("optgroup");list.label=group;
        for(const o of index.systems)if(o.group===group)list.append(new Option(label(o.id),o.id));
        picker.append(list);
      }
    },
    related:(id:string)=>panel.open?index?.neighbors.get(id):undefined,
    render
  };
}
