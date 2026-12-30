import {logicLayout} from "./logic-layout";
import {logicCanvas} from "./logic-canvas";
import {type Tool,action,applyButton,el,pick,row,input,toggle,optionLabel} from "./scenario-toolkit";
import {connections,triggers,edges,linkEdit,activation,timeline,attachMessage,parseMessage,messageReferences,type Edge,type LinkKind} from "./scenario-logic";
import {find,get,unitPattern,sides} from "./scenario";
import type {IniSection} from "./ini";
import {truthPanel} from "./trigger-truth";
import {conditionNames,expressionRows} from "./trigger-view";
import {triggerClauses,type Clause} from "./trigger-logic";
import {gateTools,type GateActions} from "./logic-gate-tools";
import {gateDiagram,gateSummary} from "./logic-gates";
import {pretty,conditionValue} from "./scenario-fields";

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
function complex(terms:Clause[]|undefined){
  return terms&&(terms.length>1||terms[0].operator!=="IF"||typeof terms[0].target!=="string");
}
const num=(id:string)=>+id.slice(7);
const titles=(t:Tool)=>triggers(t.doc).map(s=>[s.name,"#"+num(s.name)+"  "+(get(s,"Name")||s.name)] as [string,string]);
// Display preference only. Keep it across trigger switches in this editor.
let simplifyNot=true;
export function logicTool(t:Tool){
  const all=triggers(t.doc),links=edges(t.doc),names=titles(t);
  if(!all.length){
    el("small",t.body,"This scenario has no triggers.");
    if(!t.locked)action(t.body,"Add trigger",t.newTrigger,"primary","add");
    return;
  }
  const top=row(t.body);
  const focus=pick(top,"Trigger",names,all.find(s=>s.name===t.selected)?.name);
  const initial=triggerClauses(get(find(t.doc,focus.value),"ConditionsCompleted")||"");
  const view=pick(top,"Show",["Connections","Logic gates","All triggers","Timeline"],
    complex(initial)?"Logic gates":"Connections");
  let draft:string|undefined;
  t.canLeave=()=>{
    if(draft===undefined)return true;
    t.status("Apply or discard the When changes before leaving.");
    return false;
  };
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
  const camera={x:0,y:0,zoom:1};
  let canvas:ReturnType<typeof logicCanvas>|ReturnType<typeof gateDiagram>;
  const simplify=toggle(top,"Simplify NOT",simplifyNot);
  simplify.title="Show NOT as an inversion bubble on the receiving AND or OR gate";
  const controls=row(top);
  const control=(icon:string,label:string,run:()=>void)=>{
    const b=action(controls,"",run,"",icon);b.title=b.ariaLabel=label;
  };
  control("zoom-out","Zoom out",()=>canvas.zoom(.8));
  control("zoom-in","Zoom in",()=>canvas.zoom(1.25));
  control("target","Frame connected triggers (F)",()=>canvas.fit());
  control("screen-full","Fit all triggers (Home)",()=>canvas.fit(true));
  graph.tabIndex=0;
  graph.ariaLabel="Trigger graph. Drag the background to pan, scroll to zoom.";
  t.dispose=()=>canvas?.dispose();
  t.cancelGesture=()=>canvas?.cancel();
  function refresh(keepScroll=false,dropped?:Edge){
    graph.oncontextmenu=null;
    const arrange=view.value==="All triggers";
    const reuse=keepScroll&&arrange&&canvas&&"select" in canvas?canvas:undefined;
    if(!reuse){
      canvas?.dispose();canvas=undefined;
      graph.replaceChildren();
    }
    const timeline=view.value==="Timeline";
    controls.hidden=timeline;
    simplify.parentElement.hidden=view.value!=="Logic gates";
    graph.classList.toggle("canvas",!timeline);
    graph.classList.toggle("arrange",arrange);
    graph.scrollTop=graph.scrollLeft=0;
    reset.hidden=!arrange;
    save.hidden=link.parentElement.hidden=!arrange||t.locked;
    t.status("");
    side.replaceChildren();
    const id=focus.value,s=find(t.doc,id),adjacent=links.filter(e=>e.to===id||e.from===id);
    const title=(id:string)=>names.find(n=>n[0]===id)?.[1]||id;
    const follow=(id:string)=>{focus.value=id;refresh();};
    const rule=get(s,"ConditionsCompleted")||"",terms=triggerClauses(rule);
    const definitions=conditionNames(s);
    const edit=()=>t.select(id);
    const head=row(side);
    el("strong",head,title(id));
    const pencil=action(head,"",edit,"","edit");
    pencil.ariaLabel=pencil.title="Edit trigger";
    const header=row(side);
    el("h3",header,"When");
    if(view.value!=="Logic gates"&&terms)
      action(header,"Logic gates",()=>{view.value="Logic gates";refresh();},"tool-link","circuit-board");
    const when=el("div",side,"","trigger logic-when");
    const fields=el("div",when);
    const changes=row(when);
    const canEdit=terms||(!rule&&definitions.length);
    // Gate slots follow the same pre-order as the When editor, excluding
    // provisional rows that haven't yet been added with "Add group".
    const rows=()=>Array.from(fields.querySelectorAll<HTMLElement>(".logic-row:not(.new-group *)"));
    function highlight(field:Element|null){
      const slot=field?rows().indexOf(field.closest(".logic-row")):-1;
      for(const b of graph.querySelectorAll<HTMLElement>("[data-slot]"))
        b.classList.toggle("related",b.dataset.slot===String(slot));
    }
    fields.addEventListener("focusin",e=>highlight(e.target as Element));
    fields.addEventListener("focusout",()=>highlight(null));
    const gateActions:GateActions=t.locked?undefined:{
      names:definitions,newTrigger:t.newTrigger,
      change(value){
        if(!triggerClauses(value)){t.status("This expression is too deeply nested or contains an invalid condition.");return;}
        draft=value===rule?undefined:value;
        view.value="Logic gates";refresh();
      }
    };
    function tools(clauses:Clause[]){
      if(gateActions)gateTools(graph,clauses,{...gateActions,names:rule&&!terms?[]:definitions});
    }
    function drawGates(){
      canvas?.dispose();
      graph.replaceChildren();
      const clauses=draft===undefined?terms:triggerClauses(draft);
      tools(clauses);
      if(!clauses){
        const note=el("div",graph,"","gate-empty");
        el("strong",note,title(id));
        el("small",note,rule?"Unrecognized When expression":describe(t,id));
        if(rule)el("pre",note,rule);
        action(note,"Edit trigger",edit,"","edit");
        controls.hidden=true;
        canvas=undefined;
        return;
      }
      controls.hidden=false;
      canvas=gateDiagram(graph,clauses,title(id),name=>{
        const read=(field:string)=>get(s,"Condition_"+name+"_"+field)||"";
        const value=conditionValue(read,ref=>{
          const target=find(t.doc,ref);
          return !target?ref:/^Trigger\d+$/i.test(ref)?title(target.name):t.label(target);
        });
        return {type:pretty(read("Type")),value};
      },(slot,input)=>{
        const line=rows()[slot];
        line?.querySelectorAll("select")[input?1:0]?.focus();
      },edit,simplifyNot,gateActions);
      highlight(document.activeElement);
    }
    simplify.onchange=()=>{simplifyNot=simplify.checked;drawGates();};
    function update(value:string) {
      draft=value===rule?undefined:value;
      if(view.value!=="Logic gates"){
        view.value="Logic gates";refresh();return;
      }
      preview.replaceChildren();
      renderLinks(updateTruth(value));
      pending();
      drawGates();
    }
    function pending(){
      changes.hidden=draft===undefined;
      focus.disabled=view.disabled=link.disabled=draft!==undefined;
      effects.hidden=draft!==undefined;
      t.status("");
    }
    if(canEdit)expressionRows(fields,draft??rule,definitions,t.locked,update);
    else el("small",fields,describe(t,id));
    applyButton(t,"Apply changes",()=>t.commit([{section:id,key:"ConditionsCompleted",value:draft}],id),changes);
    action(changes,"Discard",()=>{draft=undefined;refresh();},"","discard");
    const effects=el("div",side,"","logic-effects");
    pending();
    const targets=get(s,"Action_Units")?.split(",").filter(Boolean)??[];
    if(targets.length){
      el("h3",effects,"Affected units");
      for(const u of targets.map(x=>x.trim()))action(effects,optionLabel(t,u)+" · "+u,()=>t.select(u,true),"tool-link","location");
    }
    const ops=s.keys.filter(k=>/^Action_/i.test(k.name)&&!/^Action_(Units|EnableTriggers|DisableTriggers|ReactivateTriggers)$/i.test(k.name));
    if(ops.length)el("h3",effects,"Actions");
    for(const k of ops) {
      if(/^Action_UnitWaypoints$/i.test(k.name))action(effects,"Show assigned route",()=>t.select(id,true),"tool-link","map");
      else if(/^Action_.+_Message$/i.test(k.name)&&k.value&&t.openMessage){
        action(effects,pretty(k.name.slice(7))+" · "+k.value,()=>t.openMessage(k.value,id),"tool-link","comment");
      }else el("small",effects,pretty(k.name.slice(7))+" · "+k.value);
    }
    el("h3",effects,"Connections · "+adjacent.length);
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
    const list=el("div",effects,"","connection-list");
    function renderLinks(columns:{name:string;letter:string}[]){
      list.replaceChildren();
      const rest=new Set(adjacent);
      function connection(parent:HTMLElement,e:Edge,compact=false){
        const line=row(parent),out=e.from===id,target=out?e.to:e.from;
        const label=(out?"→ ":"← ")+e.kind+" · ";
        const jump=action(line,label+(compact&&/^Trigger\d+$/i.test(target)?"#"+num(target):title(target)),()=>follow(target),"tool-link");
        jump.title=jump.ariaLabel=label+title(target);
        jump.disabled=!find(t.doc,target);
        if(!t.locked){
          const remove=action(line,"",()=>review(e,true),"","close");
          remove.title=remove.ariaLabel="Review disconnection";
        }
      }
      // A _Triggers list may supply multiple sources for one Boolean input.
      // Only incoming condition edges belong to this trigger's truth table.
      for(const {name,letter} of columns){
        const inputs=adjacent.filter(e=>e.to===id&&e.condition?.toLowerCase()===name.trim().toLowerCase());
        if(!inputs.length)continue;
        const group=el("div",list,"","connection-input");
        const key=action(group,letter+" · "+name,()=>jumpToInput(name),"tool-link");
        key.title="Focus "+name;
        const links=el("div",group);
        for(const e of inputs){connection(links,e,true);rest.delete(e);}
      }
      for(const e of rest)connection(list,e);
    }
    if(!t.locked&&names.length>1){
      const kind=arrange?link:pick(effects,"Outgoing link",Object.keys(connections));
      if(arrange)el("small",effects,"Drag the right socket onto another trigger or choose a target below.");
      const target=pick(effects,"To trigger",names.filter(([n])=>n!==id),dropped?.to);
      target.onchange=()=>preview.replaceChildren();
      if(!arrange)kind.onchange=target.onchange;
      action(effects,"Review link",()=>review({from:id,to:target.value,kind:kind.value as LinkKind}),"","link");
    }
    const preview=el("div",effects,"","tool-stack");
    function jumpToInput(name?:string){
      if(view.value!=="Logic gates"){view.value="Logic gates";refresh();}
      const target=Array.from(graph.querySelectorAll<HTMLButtonElement>(".gate-card")).find(b=>
        name?b.querySelector("strong")?.textContent?.toLowerCase()===name.toLowerCase():b.classList.contains("gate-result"));
      if(!target)return;
      if(name&&!t.locked)target.click();
      else {target.focus({preventScroll:true});side.scrollTop=0;}
    }
    const updateTruth=truthPanel(side,jumpToInput);
    renderLinks(updateTruth(draft??rule,get(s,"Condition_Type")));
    if(view.value==="Logic gates"){drawGates();return;}
    if(timeline) {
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
    graph.querySelector(".gate-bar")?.remove();
    tools(terms);
    if(reuse){
      reuse.select(num(id));
      if(dropped)review(dropped);
      return;
    }
    const show=all.filter(s=>view.value==="All triggers"||s.name===id||adjacent.some(e=>e.to===s.name||e.from===s.name));
    const parents=new Map<number,Set<number>>();
    for(const e of links){
      const to=num(e.to);
      if(!parents.has(to))parents.set(to,new Set());
      parents.get(to).add(num(e.from));
    }
    const sections=new Map(show.map(s=>[num(s.name),s]));
    const nodes=show.map(s=>{
      const id=num(s.name),required=Array.from(parents.get(id)??[]);
      return {id,required,parents:required};
    });
    const plan=logicLayout(nodes,arrange?t.graphPositions:undefined);
    positions=plan.positions;
    canvas=logicCanvas(graph,{
      camera,plan,selected:num(id),arrange,editable:arrange&&!t.locked,
      select(key){
        const name=sections.get(key).name;
        if(name===focus.value)return;
        focus.value=name;
        refresh(arrange);
      },
      edit:key=>t.select(sections.get(key).name),
      move(keys){
        for(const key of keys)t.graphPositions[key]={...positions.get(key)};
        t.draw();
      },
      connect(from,to){
        focus.value=sections.get(from).name;
        refresh(true,{from:focus.value,to:sections.get(to).name,kind:link.value as LinkKind});
      },
      card(key,b){
        const section=sections.get(key);
        b.ariaLabel=title(section.name);b.dataset.trigger=section.name;
        b.title=[title(section.name),get(section,"ConditionsCompleted"),"Double-click to edit",
          arrange&&"Shift-click to select together · Shift-drag to snap"].filter(Boolean).join("\n");
        const stamp=events.find(e=>e.s===section);
        const head=el("small",b,"#"+key+(stamp?"   +"+clock(stamp.seconds):""));
        if(/true/i.test(get(section,"Disabled")))el("span",head,"Disabled");
        else if(/true/i.test(get(section,"Repeat")))el("span",head,"Repeats");
        el("strong",b,get(section,"Name")||section.name);
        const rule=describe(t,section.name);
        const clauses=triggerClauses(get(section,"ConditionsCompleted")||"");
        if(complex(clauses))gateSummary(b,clauses);
        else if(!stamp||!rule.endsWith(" elapsed"))el("span",b,rule);
        const actions=section.keys.filter(k=>/^Action_/i.test(k.name)&&!/^Action_Units$/i.test(k.name));
        el("small",b,actions.map(k=>pretty(k.name.slice(7))).join(", ")||"No actions");
      }
    });
    canvas.fit();
  }
  focus.onchange=view.onchange=()=>refresh();refresh();
}
export function unitStatus(t:Tool,info:HTMLElement,disabled:boolean,change:(disabled:boolean)=>void){
  const initial=toggle(info,"Start enabled",!disabled);
  initial.disabled=t.locked;
  const rules=triggers(t.doc).filter(s=>get(s,"Action_SetEnabledStatus")!==undefined&&
    get(s,"Action_Units")?.split(",").some(id=>id.trim().toLowerCase()===t.selected.toLowerCase()));
  if(rules.length)info.prepend(rules.length+(rules.length===1?" rule":" rules"));
  initial.onchange=()=>change(!initial.checked);
  for(const s of rules) {
    const enable=/^True$/i.test(get(s,"Action_SetEnabledStatus"));
    const name=get(s,"Name")||s.name,verb=enable?"Enable":"Disable";
    const text=name.startsWith(verb+" ")?name:verb+" · "+name;
    action(t.body,text,()=>t.select(s.name),"tool-link").title=s.name;
  }
  if(!rules.length)el("small",t.body,"No activation rules");
  return initial;
}
export function activationEditor(t:Tool,info:HTMLElement,box:HTMLDetailsElement,initial:HTMLInputElement){
  const add=action(info,"Activation rule",()=>{
    box.open=true;
    const form=el("div",t.body,"","tool-stack activation-add");
    add.hidden=true;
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
    const buttons=row(form);
    applyButton(t,"Create rule",()=>t.commit(activation(t.doc,[...members],state.value==="Enable",after.value)),buttons);
    action(buttons,"Cancel",()=>{form.remove();t.status("");add.hidden=false;add.focus();});
    state.focus();
    form.scrollIntoView({block:"nearest"});
  },"","add");
  add.title=add.ariaLabel="Add activation rule";
  add.addEventListener("click",e=>e.preventDefault());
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
  if(t.backToLogic)action(head,"Back to logic",t.backToLogic,"tool-link","arrow-left");
  const hasText=(s:IniSection)=>!!get(s,key)?.trim();
  const first=create||!key||hasText(base)?base:langs.find(hasText)??base;
  const options=langs.map(s=>[s.name,s.name+(create||hasText(s)?"":" · missing")] as [string,string]);
  const lang=pick(head,"Edit language",langs.length?options:["Language_en"],first?.name);
  if(!create&&langs.length>1)el("small",head,langs.filter(hasText).length+" of "+langs.length+" languages with text");
  const linked=key?messageReferences(t.doc,key):[];
  for(const s of linked)action(head,"Used by "+(get(s,"Name")||s.name),()=>t.select(s.name),"tool-link","references");
  const grid=el("div",t.body,"","message-grid");
  const editor=el("div",grid,"","tool-stack");
  const sample=el("div",grid,"","tool-stack");
  el("strong",sample,"Formatted preview");
  const preview=el("div",sample,"","message-sample");
  if(create)return newMessage(t,langs,lang,editor,preview);
  const original=el("details",editor);
  el("summary",original,"Reference · "+first?.name);
  const reference=el("textarea",original,decoded(get(first,key)));
  reference.readOnly=true;
  const field=el("textarea",el("label",editor,"Message text","tool-field"));
  field.spellcheck=false;
  field.readOnly=t.locked;
  const controls=row(editor);
  const apply=applyButton(t,"Apply text",()=>t.commit([{section:lang.value,key,value:encoded(field.value)}],lang.value),controls);
  const discard=action(controls,"Discard",load,"","discard");
  const copy=action(controls,"Start from "+first?.name,()=>{
    field.value=reference.value;
    field.setSelectionRange(0,0);
    update();
    field.focus();
  },"tool-link","copy");
  let language:string,source:string;
  function update(){
    const dirty=source!==field.value;
    apply.disabled=t.locked||!dirty;
    discard.hidden=!dirty;
    copy.hidden=t.locked||original.hidden||!!source||!!field.value;
    if(!dirty)t.status("");
    messagePreview(preview,field.value,find(t.doc,"Environment"));
  }
  function load(){
    language=lang.value;
    source=decoded(get(find(t.doc,language),key));
    original.hidden=language===first?.name||!reference.value;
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
