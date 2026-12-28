import {layout} from "./campaign-layout";
import {type Tool,action,applyButton,el,pick,row,input,toggle,optionLabel} from "./scenario-toolkit";
import {connections,triggers,edges,linkEdit,activation,timeline,attachMessage,parseMessage,messageReferences,type Edge,type LinkKind} from "./scenario-logic";
import {find,get,unitPattern,sides} from "./scenario";
import type {IniSection} from "./ini";
import {pretty} from "./scenario-fields";

import {clock} from "./scenario-playback-view";
function describe(t:Tool,id:string){
  const s=find(t.doc,id);
  const rule=get(s,"ConditionsCompleted");
  if(!rule){
    const legacy=get(s,"Condition_Type");
    return legacy==="Time"?clock(+get(s,"Condition_Time"))+" elapsed":legacy?pretty(legacy):"No conditions";
  }
  const match=/^<([^<>]+)>$/.exec(rule);
  if(!match)return rule;
  const prefix="Condition_"+match[1]+"_",type=get(s,prefix+"Type");
  return type==="Time"?clock(+get(s,prefix+"Time"))+" elapsed":type?pretty(type):rule;
}
const num=(id:string)=>+id.slice(7);
const titles=(t:Tool)=>triggers(t.doc).map(s=>[s.name,"#"+num(s.name)+"  "+(get(s,"Name")||s.name)] as [string,string]);
export function logicTool(t:Tool){
  const all=triggers(t.doc),links=edges(t.doc),names=titles(t);
  if(!all.length)throw Error("Add a trigger first.");
  const top=row(t.body);
  const focus=pick(top,"Trigger",names,all.find(s=>s.name===t.selected)?.name);
  const view=pick(top,"Show",["Connections","All triggers","Timeline"]);
  const body=el("div",t.body,"","logic-view"),graph=el("div",body,"","logic-chart scroll"),side=el("div",body,"","logic-side scroll");
  const events=timeline(t.doc);
  const link=pick(top,"Link type",Object.keys(connections),"Enable");
  const reset=action(top,"Auto arrange",()=>{
    for(const id of Object.keys(t.graphPositions))delete t.graphPositions[id];
    refresh();t.draw();
  },"","organization");
  link.onchange=()=>refresh(true);
  let positions:Map<number,{x:number;y:number}>;
  const save=action(top,"Save layout",()=>t.guard(()=>{
    const changes=all.flatMap(s=>{
      const p=positions.get(num(s.name)),value=Math.round(p.x)+","+Math.round(p.y);
      return get(find(t.doc,"EditorLogicLayout"),s.name)===value?[]:[{section:"EditorLogicLayout",key:s.name,value}];
    });
    if(changes.length)t.commit(changes,focus.value);
    else t.status("This layout is already saved.");
  }),"","save");
  save.title="Store node positions in [EditorLogicLayout] in this scenario";
  top.classList.add("logic-toolbar");
  function refresh(keepScroll=false,dropped?:Edge){
    const arrange=view.value==="All triggers";
    const left=graph.scrollLeft,top=graph.scrollTop;
    reset.hidden=!arrange;
    save.hidden=link.parentElement.hidden=!arrange||t.locked;
    t.status("");
    graph.replaceChildren();side.replaceChildren();
    const id=focus.value,s=find(t.doc,id),adjacent=links.filter(e=>e.to===id||e.from===id);
    const title=(id:string)=>names.find(n=>n[0]===id)?.[1]||id;
    const follow=(id:string)=>{focus.value=id;refresh();};
    const rule=get(s,"ConditionsCompleted");
    el("strong",side,title(id));
    el("small",side,rule||get(s,"Condition_Type")?describe(t,id):"No When expression");
    action(side,"Edit trigger",()=>t.select(id),"","edit");
    const targets=get(s,"Action_Units")?.split(",").filter(Boolean)??[];
    if(targets.length){
      el("h3",side,"Affected units");
      for(const u of targets.map(x=>x.trim()))action(side,optionLabel(t,u)+" · "+u,()=>t.select(u,true),"tool-link","location");
    }
    const ops=s.keys.filter(k=>/^Action_/i.test(k.name)&&!/^Action_(Units|EnableTriggers|DisableTriggers|ReactivateTriggers)$/i.test(k.name));
    for(const k of ops) {
      if(/^Action_UnitWaypoints$/i.test(k.name))action(side,"Show assigned route",()=>t.select(id,true),"tool-link","map");
      else el("small",side,pretty(k.name.slice(7))+" · "+k.value);
    }
    el("h3",side,"Connections · "+adjacent.length);
    function review(edge:Edge,remove=false) {
      t.guard(()=>{
        const change=linkEdit(t.doc,edge,remove);
        preview.replaceChildren();
        el("strong",preview,(remove?"Disconnect · ":"Connect · ")+edge.kind);
        el("small",preview,title(edge.from)+" → "+title(edge.to));
        el("pre",preview,Array.isArray(change)?change.map(c=>c.key+" = "+(c.value??"Remove")).join("\n"):change.source);
        applyButton(t,remove?"Disconnect":"Connect",()=>t.commit(change,id),preview);
        preview.scrollIntoView({block:"nearest"});
      });
    }
    for(const e of adjacent) {
      const line=row(side),out=e.from===id,target=out?e.to:e.from;
      const jump=action(line,(out?"→ ":"← ")+e.kind+" · "+title(target),()=>follow(target),"tool-link");jump.disabled=!find(t.doc,target);
      if(!t.locked)action(line,"×",()=>review(e,true)).title="Review disconnection";
    }
    if(!t.locked&&names.length>1){
      const kind=arrange?link:pick(side,"Outgoing link",Object.keys(connections));
      if(arrange)el("small",side,"Drag a link icon to another trigger or choose a target below.");
      const target=pick(side,"To trigger",names.filter(([n])=>n!==id),dropped?.to);
      target.onchange=()=>preview.replaceChildren();
      if(!arrange)kind.onchange=target.onchange;
      action(side,"Review link",()=>review({from:id,to:target.value,kind:kind.value as LinkKind}),"","link");
    }
    const preview=el("div",side,"","tool-stack");
    if(view.value==="Timeline") {
      const [h,m]=get(find(t.doc,"Environment"),"Time")?.split(",").map(Number)??[0,0];
      el("small",graph,"Elapsed time   /   Mission clock     ·     Conditional times depend on other conditions or activation.");
      for(const {s,seconds,gated} of events) {
        const entry=row(graph);
        const line=action(entry,"",()=>/^Trigger/i.test(s.name)?follow(s.name):t.select(s.name,true),"time-event"+(s.name===id?" selected":""));
        el("code",line,"+"+clock(seconds));el("small",line,clock((h*3600+m*60+seconds)%86400));
        el("strong",line,get(s,"Name")||s.name);if(gated)el("small",line,"Conditional");
        const preview=action(entry,"",()=>t.playFrom(seconds,s.name),"","debug-start");
        preview.title=preview.ariaLabel="Preview at +"+clock(seconds);
      }
      return;
    }
    const show=all.filter(s=>view.value==="All triggers"||s.name===id||adjacent.some(e=>e.to===s.name||e.from===s.name));
    const nodes=show.map(s=>{
      const parents=Array.from(new Set(links.filter(e=>e.to===s.name).map(e=>num(e.from))));
      return {id:num(s.name),required:parents,parents,s};
    });
    const plan=layout(nodes,()=>110,arrange?t.graphPositions:undefined);
    positions=plan.positions;
    const area=el("div",graph,"",arrange?"logic-area arrange":"logic-area");
    area.style.width=plan.width+"px";area.style.height=plan.height+"px";
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("width",String(plan.width));svg.setAttribute("height",String(plan.height));area.append(svg);
    for(const e of plan.edges) {
      const path=document.createElementNS(svg.namespaceURI,"path");
      path.setAttribute("d",e.path);path.setAttribute("fill","none");path.setAttribute("stroke",e.cycle?"#eaae64":"#689ac3");
      path.setAttribute("stroke-width","1.6");svg.append(path);
      const p=plan.positions.get(e.to);
      const arrow=el("span",area,"▾","logic-end");arrow.style.left=p.x+97+"px";arrow.style.top=p.y-15+"px";
    }
    let active:HTMLElement;
    for(const node of nodes){
      const {x,y}=plan.positions.get(node.id),section=node.s;
      const b=action(area,"",()=>section===s?t.select(section.name):follow(section.name),"logic-node"+(section===s?" selected":""));
      b.style.left=x+"px";b.style.top=y+"px";b.ariaLabel=title(section.name);b.dataset.trigger=section.name;
      if(arrange&&!t.locked){
        const handle=el("span",b,"","logic-port codicon codicon-link");
        handle.title="Drag to a trigger to review the link";
        handle.onclick=e=>e.stopPropagation();
        handle.onpointerdown=e=>{
          if(e.button!==0)return;
          e.stopPropagation();e.preventDefault();
          handle.setPointerCapture(e.pointerId);
          t.status("");preview.replaceChildren();
          const path=document.createElementNS(svg.namespaceURI,"path");
          path.setAttribute("class","logic-wire");svg.append(path);
          const start=handle.getBoundingClientRect(),bounds=area.getBoundingClientRect();
          let target:HTMLElement;
          const update=(m:PointerEvent)=>{
            const {clientX:cx,clientY:cy}=m,r=graph.getBoundingClientRect();
            graph.scrollBy(cx<r.left+18?-15:cx>r.right-18?15:0,cy<r.top+18?-15:cy>r.bottom-18?15:0);
            const rect=area.getBoundingClientRect();
            path.setAttribute("d","M"+(start.left+start.width/2-bounds.left)+","+(start.top+start.height/2-bounds.top)+" L"+(cx-rect.left)+","+(cy-rect.top));
            target?.classList.remove("link-target");
            target=document.elementFromPoint(cx,cy)?.closest<HTMLElement>(".logic-node");
            if(target===b)target=undefined;
            target?.classList.add("link-target");
          };
          handle.onpointermove=update;
          handle.onpointerup=m=>{
            update(m);
            if(target){
              focus.value=section.name;
              refresh(true,{from:section.name,to:target.dataset.trigger,kind:link.value as LinkKind});
            }
          };
          handle.onlostpointercapture=()=>{
            target?.classList.remove("link-target");path.remove();
            handle.onpointermove=handle.onpointerup=null;
          };
        };
      }
      if(arrange)b.onpointerdown=e=>{
        if(e.button!==0)return;
        const left=e.clientX,top=e.clientY;
        let position:{x:number;y:number};
        b.setPointerCapture(e.pointerId);
        b.onpointermove=m=>{
          const dx=m.clientX-left,dy=m.clientY-top;
          if(!position&&Math.hypot(dx,dy)<4)return;
          const snap=(v:number)=>m.shiftKey?Math.round(v/10)*10:v;
          position={x:Math.max(30,snap(x+dx)),y:Math.max(24,snap(y+dy))};
          b.style.left=position.x+"px";b.style.top=position.y+"px";
        };
        b.onpointerup=()=>{
          b.onpointermove=null;
          if(!position)return;
          t.graphPositions[node.id]=position;
          refresh(true);t.draw();
        };
        b.onpointercancel=()=>refresh(true);
      };
      const stamp=events.find(e=>e.s===section);
      el("small",b,"#"+node.id+(stamp?"   +"+clock(stamp.seconds):"")+
        (/true/i.test(get(section,"Disabled"))?"   ·   Disabled":"")+(/true/i.test(get(section,"Repeat"))?"   ·   Repeats":""));
      el("strong",b,get(section,"Name")||section.name);
      const condition=describe(t,section.name);
      if(!stamp||!condition.endsWith(" elapsed"))el("span",b,condition);
      const relates=adjacent.filter(e=>e.from===section.name||e.to===section.name);
      el("small",b,section===s?ops.map(k=>pretty(k.name.slice(7))).join(", ")||"Selected":relates.map(e=>e.kind).join(", ")||section.name);
      b.title=title(section.name)+"\n"+(get(section,"ConditionsCompleted")||"")+(arrange?"\nDrag to arrange":"");
      if(section===s)active=b;
    }
    if(dropped)review(dropped);
    if(keepScroll){graph.scrollLeft=left;graph.scrollTop=top;}
    else if(arrange)active?.scrollIntoView({block:"center",inline:"center"});
    else {graph.scrollLeft=(plan.width-graph.clientWidth)/2;graph.scrollTop=0;}
  }
  focus.onchange=view.onchange=()=>refresh();refresh();
}
export function unitStatus(t:Tool,info:HTMLElement,disabled:boolean,change:(disabled:boolean)=>void){
  const initial=toggle(t.body,"Start enabled",!disabled);
  initial.disabled=t.locked;
  const rules=triggers(t.doc).filter(s=>get(s,"Action_SetEnabledStatus")!==undefined&&
    get(s,"Action_Units")?.split(",").some(id=>id.trim().toLowerCase()===t.selected.toLowerCase()));
  const summary=()=>info.textContent=(initial.checked?"Enabled":"Disabled")+
    (rules.length?" · "+rules.length+(rules.length===1?" rule":" rules"):"");
  summary();
  initial.onchange=()=>{change(!initial.checked);summary();};
  for(const s of rules) {
    const enable=/^True$/i.test(get(s,"Action_SetEnabledStatus"));
    const name=get(s,"Name")||s.name,verb=enable?"Enable":"Disable";
    const text=name.startsWith(verb+" ")?name:verb+" · "+name;
    action(t.body,text,()=>t.select(s.name),"tool-link").title=s.name;
  }
  if(t.locked)return;
  const add=el("details",t.body);
  el("summary",add,"New activation rule");
  add.ontoggle=()=>{
    if(!add.open||add.childElementCount>1)return;
    const form=el("div",add,"","tool-stack");
    const state=pick(form,"Action",["Enable","Disable"],initial.checked?"Disable":"Enable");
    const after=pick(form,"When",[["","Mission start"],...titles(t)]);
    const targets=el("details",form),label=el("summary",targets);
    const members=new Set(t.ids);
    const count=()=>label.textContent="Affected units · "+members.size;
    count();
    targets.ontoggle=()=>{
      if(!targets.open||targets.childElementCount>1)return;
      const list=el("div",targets,"","tool-stack type-pool");
      for(const s of t.doc.sections.filter(s=>unitPattern.test(s.name))){
        const check=toggle(list,t.label(s),members.has(s.name));
        check.title=s.name;check.disabled=s.name===t.selected;
        check.onchange=()=>{if(check.checked)members.add(s.name);else members.delete(s.name);count();};
      }
    };
    applyButton(t,"Create rule",()=>t.commit(activation(t.doc,[...members],state.value==="Enable",after.value)),form);
  };
}
// Format the preview only. Mission strings must never be inserted as HTML.
function richText(box:HTMLElement,value:string){
  const stack=[{tag:"",node:box}];
  const markup=value.replace(/\[(\/?(?:b|i|u|color|size)(?:=[^\[\]]{1,24})?)\]/gi,"<$1>");
  for(const token of markup.split(/(<\/?(?:b|i|u|color|size)(?:=[^<>]{1,24})?>)/gi)){
    const match=/^<(\/?)(\w+)(?:=([^<>]+))?>$/.exec(token);
    const parent=stack.at(-1).node;
    if(!match){parent.append(token);continue;}
    const [,end,key,raw]=match,tag=key.toLowerCase(),param=raw?.replace(/^\{\*\}/,"#");
    if(end&&tag===stack.at(-1).tag){stack.pop();continue;}
    if(end||stack.length>20){parent.append(token);continue;}
    if(tag==="b"||tag==="i"||tag==="u")stack.push({tag,node:el(tag,parent)});
    else if(tag==="color"&&/^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(param)&&CSS.supports("color",param)){
      const node=el("span",parent);node.style.color=param;stack.push({tag,node});
    }else if(tag==="size"&&/^\d+%?$/.test(param)){
      const node=el("span",parent),size=parseInt(param);
      node.style.fontSize=param.endsWith("%")?Math.min(300,size)+"%":Math.max(9,Math.min(72,size))+"px";
      stack.push({tag,node});
    }else parent.append(token);
  }
}
function navalHeading(box:HTMLElement,fields:Map<string,string>,classification:string){
  const template=fields.get("template")?.trim().toLowerCase()||"usausnavy";
  const headings:Record<string,string[]>={
    usausnavy:["NAVAL MESSAGE","***"+classification+"***","NAVY DEPARTMENT"],
    usajcs:["DEPARTMENT OF DEFENSE\nJCS MESSAGE CENTER"],
    britain:["NAVAL MESSAGE",classification,"MINISTRY OF DEFENCE"],
    japan:["NAVAL MESSAGE",classification,"MARITIME STAFF OFFICE"],
    nato:["NATO MESSAGE",classification,"NAVAL COMMAND"],
    australiaran:["SIGNAL",classification,"COMAUSFLT"],
    chinaplan:["PLA NAVY MESSAGE",classification,"海军司令部"],
    chinapla:["PLA DIRECTIVE",classification,"中央军委"],
    ussr:["DIRECTIVE",classification],
    argentina:['MENSAJE "OPERACIONES"',classification]
  };
  box.dataset.template=template;
  const title=el("div",box,"","message-title");
  for(const label of Object.hasOwn(headings,template)?headings[template]:["NAVAL MESSAGE",classification])el("span",title,label);
}

