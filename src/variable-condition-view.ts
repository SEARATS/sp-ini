import {element,button,select} from "./list-controls";
import {comparisons,comparisonValue,variableTerm,rewardTerm} from "./variable-checks";

let names:HTMLDataListElement;
export function setVariableNames(values:Iterable<string>) {
  if(!names) {
    names=element("datalist");
    names.id="campaign-variable-names";
    document.body.append(names);
  }
  names.replaceChildren(...[...new Set(values)].sort().map(name=>new Option(name,name)));
}

export function conditionRow(row:HTMLElement,item:string,i:number,locked:boolean,update:(value:string)=>void) {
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

// Shared by scenario actions, campaign settings and campaign unlock groups.
export function variableRule(raw:string,index:number,locked:boolean,changed:(value:string)=>void) {
  const item=element("details","","unlock-rule"),summary=element("summary");
  const name=element("span"),result=element("span"),fields=element("div","","unlock-fields");
  summary.append(name,result);item.append(summary,fields);
  function describe(value:string) {
    item.dataset.term=value;
    const term=variableTerm(value);
    name.textContent=term?.name||value||"New condition";
    result.textContent=term?comparisonValue(term.check,term.value):"";
    summary.title=(name.textContent+" "+result.textContent).trim();
  }
  describe(raw);
  conditionRow(fields,raw,index,locked,value=>{
    describe(value);changed(value);
  });
  const labels=fields.children.length===1?["Custom rule"]:["Variable","Comparison","Value"];
  Array.from(fields.children).forEach((control,i)=>{
    const label=element("label",labels[i]);
    control.replaceWith(label);label.append(control);
  });
  const actions=element("div","","unlock-actions");
  if(!locked)fields.append(actions);
  return {item,actions};
}

export function conditionList(key:string,title:string,value:string,locked:boolean,save:(value:string)=>void) {
  const root=element("div","","variable-checks wide"),head=element("div","","check-tools");
  const label=element("span",title),count=element("span","","check-count");
  const rows=element("div","","check-rows");
  root.setAttribute("role","group");root.ariaLabel=title;
  function identify(id:string) { root.dataset.key=label.title=id; }
  identify(key);
  const current=()=>Array.from(rows.children,row=>(row as HTMLElement).dataset.term).join("|");
  function sync(){save(current());}
  function update(){count.textContent=rows.childElementCount?String(rows.childElementCount):"";}
  function append(raw:string,open=false){
    const reward=/^Reward(Points|Cap)ByVariable$/.exec(key)?.[1];
    const parsed=reward&&rewardTerm(raw);
    let rule=parsed?parsed.condition:raw;
    const {item}=variableRule(rule,rows.childElementCount,locked,value=>{rule=value;commit();});
    function commit(){item.dataset.term=reward?rule+","+amount.value:rule;sync();}
    const amount=element("input");
    if(reward) {
      const label=element("label","Reward "+reward.toLowerCase());
      amount.type="number";amount.min="1";amount.max="2147483647";amount.required=true;amount.disabled=locked;
      amount.value=raw?parsed.amount:"1";
      label.append(amount);item.querySelector(".unlock-fields").append(label);
      const total=element("span");
      item.querySelector("summary").append(total);
      const reflect=()=>total.textContent="+"+amount.value;
      amount.oninput=()=>{reflect();commit();};
      reflect();item.dataset.term=raw;
    }
    if(!locked){
      const remove=button("Remove condition",()=>{
        const next=item.nextElementSibling??item.previousElementSibling;
        item.remove();update();sync();
        (next?.querySelector("summary")??add).focus({preventScroll:true});
      },"trash");
      remove.addEventListener("click",e=>e.preventDefault());
      item.querySelector("summary").append(remove);
    }
    rows.append(item);
    item.open=open;
    if(open)item.querySelector<HTMLElement>("select,input").focus();
    update();
  }
  const add=button("Add condition",()=>append("",true));
  add.replaceChildren(element("span","","codicon codicon-add"),element("span","Add condition"));
  add.ariaLabel=add.title="Add condition to "+title;
  add.className="check-add";
  head.append(label,count);
  root.append(head,rows);
  if(!locked)head.append(add);
  if(value)for(const raw of value.split("|"))append(raw);
  return {root,label,current,identify};
}

// Scenario checks use the presence of AND, even when empty. The campaign
// rearm reader instead skips blank lists. Never discard a shadowed group.
export function actionConditions(action:string,base:string,all:string|undefined,any:string|undefined,
    locked:boolean,record:(key:string,value:string)=>void) {
  const root=element("div","","action-conditions wide"),hint=element("small","","check-warning");
  const and=base+"AND",or=base+"OR";
  root.dataset.key=and+" "+or;
  const scenario=/^(Spawn|Rearm|Repair)ByVariable$/i.test(base);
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
    const list=conditionList(key,label,value,locked,save);
    if(!both) {
      list.label.after(match);
      match.onchange=()=>{
        list.identify(match.value);
        save(list.current().trim());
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
