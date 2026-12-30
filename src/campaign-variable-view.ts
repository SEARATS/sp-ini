import type {VariableReport,VariableRow,VariableMission,VariableAction} from "./campaign-variables";
import type {MissionNode} from "./campaign-graph";
import {groupedTree,natural,prefixParts,type Branch as Group} from "./grouped-tree";

function el<K extends keyof HTMLElementTagNameMap>(tag:K,cls="",text="") {
  const e=document.createElement(tag);
  e.className=cls;e.textContent=text;
  return e;
}
const icon=(name:string)=>el("i","codicon codicon-"+name);
const mono=(text:string)=>el("span","var-mono",text);
const short=(path:string)=>path.split(/[\\/]/).pop();
function literal(value:string) {
  return !value?"":/^true$|^false$/i.test(value)?"Boolean":Number.isFinite(Number(value))?"Number":"Text";
}

function summarize(name:string,uses:VariableRow[]) {
  const defaults=uses.filter(r=>r.role==="Default"),writes=uses.filter(r=>r.role==="Write");
  const reads=uses.filter(r=>r.role==="Read");
  const values=[...new Set(defaults.map(r=>r.value).filter(Boolean))];
  const types=new Set([...defaults,...writes].map(r=>literal(r.value)).filter(Boolean));
  const type=types.size>1?"Mixed":[...types][0]||"Unknown";
  return {name,uses,defaults,writes,reads,values,type};
}
type Item=ReturnType<typeof summarize>;
type Request=VariableAction|{kind:"group";index:number;value:string};
type Key="name"|"type"|"values"|"writes"|"reads";
const columns:[Key,string][]=[["name","Variable"],["type","Inferred type"],["values","Default"],["writes","Writes"],["reads","Reads"]];

type Branch=Group<Item>;
const total=(branch:Branch,key:"writes"|"reads")=>branch.items.reduce((n,v)=>n+v[key].length,0);

function variableTree(rows:Item[],mode:string,groups:Map<string,string>,sort:Key,asc:boolean) {
  const direction=asc?1:-1;
  return groupedTree(rows,mode,item=>{
    if(mode==="prefix")return prefixParts(item.name);
    const categories=mode==="type"?[item.type]:mode==="custom"?(groups.get(item.name)??"Ungrouped").split("/"):[];
    return categories.map(label=>({label:label.trim(),end:0})).filter(p=>p.label);
  },(a,b)=>{
    const names=natural.compare(a.label,b.label);
    if(sort==="writes"||sort==="reads")return direction*(total(a,sort)-total(b,sort))||names;
    return sort==="name"||sort===mode?direction*names:names;
  });
}

function highlighted(text:string,terms:string[]) {
  const span=mono(""),lower=text.toLowerCase();
  let at=0;
  while(at<text.length) {
    const hit=terms.map(word=>({word,index:lower.indexOf(word,at)}))
      .filter(m=>m.index>=0).sort((a,b)=>a.index-b.index||b.word.length-a.word.length)[0];
    if(!hit)break;
    span.append(text.slice(at,hit.index),el("mark","",text.slice(hit.index,hit.index+hit.word.length)));
    at=hit.index+hit.word.length;
  }
  span.append(text.slice(at));
  return span;
}

function entryCells(row:HTMLTableRowElement,item:Item,ids:number[],entries:Map<number,string>) {
  const byEntry=new Map<number,VariableRow[]>();
  for(const use of item.uses){
    const id=use.entry??0;
    if(!byEntry.has(id))byEntry.set(id,[]);
    byEntry.get(id).push(use);
  }
  for(const id of ids){
    const cell=row.insertCell(),uses=byEntry.get(id);
    if(!uses)continue;
    cell.dataset.entry=String(id);
    const heading=id?"#"+id+" "+(entries.get(id)??""):"Outside numbered entries";
    const labels:string[]=[];
    for(const role of ["Default","Write","Read"]){
      const matches=uses.filter(u=>u.role===role);
      if(!matches.length)continue;
      const values=[...new Set(matches.map(u=>u.value).filter(Boolean))];
      labels.push(role+(values.length?" · "+values.join(", "):""));
      cell.append(el("span","var-"+role.toLowerCase()+"-mark",role[0]));
    }
    cell.title=[heading,item.name,...labels].join("\n");
    cell.setAttribute("aria-label",cell.title);
  }
}