// A trigger's firing time is unknown while editing. Use the scenario start for the DTG.
function navalDate(env:IniSection|undefined){
  const [year,month,day]=get(env,"Date")?.split(",").map(Number)??[];
  const [hour,minute]=get(env,"Time")?.split(",").map(Number)??[];
  const name="JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ")[month-1];
  if(!name||!year||!day||!Number.isInteger(hour)||!Number.isInteger(minute))return "";
  const two=(n:number)=>String(n).padStart(2,"0");
  return " "+two(day)+two(hour)+two(minute)+"Z "+name+" "+two(year%100);
}

function messagePreview(box:HTMLElement,text:string,env:IniSection|undefined){
  box.replaceChildren();
  if(!text.trim())return;
  const fields=parseMessage(text),style=fields.get("popupstyle")?.trim().toLowerCase();
  const role=fields.get("messagerole")?.trim().toLowerCase();
  const briefing=style==="intro"||style==="outro",naval=style==="navalmessage";
  const notification=style==="notification"||style==="radiomessage"||style==="radio message";
  const outro=role==="outro"||(style==="outro"&&role!=="intro");
  const panel=el("div",box,"","message-panel");
  panel.dataset.style=naval?"naval":notification?"notification":briefing?"briefing":"default";
  const classification=(fields.get("classification")||"Secret").replace(/^topsecret$/i,"Top Secret").toUpperCase();
  if(naval)navalHeading(panel,fields,classification);
  else richText(el("div",panel,"","message-title"),fields.get("title")??fields.get("header")??"Message");
  const content=el("div",panel,"","message-content");
  if(naval){
    const precedence=(fields.get("precedence")||"Routine").toUpperCase();
    const code=precedence==="FLASH"?"Z":precedence==="IMMEDIATE"?"O":precedence==="PRIORITY"?"P":"R";
    el("div",content,precedence+"\n"+code+navalDate(env));
    const lines=el("dl",content);
    for(const key of ["from","to","info","subj"]){
      const value=fields.get(key);
      if(!value)continue;
      el("dt",lines,key==="from"?"FM":key.toUpperCase());richText(el("dd",lines),value);
    }
  }
  const standard=naval&&!["ussr","argentina","chinapla","chinaplan","australiaran"].includes(panel.dataset.template);
  if(standard)el("div",content,classification+"\n\n");
  richText(el("div",content,"","message-body"),fields.get("body")??"");
  if(standard)el("div",content,"\n\n"+classification+"\n\nDECL OADR BT");
  const bar=el("div",panel,"","message-buttons");
  richText(el("span",bar),fields.get("buttontext")??"Close");
  if(outro)el("span",bar,"Exit mission");
  if(!naval&&(fields.has("from")||fields.has("subj")))
    el("small",box,"Set PopupStyle=NavalMessage to show the routing fields in game.");
}

