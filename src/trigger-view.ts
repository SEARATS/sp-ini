import type {IniSection} from "./ini";
import {button,element,select} from "./list-controls";
import {expressionDrag} from "./trigger-drag";
import {canNest,groupWithNext,leastUsedConditions,maxGroupDepth,triggerClauses,triggerExpression,ungroup,type Clause,type ClauseSlot} from "./trigger-logic";
import {variablePicker} from "./variable-condition-view";

export function conditionNames(s:IniSection){
  return s.keys.filter(k=>/^Condition_.+_Type$/i.test(k.name)).map(k=>k.name.slice(10,-5));
}

type Update=(value:string)=>void;
export const joins=["AND","OR","AND NOT","OR NOT"];

function choice(label:string,values:string[],value:string,locked:boolean,update:Update) {
  const input=select(label);
  for(const id of values)input.add(new Option(id,id));
  input.value=value;input.disabled=locked;
  input.onchange=()=>update(input.value);
  return input;
}

export function expressionRows(body:HTMLElement,value:string,names:string[],locked:boolean,update:Update) {
  const terms=value?triggerClauses(value):[];
  if(!terms)return false;
  const sync=()=>update(triggerExpression(terms));
  body.classList.add("trigger-expression");
  const bindDrag=expressionDrag(terms,term=>{sync();refresh(term,true);});
  function rankAdditions() {
    const sorted=leastUsedConditions(names,terms);
    function fill(picker:HTMLSelectElement,order:string[]) {
      const value=picker.value;
      picker.options.length=1; // Keep the prompt.
      for(const name of order)picker.add(new Option(name,name));
      picker.value=value;
    }
    for(const add of body.querySelectorAll<HTMLSelectElement>(".use-condition"))fill(add,sorted);
    for(const form of body.querySelectorAll(".new-group")) {
      const pair=form.querySelectorAll<HTMLSelectElement>(".group-condition");
      for(const i of [0,1]) {
        const other=pair[1-i].value;
        fill(pair[i],other?leastUsedConditions(names,terms,[other]):sorted);
      }
    }
  }
  function refresh(term?:Clause,grip=false) {
    body.replaceChildren();
    render(body,terms,{term,grip});
    if(!locked)rankAdditions();
  }
  function render(parent:HTMLElement,group:Clause[],focus:{term?:Clause;grip:boolean},outer?:ClauseSlot) {
    const depth=outer?outer.depth+1:0;
    group.forEach((term,i)=>{
      const row=element("div","","logic-row");
      const slot={group,index:i,depth};
      const operator=i?term.operator:term.operator.endsWith(" NOT")?"IF NOT":"IF";
      let flatten:HTMLButtonElement|undefined;
      row.append(choice("Operator "+(i+1),i?joins:["IF","IF NOT"],operator,locked,next=>{
        term.operator=next;
        updateUngroup();
        sync();
      }));
      function updateUngroup() {
        if(!flatten)return;
        flatten.disabled=term.operator.endsWith(" NOT");
        flatten.title=flatten.disabled?"Remove NOT before ungrouping":"Ungroup";
      }
      parent.append(row);
      const target=term.target;
      if(typeof target==="string") {
        const known=names.includes(target);
        const name=choice("Condition "+(i+1),known?names:[target,...names],target,locked,next=>{
          term.target=next;name.title=next;sync();rankAdditions();
        });
        name.title=target;
        row.append(name);
      } else {
        const label=element("div","Group","logic-label");
        row.append(label);
        if(!locked) {
          flatten=button("Ungroup",()=>{
            ungroup(group,i);sync();refresh(group[i]);
          });
          flatten.className="trigger-link";
          label.append(flatten);
          updateUngroup();
        }
        const sub=element("div","","logic-group");
        parent.append(sub);
        render(sub,target,focus,slot);
      }
      if(!locked&&group.length>1) {
        const tools=element("div","","logic-tools");
        if(i+1<group.length&&canNest([term,group[i+1]],depth))tools.append(button("Group with next",()=>{
          groupWithNext(group,i);sync();refresh(group[i]);
        },"bracket"));
        tools.append(button(typeof target==="string"?"Remove from expression":"Remove group",()=>{
          group.splice(i,1);sync();refresh(group[Math.min(i,group.length-1)]);
        },"close"));
        row.append(tools);
      }
      if(!locked)bindDrag(row,slot,outer);
      if(term===focus.term)row.querySelector<HTMLElement>(focus.grip?".logic-grip":"select").focus();
    });
    if(locked||!names.length)return;
    const footer=element("div","","logic-add");
    parent.append(footer);
    bindDrag(footer,{group,index:group.length,depth});
    function append(target:Clause["target"]) {
      const term={operator:group.length?"AND":"IF",target};
      group.push(term);sync();refresh(term);
    }
    const add=choice("Use existing condition",[],"",false,append);
    add.prepend(new Option("+ Condition…","",true,true));
    add.options[0].disabled=true;
    add.className="use-condition";
    add.title="Use an existing condition";
    footer.append(add);
    if(depth>=maxGroupDepth)return;
    footer.append(newGroupButton(footer,rankAdditions,append));
  }
  refresh();
}