export function variableView(open:(row:VariableRow)=>void,jump:(id:number)=>void,
    change:(edit:Request,revision:number)=>void) {
  const root=el("div","var-view"),left=el("div","var-left"),right=el("div","var-right");
  const search=el("input"),scope=el("select"),usage=el("select"),info=el("span","stats");
  search.type="search";search.placeholder="Find a variable";search.setAttribute("aria-label",search.placeholder);
  scope.setAttribute("aria-label","Filter by entry");usage.setAttribute("aria-label","Filter by usage");
  for(const label of ["All variables","Has writes","No writes","No reads","No default","Different defaults"])
    usage.add(new Option(label));
  const tools=el("div","var-tools"),scroll=el("div","var-scroll"),table=el("table"),head=table.createTHead().insertRow();
  const mode=el("select"),closed=new Set<string>();
  mode.setAttribute("aria-label","Group variables by");
  for(const [label,key] of [["Prefix","prefix"],["Type","type"],["Custom groups","custom"]])
    mode.add(new Option(label,key));
  let missions:VariableMission[]=[];
  const addButton=action("New variable","add",()=>create());
  addButton.className="var-new";addButton.hidden=addButton.disabled=true;
  let groups=new Map<string,string>(),revision=0,locked=true,revealNext=false;
  const views=el("div","var-layout");
  views.setAttribute("role","group");views.setAttribute("aria-label","Variable view");
  const treeButton=action("Tree","list-tree",()=>switchView("tree"));
  const listButton=action("List","list-flat",()=>switchView("list"));
  const matrixButton=action("Matrix","table",()=>switchView("matrix"));
  views.append(treeButton,listButton,matrixButton);
  let layout:"tree"|"list"|"matrix"="tree",revealInTree=false;
  function switchView(view:typeof layout) {
    if(layout===view)return;
    layout=view;
    scroll.scrollLeft=0;
    render(false,layout==="tree"&&revealInTree);reveal();
  }
  const searchClosed=new Set<string>(),collapse=el("button");
  collapse.hidden=true;
  table.setAttribute("aria-label","Campaign variables");
  mode.onchange=()=>{searchClosed.clear();render(true);reveal();};
  tools.append(views,search,scope,usage,mode,collapse,info);
  const body=table.createTBody(),empty=el("p","var-empty"),warning=el("details","var-warning");
  const hint=el("div","var-hint");
  hint.append(icon("info"),document.createTextNode(""));
  scroll.append(table,empty);left.append(tools,warning,scroll,hint);root.append(left,right);
  let pendingEntry:number,data:Item[]=[],selected="",sort:Key="name",asc=true,entries=new Map<number,string>();
  const headers=new Map<Key,HTMLTableCellElement>();
  for(const [key,name] of columns) {
    const th=el("th"),button=el("button","",name);
    button.append(icon("arrow-up"));
    button.onclick=()=>{asc=key===sort?!asc:key!=="writes"&&key!=="reads";sort=key;render(true);reveal();};
    th.append(button);headers.set(key,th);head.append(th);
  }


  const modal=el("dialog","var-dialog"),message=el("p","warning");
  root.append(modal);
  let waiting=false,editKind:Request["kind"],editedName:string;
  modal.oncancel=e=>{if(waiting)e.preventDefault();};
  function action(label:string,glyph:string,run:()=>void,compact=false) {
    const b=el("button");
    b.type="button";b.title=label;b.setAttribute("aria-label",label);b.append(icon(glyph));if(!compact)b.append(label);
    b.onclick=run;return b;
  }
  function showForm(heading:string,submitLabel:string,fields:HTMLElement,control:HTMLInputElement|HTMLSelectElement,
      request:()=>Request) {
    const head=el("div","bar"),foot=el("footer"),form=el("form");
    head.append(el("h2","",heading),action("Close","close",()=>{if(!waiting)modal.close();},true));
    message.textContent="";message.setAttribute("role","alert");
    const submit=el("button","primary",submitLabel);
    const cancel=el("button","","Cancel");cancel.type="button";cancel.onclick=()=>modal.close();
    foot.append(cancel,submit);form.append(head,fields,message,foot);
    const editRevision=revision;
    form.onsubmit=e=>{
      e.preventDefault();
      if(waiting)return;
      if(revision!==editRevision) {message.textContent="The campaign changed. Reopen this edit to review it.";return;}
      const edit=request();
      if(!edit)return;
      editKind=edit.kind;editedName=edit.kind==="create"?edit.name:inspected.name;
      waiting=true;cancel.disabled=submit.disabled=true;
      submit.textContent="Applying…";
      change(edit,editRevision);
    };
    modal.setAttribute("aria-label",heading);
    modal.replaceChildren(form);modal.showModal();control.focus();
    if(control instanceof HTMLInputElement)control.select();
  }

  function hasDefault(item:Item,mission:VariableMission) {
    return item?.defaults.some(row=>mission.entries.includes(row.entry));
  }
  function create(item?:Item) {
    const fields=el("div","fields"),name=el("input"),value=el("input");
    const nameLabel=el("label","","Variable name"),valueLabel=el("label");
    name.required=value.required=true;name.spellcheck=value.spellcheck=false;
    name.placeholder="e.g. Fleet_FuelLow";name.value=item?.name??"";name.readOnly=!!item;
    nameLabel.append(name);
    const type=el("small"),caption=el("span","var-lineup","Default value");
    caption.append(type);
    const suggestions=el("datalist");suggestions.id="variableDefaults";
    for(const v of new Set([...(item?.values??[]),"False","True"]))suggestions.append(new Option(v));
    value.setAttribute("list",suggestions.id);
    value.value=item?(item.values.length===1?item.values[0]:""):"False";
    value.placeholder="Enter a value";
    const infer=()=>{type.textContent=literal(value.value.trim());};
    value.oninput=infer;infer();
    valueLabel.append(caption,value,suggestions);
    const section=el("fieldset"),title=el("legend","","Missions");
    const filter=el("input"),bar=el("div","var-lineup"),count=el("small");
    filter.type="search";filter.placeholder="Find a mission";filter.setAttribute("aria-label",filter.placeholder);
    const list=el("div","choices var-missions"),empty=el("small","","No matching missions");
    const choices=missions.map((mission,index)=>{
      const label=el("label","check"),box=el("input");
      box.type="checkbox";
      const problem=mission.problem||(hasDefault(item,mission)?"Already defined":"");
      box.disabled=!!problem;
      box.checked=!problem&&mission.entries.includes(Number(scope.value));
      const ids=mission.entries.map(id=>"#"+id).join(", ");
      const names=mission.entries.map(id=>entries.get(id)??short(mission.file)).join(" / ");
      label.title=mission.file;
      label.append(box,el("span","var-id",ids),el("span","var-mission-name",names));
      if(problem)label.append(el("small","",problem));
      list.append(label);
      return {index,box,label,search:(ids+" "+names+" "+mission.file).toLowerCase()};
    });
    const selectedFiles=()=>choices.filter(x=>x.box.checked).map(x=>x.index);
    const checkAll=action("Select all","check-all",()=>{
      for(const {label,box} of choices)if(!label.hidden&&!box.disabled)box.checked=true;
      update();
    });
    const clear=action("Clear","clear-all",()=>{for(const {box} of choices)box.checked=false;update();});
    const update=()=>{
      const term=filter.value.trim().toLowerCase();
      for(const c of choices)c.label.hidden=!c.search.includes(term);
      empty.hidden=choices.some(c=>!c.label.hidden);
      checkAll.disabled=!choices.some(c=>!c.label.hidden&&!c.box.disabled&&!c.box.checked);
      checkAll.title=term?"Select matches":"Select all";
      checkAll.setAttribute("aria-label",checkAll.title);checkAll.lastChild.textContent=checkAll.title;
      const n=selectedFiles().length;
      clear.disabled=!n;
      count.textContent=n+(n===1?" file selected":" files selected");
      message.textContent="";
    };
    bar.append(count,checkAll,clear);list.append(empty);
    filter.oninput=update;list.onchange=update;update();
    filter.onkeydown=e=>{
      if(e.key!=="Enter")return;
      e.preventDefault();choices.find(c=>!c.label.hidden&&!c.box.disabled)?.box.focus();
    };
    section.append(title,filter,bar,list);
    fields.append(nameLabel,valueLabel,section);
    showForm(item?"Add to missions":"New variable",item?"Add to missions":"Create variable",fields,item?value:name,()=>{
      const targets=selectedFiles(),key=name.value.trim();
      if(!item&&data.some(v=>v.name.toLowerCase()===key.toLowerCase())) {
        message.textContent="This variable already exists. Select it and use Add to missions.";name.focus();return;
      }
      if(!targets.length) {message.textContent="Choose at least one mission.";filter.focus();return;}
      return {kind:"create",index:item?.uses[0].index,name:key,value:value.value.trim(),missions:targets};
    });
  }

  function edit(item:Item,kind:"rename"|"default"|"group",row=item.uses[0]) {
    const rename=kind==="rename",group=kind==="group";
    const fields=el("div","fields");
    const value=group?groups.get(item.name)??"":rename?item.name:row.value;
    const choices=row.target?.choices?.length?row.target.choices:literal(value)==="Boolean"?["True","False"]:undefined;
    const control=!rename&&!group&&choices?el("select"):el("input");
    if(control instanceof HTMLSelectElement) {
      for(const text of new Set([...choices,value].filter(Boolean)))control.add(new Option(text));
    } else if(group) {
      const names=el("datalist");names.id="groupNames";
      for(const name of new Set(groups.values()))names.append(new Option(name));
      control.setAttribute("list",names.id);fields.append(names);control.placeholder="e.g. Fleet / Carriers";
    } else if(!rename&&literal(value)==="Number") {control.type="number";control.step="any";}
    control.value=value;control.required=!group;control.spellcheck=false;
    const label=el("label","",group?"Group path":rename?"New name":"Default value");
    label.append(control);fields.append(mono(item.name),label);
    const all=el("input");all.type="checkbox";
    if(group)fields.append(el("small","","Use / for nested groups. Clear the path to remove this assignment. Saved in this workspace."));
    else {
      const refs=rename?item.uses:item.defaults;
      const targets=new Map<string,VariableRow>();
      for(const ref of refs)targets.set(JSON.stringify([ref.file,ref.line,ref.start]),ref);
      if(!rename&&targets.size>1) {
        const option=el("label","check");
        option.append(all,"Apply to all "+targets.size+" defaults");fields.append(option);
      }
      const caption=el("small"),list=el("div","choices var-files");
      function preview() {
        const files=new Map<string,VariableRow[]>();
        for(const ref of rename||all.checked?targets.values():[row]) {
          if(!files.has(ref.file))files.set(ref.file,[]);
          files.get(ref.file).push(ref);
        }
        caption.textContent=(rename?targets.size+" references across ":"Editing ")+files.size+(files.size===1?" file":" files");
        list.replaceChildren();
        for(const [path,uses] of files) {
          const file=el("div","var-file");
          file.title=path;
          file.append(el("span","",path.replace(/^campaigns[\\/][^\\/]+[\\/]/i,"")),
            mono(rename?String(uses.length):uses.map(u=>u.value||"—").join(", ")));
          list.append(file);
        }
      }
      fields.append(caption,list);all.onchange=preview;preview();
    }
    showForm(group?"Custom group":rename?"Rename variable":"Edit default",group?"Save group":rename?"Rename":"Apply",
      fields,control,()=>({kind,index:row.index,value:control.value.trim(),all:all.checked}));
  }
  function result(reply:{error?:string;renamed?:string;groups?:[string,string][]}) {
    waiting=false;
    if(reply.error) {
      message.textContent=reply.error;
      for(const b of modal.querySelectorAll<HTMLButtonElement>("footer button"))b.disabled=false;
      modal.querySelector("footer .primary").textContent="Retry";
      return;
    }
    groups=new Map(reply.groups);
    modal.close();selected=reply.renamed??editedName;
    if(reply.renamed||editKind==="create"){search.value="";revealNext=true;}
    if(editKind==="create"){scope.value="";usage.selectedIndex=0;pendingEntry=undefined;}
    if(editKind==="group") {layout="tree";mode.value="custom";render(false,true);reveal();}
  }

  let inspected:Item;
  function inspect(item:Item,entry?:number) {
    inspected=item;
    right.replaceChildren();right.scrollTop=0;
    if(!item)return;
    const title=el("div","var-title");
    title.append(icon("symbol-variable"),el("h2","var-mono",item.name));
    const rename=action("Rename","edit",()=>edit(item,"rename"));
    rename.disabled=locked;
    const groupButton=action("Group","folder",()=>edit(item,"group"));
    groupButton.title=groups.get(item.name)??"Assign a custom group";
    title.append(rename,groupButton);right.append(title);
    if(!locked&&missions.some(m=>!m.problem&&!hasDefault(item,m))) {
      const extend=action("Add to missions","add",()=>create(item));
      extend.className="var-extend";right.append(extend);
    }
    const scoped=(uses:VariableRow[])=>entry===undefined?uses:uses.filter(r=>(r.entry??0)===entry);
    const values=[...new Set(scoped(item.writes).map(r=>r.value).filter(Boolean))];
    if(values.length) {
      const line=el("div","var-values");
      line.append(el("span","stats","Written values and changes"),mono(values.join("  ·  ")));right.append(line);
    }
    function group(label:string,uses:VariableRow[],expand=true) {
      if(!uses.length)return;
      const area=el("details"),summary=el("summary","",label+" ("+uses.length+")");
      area.open=expand;area.append(summary);
      const groups=new Map<string,VariableRow[]>();
      for(const use of uses) {
        const key=use.entry?"#"+use.entry:use.file;
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push(use);
      }
      for(const [,rows] of [...groups].sort((a,b)=>(a[1][0].entry??0)-(b[1][0].entry??0))) {
        const {entry,file}=rows[0];
        const title=el("div","var-subhead");
        if(entry && entries.has(entry)) {
          const link=el("button","var-jump");
          link.append(el("span","var-id","#"+entry),el("span","",entries.get(entry)),icon("type-hierarchy"));
          link.title="Show #"+entry+" in graph";link.onclick=()=>jump(entry);
          title.append(link);
        } else title.append(icon("file-code"),short(file));
        area.append(title);
        for(const row of rows) {
          const source=el("button","var-source");
          const context=row.role==="Default" && row.reason==="CampaignVariables" ? short(row.file) :
            row.section==="XML" ? short(row.file)+" · "+row.reason :
            row.role==="Read"&&!/^mission\d+$/i.test(row.section) ? row.reason+" · "+row.section : row.reason;
          source.title="Open "+row.file+" on line "+(row.line+1)+"\n["+row.section+"] "+row.reason+" "+row.value;
          source.onclick=()=>open(row);
          source.append(el("span","var-reason",context),mono(row.value||"—"),el("span","var-line",String(row.line+1)),icon("go-to-file"));
          if(row.role==="Default"&&!locked) {
            const line=el("div","var-default");
            line.append(source,action("Edit default in "+short(row.file),"edit",()=>edit(item,"default",row),true));
            area.append(line);
          } else area.append(source);
        }
      }
      right.append(area);
    }
    if(entry!==undefined){
      const reset=action("Show all uses","clear-all",()=>{
        body.querySelector(".var-picked")?.classList.remove("var-picked");
        inspect(item);
      });
      reset.className="var-extend";
      right.append(reset);
    }
    group("Defaults",scoped(item.defaults),entry!==undefined||item.defaults.length<=3||item.values.length>1);
    group("Writes",scoped(item.writes));
    group("Reads",scoped(item.reads));
  }

  function render(keepInspector=false,showSelection=false) {
    const query=search.value.trim().toLowerCase(),terms=query.split(/\s+/).filter(Boolean),id=Number(scope.value);
    hint.lastChild.textContent=id?"Showing variables used by #"+id+". Counts and references cover the whole campaign.":
      "Values come from campaign files. Defaults can differ between missions.";
    const rows=data.filter(v=>terms.every(term=>v.name.toLowerCase().includes(term)) && (!id || v.uses.some(u=>u.entry===id)) &&
      [true,!!v.writes.length,!v.writes.length,!v.reads.length,!v.defaults.length,v.values.length>1][usage.selectedIndex]);
    rows.sort((a,b)=>{
      const cmp=sort==="writes"||sort==="reads" ? a[sort].length-b[sort].length :
        natural.compare(String(a[sort]),String(b[sort]));
      return (asc?cmp:-cmp)||natural.compare(a.name,b.name);
    });
    for(const [key,th] of headers) {
      th.setAttribute("aria-sort",sort===key?asc?"ascending":"descending":"none");
      th.querySelector("i").className="codicon codicon-arrow-"+(asc?"up":"down");
    }
    const active=rows.find(v=>v.name===selected)??(keepInspector&&rows.includes(inspected)?inspected:rows[0]);
    const flat=layout!=="tree",matrix=layout==="matrix";
    treeButton.setAttribute("aria-pressed",String(!flat));
    listButton.setAttribute("aria-pressed",String(layout==="list"));
    matrixButton.setAttribute("aria-pressed",String(matrix));
    table.classList.toggle("var-matrix",matrix);
    const ids=matrix?[...new Set(rows.flatMap(v=>v.uses.map(u=>u.entry??0)))].sort((a,b)=>a-b):[];
    if(matrix){
      hint.lastChild.textContent="D Default   ·   W Write   ·   R Read   ·   Select a cell for its sources or a heading for the graph.";
      head.replaceChildren(headers.get("name"));
      for(const id of ids){
        const th=el("th"),label=id?"#"+id:"File";
        if(id){
          const button=el("button","",label);
          button.title="Show "+label+" "+(entries.get(id)??"")+" in graph";
          button.setAttribute("aria-label",button.title);
          button.onclick=()=>jump(id);
          th.append(button);
        }else{
          th.textContent=label;
          th.title="Uses outside numbered campaign entries";
        }
        head.append(th);
      }
    }else head.replaceChildren(...headers.values());
    mode.hidden=flat;
    const tree=variableTree(rows,flat?"flat":mode.value,groups,sort,asc);
    const folded=query?searchClosed:closed;
    const branches=tree.filter((n):n is Branch=>"path" in n);
    const activeNode=tree.find(n=>"item" in n&&n.item===active);
    const parents=new Set<Branch>();
    for(let p=activeNode?.parent;p;p=p.parent) {
      parents.add(p);
      if(showSelection||(!query&&revealInTree))folded.delete(p.path);
    }
    if(!flat&&!query)revealInTree=false;
    const expand=branches.some(n=>folded.has(n.path));
    collapse.hidden=!branches.length;
    collapse.title=expand?"Expand all":"Collapse all";
    collapse.setAttribute("aria-label",collapse.title);
    collapse.replaceChildren(icon(expand?"expand-all":"collapse-all"));
    collapse.onclick=()=>{
      for(const n of branches)if(expand)folded.delete(n.path);else folded.add(n.path);
      render(true);
    };
    info.textContent=rows.length===data.length?String(data.length):rows.length+" / "+data.length;
    table.setAttribute("role",flat?"grid":"treegrid");
    const prior=body.contains(document.activeElement)?(document.activeElement as HTMLElement).dataset.key:undefined;
    body.replaceChildren();if(matrix||!keepInspector||inspected!==active)inspect(active);
    empty.hidden=!!rows.length;
    empty.textContent=data.length?"No variables match these filters.":"No campaign variables found.";
    const elements=new Map<Branch,HTMLTableRowElement>();
    let current:HTMLTableRowElement,restore:HTMLTableRowElement;
    for(const node of tree) {
      const parent=elements.get(node.parent);
      if(node.parent&&(!parent||folded.has(node.parent.path)))continue;
      const row=body.insertRow(),name=row.insertCell();
      row.tabIndex=-1;
      row.dataset.key="path" in node?node.path:"item:"+node.item.name;
      if(row.dataset.key===prior)restore=row;
      if(!flat)row.setAttribute("aria-level",String(node.depth+1));
      const line=el("div","var-name");
      for(let level=0;level<node.depth;level++)line.append(el("span","var-guide"));
      name.append(line);
      if("path" in node) {
        const expanded=!folded.has(node.path);
        elements.set(node,row);
        row.className="var-branch";
        row.setAttribute("aria-expanded",String(expanded));
        row.classList.toggle("var-ancestor",parents.has(node));
        if(!expanded&&parents.has(node))current=row;
        line.append(icon(expanded?"chevron-down":"chevron-right"),icon(expanded?"folder-opened":"folder"),
          highlighted(node.label,terms),el("span","var-size",String(node.items.length)));
        name.title=node.path.split("/").slice(1).join(" / ")+" · "+node.items.length+" variables";
        row.insertCell();row.insertCell();
        for(const key of ["writes","reads"] as const) {
          const cell=row.insertCell();cell.textContent=String(total(node,key));
          cell.title="Total for "+node.items.length+" variables";
        }
        row.onclick=()=>{
          if(expanded)folded.add(node.path);else folded.delete(node.path);
          row.focus({preventScroll:true});render(true);
        };
      } else {
        const v=node.item;
        const glyph=icon(({Boolean:"symbol-boolean",Number:"symbol-number",Text:"symbol-string"})[v.type]??"symbol-variable");
        line.append(glyph,highlighted(node.display,terms));name.title=v.name;
        name.setAttribute("aria-label",v.name);
        row.dataset.kind=v.type;
        if(matrix) {
          entryCells(row,v,ids,entries);
        }else{
          const type=row.insertCell(),value=row.insertCell();
          type.textContent=v.type==="Unknown"?"—":v.type;
          value.append(mono(v.values.length>2?v.values.length+" values":v.values.join(" / ")||"—"));
          value.title=v.values.join(", ")||"No explicit default found";
          for(const count of [v.writes.length,v.reads.length]) {
            const cell=row.insertCell();cell.textContent=String(count);if(!count)cell.className="var-zero";
          }
        }
        row.setAttribute("aria-selected",String(active===v));
        if(active===v)current=row;
        row.onclick=e=>{
          body.querySelector('[aria-selected="true"]')?.setAttribute("aria-selected","false");
          for(const ancestor of body.querySelectorAll(".var-ancestor"))ancestor.classList.remove("var-ancestor");
          for(let p=node.parent;p;p=p.parent)elements.get(p).classList.add("var-ancestor");
          selected=v.name;revealInTree=flat||!!query;
          row.setAttribute("aria-selected","true");
          body.querySelector(".var-picked")?.classList.remove("var-picked");
          const cell=matrix&&(e.target as HTMLElement).closest("td[data-entry]");
          if(cell){
            cell.classList.add("var-picked");
            inspect(v,Number(cell.getAttribute("data-entry")));
          }else inspect(v);
          row.focus({preventScroll:true});
        };
      }
      row.onfocus=()=>{
        const previous=body.querySelector<HTMLElement>('[tabindex="0"]');
        if(previous)previous.tabIndex=-1;
        row.tabIndex=0;
      };
      row.onkeydown=e=>{
        if(matrix&&(e.key==="ArrowLeft"||e.key==="ArrowRight")){
          e.preventDefault();
          const cells=[row.cells[0],...row.querySelectorAll<HTMLTableCellElement>("td[data-entry]")];
          const current=cells.findIndex(c=>c.classList.contains("var-picked"));
          const next=cells[Math.max(0,current)+(e.key==="ArrowLeft"?-1:1)];
          if(next){
            next.click();
            if(next===row.cells[0])scroll.scrollLeft=0;
            else next.scrollIntoView({block:"nearest",inline:"nearest"});
          }
          return;
        }
        const branch="path" in node;
        const index=row.sectionRowIndex;
        let target:HTMLTableRowElement;
        switch(e.key) {
          case "ArrowUp":target=body.rows[index-1];break;
          case "ArrowDown":target=body.rows[index+1];break;
          case "Home":target=body.rows[0];break;
          case "End":target=body.rows[body.rows.length-1];break;
          case "ArrowLeft":
            if(branch&&!folded.has(node.path))row.click();else target=parent;
            break;
          case "ArrowRight":
            if(branch&&folded.has(node.path))row.click();else if(branch)target=body.rows[index+1];
            break;
          case "Enter":case " ": row.click();break;
          case "F2":if(!branch&&!locked)edit(node.item,"rename");break;
          default:return;
        }
        e.preventDefault();
        if(target) {
          if(target.hasAttribute("aria-selected"))target.click();else target.focus({preventScroll:true});
          target.scrollIntoView({block:"nearest"});
        }
      };
    }
    const tabStop=restore??current??body.rows[0];
    if(tabStop)tabStop.tabIndex=0;
    restore?.focus({preventScroll:true});
  }
  search.oninput=scope.onchange=usage.onchange=()=>{pendingEntry=undefined;searchClosed.clear();scroll.scrollTop=0;render();};
  search.onkeydown=e=>{if(e.key==="Enter")body.querySelector<HTMLElement>('[tabindex="0"]')?.focus();};
  warning.hidden=true;
  empty.textContent="Reading campaign variables…";
  function reveal() {
    body.querySelector('[aria-selected="true"],.var-ancestor[aria-expanded="false"]')?.scrollIntoView({block:"nearest"});
  }
  return {root,search,reveal,result,addButton,
    focus(name:string) {
      pendingEntry=undefined;scope.value="";usage.selectedIndex=0;search.value="";selected=name;
      render(false,true);reveal();
    },
    filter(entry?:number) {
      pendingEntry=entry;
      search.value="";usage.selectedIndex=0;scope.value=String(entry??"");
      scroll.scrollTop=0;render();
    },
    update(report:VariableReport,nodes:MissionNode[],next:number,readOnly:boolean,assignments:[string,string][]) {
      revision=next;locked=readOnly;groups=new Map(assignments);
      missions=report.missions;
      addButton.disabled=locked||!missions.some(m=>!m.problem);
      addButton.title=locked?"This campaign is read-only.":addButton.disabled?"No available mission files.":"New variable";
      const byName=new Map<string,VariableRow[]>();
      for(const row of report.rows) {
        if(!byName.has(row.name))byName.set(row.name,[]);
        byName.get(row.name).push(row);
      }
      data=Array.from(byName,([name,uses])=>summarize(name,uses));
      entries=new Map(nodes.map(n=>[n.id,n.name]));
      const prior=pendingEntry?String(pendingEntry):scope.value;pendingEntry=undefined;
      scope.replaceChildren(new Option("All entries",""));
      for(const [id,name] of entries)scope.add(new Option("#"+id+"  "+name,String(id)));
      if(entries.has(Number(prior)))scope.value=prior;
      warning.replaceChildren();warning.hidden=!report.missing.length&&!report.partial.length;
      if(!warning.hidden) {
        warning.append(el("summary","","Partial results · "+(report.missing.length+report.partial.length)+" files"));
        for(const file of report.missing)warning.append(el("p","","Unavailable · "+file));
        for(const file of report.partial)warning.append(el("p","","Directives or incomplete rules · "+file));
      }
      const first=!selected;
      if(first)selected=(data.find(v=>v.values.length>1&&v.writes.length&&v.reads.length)??
        data.find(v=>v.writes.length&&v.reads.length)??data[0])?.name??"";
      const top=right.scrollTop;
      render(false,revealNext);right.scrollTop=revealNext?0:top;
      if(first||revealNext)reveal();revealNext=false;
      return data.length;
    }
  };
}
