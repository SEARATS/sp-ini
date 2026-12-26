import {element,button,select} from "./list-controls";
import {comparisons,variableTerm} from "./variable-checks";

let names:HTMLDataListElement;
export function setVariableNames(values:Iterable<string>) {
  if(!names) {
    names=element("datalist");
    names.id="campaign-variable-names";
    document.body.append(names);
  }
  names.replaceChildren(...[...new Set(values)].sort().map(name=>new Option(name,name)));
}

function conditionRow(row:HTMLElement,item:string,i:number,locked:boolean,update:(value:string)=>void) {
  const term=item===""?{name:"",value:"",check:"IsTrue"}:variableTerm(item);
  if(!term) {
    const raw=element("input");
    raw.ariaLabel="Custom condition "+(i+1);raw.value=item;raw.readOnly=locked;
    raw.oninput=()=>update(raw.value);
    row.append(raw);
    return;
  }
  variableControls(row,term,locked,({name,check,value})=>{
    update(check.startsWith("Is")?name+","+check:[name,check,value].join(","));
  },i+1);
}

export function variablePicker(value:string,locked:boolean,update:(value:string)=>void,suffix="") {
  if(!names)setVariableNames([]);
  const variable=select("Variable"+suffix);
  variable.disabled=locked;variable.required=true;
  variable.add(new Option(value||"Select variable…",value));
  variable.title=value;
  // Resolve options on demand, including variables indexed after this form opened.
  let first:Element;
  function fill() {
    if(first===names.firstElementChild)return;
    first=names.firstElementChild;
    const current=variable.value;
    variable.replaceChildren(new Option(current||"Select variable…",current));
    variable.options[0].disabled=!current;
    for(const option of names.options)if(option.value!==current)variable.add(new Option(option.value,option.value));
    variable.add(new Option("Enter a name…",""));
  }
  variable.onfocus=variable.onpointerdown=variable.onkeydown=fill;
  variable.onchange=()=>{
    if(variable.value){variable.title=variable.value;update(variable.value);return;}
    const input=element("input");
    input.required=true;input.placeholder="Campaign variable";input.spellcheck=false;
    input.setAttribute("list",names.id);input.ariaLabel=variable.ariaLabel;
    input.pattern="[^,\\|\\s]+";
    input.value=variable.title;
    input.oninput=()=>update(input.value);
    variable.replaceWith(input);input.focus();input.select();
  };
  return variable;
}

type Term=ReturnType<typeof variableTerm>;
export function variableControls(row:HTMLElement,term:Term,locked:boolean,update:(term:Term)=>void,index?:number) {
  const suffix=index?" "+index:"";
  let name=term.name;
  const variable=variablePicker(name,locked,next=>{name=next;save();},suffix);
  const compare=select("Comparison"+suffix),arg=element("input");
  for(const [id,label] of Object.entries(comparisons))compare.add(new Option(label,id));
  compare.value=term.check;compare.disabled=locked;
  arg.setAttribute("list",names.id);arg.spellcheck=false;arg.pattern="[^,\\|]*";
  arg.value=term.value;arg.ariaLabel="Comparison value"+suffix;
  function reflect() {
    const type=compare.value;
    compare.title=type;
    arg.hidden=type.startsWith("Is");arg.disabled=locked||arg.hidden;
    arg.required=!arg.hidden&&type!=="StringEqual";
    arg.placeholder=type==="BoolEqual"?"True, False or variable":type==="StringEqual"?"Text or variable":"Number or variable";
  }
  function save() {
    update({name,check:compare.value,value:arg.value});
  }
  arg.oninput=save;
  compare.onchange=()=>{reflect();save();};
  reflect();
  row.append(variable,compare,arg);
}