const decoded=(value:string)=>value?.replace(/\\n/g,"\n")??"";
const encoded=(value:string)=>value.replace(/\r?\n/g,"\\n");

export function messagesTool(t:Tool,create=false){
  const langs=t.doc.sections.filter(s=>/^Language_\w+$/i.test(s.name));
  const key=t.messageKey,base=find(t.doc,"Language_en")??langs[0];
  const head=row(t.body);
  const first=key&&get(base,key)===undefined?langs.find(s=>get(s,key)!==undefined):base;
  const lang=pick(head,"Edit language",langs.length?langs.map(s=>s.name):["Language_en"],first?.name??base?.name);
  const linked=key?messageReferences(t.doc,key):[];
  for(const s of linked)action(head,"Used by "+(get(s,"Name")||s.name),()=>t.select(s.name),"tool-link","references");
  const grid=el("div",t.body,"","message-grid");
  const editor=el("div",grid,"","tool-stack");
  const sample=el("div",grid,"","tool-stack");
  el("strong",sample,"Formatted preview");
  const preview=el("div",sample,"","message-sample");
  if(create)return newMessage(t,langs,lang,editor,preview);
  const original=el("details",editor);
  el("summary",original,"Reference · "+base?.name);
  const reference=el("textarea",original,decoded(get(base,key)));
  reference.readOnly=true;
  const field=el("textarea",el("label",editor,"Message text","tool-field"));
  field.spellcheck=false;
  field.readOnly=t.locked;
  const controls=row(editor);
  const apply=applyButton(t,"Apply text",()=>t.commit([{section:lang.value,key,value:encoded(field.value)}],lang.value),controls);
  const discard=action(controls,"Discard",load,"","discard");
  let language:string,source:string;
  function update(){
    const dirty=source!==field.value;
    apply.disabled=t.locked||!dirty;
    discard.hidden=!dirty;
    if(!dirty)t.status("");
    messagePreview(preview,field.value,find(t.doc,"Environment"));
  }
  function load(){
    language=lang.value;
    source=decoded(get(find(t.doc,language),key));
    original.hidden=language===base?.name||!reference.value;
    field.value=source;
    field.placeholder=t.locked?"No translation":"Enter a message for "+language;
    update();
  }
  t.canLeave=()=>{
    if(field.value===source)return true;
    t.status("Apply or discard the message edits before switching.");
    return false;
  };
  lang.onchange=()=>{if(t.canLeave())load();else lang.value=language;};
  field.oninput=update;
  load();
}