function newGroupButton(footer:HTMLElement,rank:()=>void,append:(pair:Clause[])=>void) {
  const create=button("New group",()=>{
    const form=element("div","","logic-group new-group");
    footer.replaceWith(form);
    const controls=element("div","","logic-add");
    const cancel=button("Cancel",()=>{form.replaceWith(footer);rank();create.focus();});
    const confirm=button("Add group",()=>append(pair));
    confirm.className="primary";confirm.disabled=true;
    const pair=[{operator:"IF",target:""},{operator:"OR",target:""}];
    pair.forEach((term,i)=>{
      const row=element("div","","logic-row");
      const join=choice("Group operator "+(i+1),i?joins:["IF","IF NOT"],term.operator,false,next=>{term.operator=next;});
      const condition=choice("Group condition "+(i+1),[],"",false,next=>{
        term.target=next;confirm.disabled=pair.some(c=>!c.target);rank();
      });
      condition.className="group-condition";
      condition.prepend(new Option("Select condition…","",true,true));
      condition.options[0].disabled=true;
      row.append(join,condition);
      form.append(row);
    });
    rank();
    controls.append(cancel,confirm);
    form.append(controls);
    form.scrollIntoView({block:"nearest"});
    form.querySelector<HTMLSelectElement>("select:nth-child(2)").focus();
  });
  create.prepend(element("span","","codicon codicon-add"));
  create.className="trigger-link";
  return create;
}

export const actionLabels:Record<string,string>={
  set:"Set variable",add:"Add to variable",multiply:"Multiply variable",divide:"Divide variable",invertbool:"Invert boolean"
};

export function assignmentRows(body:HTMLElement,value:string,op:string,locked:boolean,update:Update) {
  const items=value.split("|"),invert=op==="invertbool";
  const pattern=invert?/^([^,]+)$/:/^([^,]+),(.*)$/;
  if(value&&items.some(item=>!pattern.test(item)))return false;
  body.classList.add("trigger-assignments");
  function render() {
    body.replaceChildren();
    items.forEach((item,i)=>{
      const [,original="",initial=""]=pattern.exec(item)??[];
      let name=original,arg=initial;
      function sync() {
        items[i]=invert?name:name+","+arg;
        update(items.join("|"));
      }
      const row=element("div","","assignment");
      row.append(variablePicker(name,locked,next=>{name=next;sync();}," "+(i+1)));
      if(!invert) {
        const label=op==="set"?"Value":op==="add"?"Amount":"By";
        const field=element("label",label);
        const edit=()=>{
          const text=element("input");
          text.value=arg;text.readOnly=locked;text.ariaLabel=label+" "+(i+1);
          text.pattern="[^\\|]*";text.spellcheck=false;
          text.required=op!=="set";
          text.oninput=()=>{arg=text.value;sync();};
          return text;
        };
        if(op==="set"&&(!item||/^(true|false)$/i.test(arg))) {
          const bool=choice(label+" "+(i+1),["True","False"],arg.toLowerCase()==="false"?"False":"True",locked,next=>{
            if(next){arg=next;sync();return;}
            const text=edit();bool.replaceWith(text);text.focus();text.select();
          });
          bool.add(new Option("Enter value…",""));
          if(!item)arg=bool.value;
          field.append(bool);
        } else field.append(edit());
        row.append(field);
      }
      if(!locked&&items.length>1)row.append(button("Remove assignment "+(i+1),()=>{
        items.splice(i,1);update(items.join("|"));render();
      },"close"));
      body.append(row);
    });
    if(!locked) {
      const add=button("Add another variable",()=>{
        const invalid=body.querySelector<HTMLInputElement>(":invalid");
        if(invalid){invalid.reportValidity();return;}
        items.push("");render();
        body.querySelector<HTMLElement>(".assignment:last-of-type select").focus();
      },"add");
      add.classList.add("trigger-link");
      body.lastElementChild.append(add);
    }
  }
  render();
}