type RecordValue=(value:string)=>void;
export function conditionList(key:string,title:string,value:string,locked:boolean,save:RecordValue,showRaw=true) {
  const root=element("div","","variable-checks wide"),head=element("div","","check-tools");
  const label=element("span",title),count=element("span","","check-count");
  const rows=element("div","","check-rows"),raw=element("textarea");
  raw.hidden=true;raw.readOnly=locked;raw.spellcheck=false;raw.rows=3;raw.value=value??"";
  raw.ariaLabel=title+" raw value";
  root.setAttribute("role","group");root.ariaLabel=title;
  function identify(id:string) { root.dataset.key=raw.name=label.title=id; }
  identify(key);
  const split=()=>raw.value?raw.value.split("|"):[];
  let items=split();
  function sync() {
    raw.value=items.join("|");save(raw.value);
  }
  const toggle=button("Raw",()=>{
    raw.hidden=!raw.hidden;
    if(raw.hidden)items=split();
    render();
    if(!raw.hidden)raw.focus();
  });
  const add=button("Add condition",()=>{
    items.push("");render();
    rows.lastElementChild.querySelector<HTMLElement>("select,input").focus();
  });
  add.ariaLabel=add.title="Add condition to "+title;
  add.className="check-add";
  raw.oninput=()=>save(raw.value.trim());
  head.append(label,count);
  if(showRaw)head.append(toggle);
  if(!locked)head.append(add);
  root.append(head,raw,rows);
  function render() {
    toggle.textContent=raw.hidden?"Raw":"List";
    toggle.ariaLabel=toggle.title=(raw.hidden?"Edit raw INI":"Show conditions")+" · "+title;
    add.hidden=!raw.hidden;
    count.textContent=raw.hidden&&items.length?String(items.length):"";
    rows.replaceChildren();rows.hidden=!raw.hidden||!items.length;
    if(rows.hidden)return;
    items.forEach((item,i)=>{
      const row=element("div","","condition-row");
      conditionRow(row,item,i,locked,next=>{items[i]=next;sync();});
      if(!locked)row.append(button("Remove condition "+(i+1),()=>{
        items.splice(i,1);sync();render();
        const next=rows.children[Math.min(i,items.length-1)]?.querySelector<HTMLElement>("select,input");
        (next??add).focus({preventScroll:true});
      },"trash"));
      rows.append(row);
    });
  }
  render();
  return {root,label,raw,identify};
}

// Scenario checks use the presence of AND, even when empty. The campaign
// rearm reader instead skips blank lists. Never discard a shadowed group.
export function actionConditions(action:string,base:string,all:string|undefined,any:string|undefined,
    locked:boolean,record:(key:string,value:string)=>void) {
  const root=element("div","","action-conditions wide"),hint=element("small","","check-warning");
  const and=base+"AND",or=base+"OR";
  root.dataset.key=and+" "+or;
  const scenario=!base.startsWith("TaskForceMode");
  const present=(v:string)=>scenario?v!==undefined:!!v;
  const both=present(all)&&present(any);
  function reflect() {
    hint.textContent=present(all)&&present(any)?"All takes priority. Clear the AND rule to use Any.":"";
  }
  for(const key of both?[and,or]:[present(any)?or:and]) {
    const match=select(action+" condition matching");
    match.add(new Option("All (AND)",and));
    match.add(new Option("Any (OR)",or));
    match.value=key;match.disabled=locked;
    const value=key===and?all:any;
    const label=action+" when"+(both?(key===and?" all match":" any match"):"");
    const empty=element("div","","check-warning");
    function save(next:string) {
      empty.hidden=true;
      if(!both) {
        record(match.value===and?or:and,"");
        all=any=undefined;
      }
      record(match.value,next);
      if(match.value===and)all=next||undefined;else any=next||undefined;
      reflect();
    }
    const list=conditionList(key,label,value,locked,save,!scenario);
    if(!both) {
      list.label.after(match);
      match.onchange=()=>{
        list.identify(match.value);
        save(list.raw.value.trim());
      };
    }
    if(scenario&&value==="") {
      empty.textContent="An empty rule fails the check. ";
      if(!locked)empty.append(button("Remove rule",()=>save("")));
      list.root.append(empty);
    }
    root.append(list.root);
  }
  reflect();root.append(hint);
  return root;
}