function newMessage(t:Tool,langs:IniSection[],lang:HTMLSelectElement,wrap:HTMLElement,preview:HTMLElement){
  const settings=row(wrap);
  const id=pick(settings,"Trigger",[["","Unattached"],...titles(t)],/^Trigger\d+$/i.test(t.selected)?t.selected:"");
  const side=pick(settings,"To side",sides(t.doc)),style=pick(settings,"Format",["Popup","Naval","Classic"]);
  const key=input(wrap,"Message key",""),fields=el("div",wrap,"","tool-stack");
  let suggested="";
  function propose(){
    side.parentElement.hidden=!id.value;
    const prefix=id.value?"Side"+side.selectedIndex+id.value+"Message":"Message";
    let n=1,next=id.value?prefix:prefix+n;
    while(langs.some(s=>get(s,next)!==undefined))next=prefix+(++n);
    if(!key.value||key.value===suggested)key.value=next;
    suggested=next;
  }
  side.onchange=id.onchange=propose;propose();
  function render(){
    fields.replaceChildren();
    const classic=style.value==="Classic";
    const keys=style.value==="Naval"?["From","To","Info","Subj","Precedence","Classification","Template","Body"]:
      classic?["Caption","Text","Buttons"]:["Title","Body","ButtonText","PopupStyle"];
    const values=keys.map(k=>/^(Body|Text)$/.test(k)?el("textarea",el("label",fields,k,"tool-field")):input(fields,k,k.startsWith("Button")?"Close":k==="PopupStyle"?"Notification":""));
    const text=()=>values.map((v,i)=>(classic?"":keys[i]+"=")+v.value).join(classic?"|":"\n")+
      (style.value==="Naval"?"\nPopupStyle=NavalMessage":"");
    const update=()=>messagePreview(preview,text(),find(t.doc,"Environment"));
    fields.oninput=update;
    update();
    applyButton(t,"Create message",()=>{
      if(!values.some((v,i)=>/^(Body|Text|Title|Caption|Subj)$/.test(keys[i])&&v.value.trim()))throw Error("Enter message text first.");
      t.commit(attachMessage(t.doc,id.value,"Action_"+side.value+"_Message",key.value,lang.value,encoded(text())),id.value||lang.value);
    },fields);
  }
  style.onchange=render;render();
}
