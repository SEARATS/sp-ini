import type {MissionNode} from "./campaign-graph";
import {element,button,select} from "./list-controls";
import {conditionRow} from "./variable-condition-view";
import {variableTerm,comparisonValue} from "./variable-checks";

// Each group edits one pipe-delimited list. Keep each original term until its
// own controls change, including shorthand, custom checks and mixed casing.
export function unlockEditor(root:HTMLDetailsElement,entry:MissionNode,entries:MissionNode[],locked:boolean,changed:()=>void) {
  const heading=element("summary","Unlock conditions"),count=element("span","","check-count");
  const hint=element("small"),label=element("label","Read variables from"),source=select("Read variables from");
  heading.append(count);
  root.replaceChildren(heading,hint,label);
  label.append(source);
  source.add(new Option("Current campaign state",""));
  for(const n of entries)if(n.type==="Mission"&&n.id!==entry?.id)
    source.add(new Option("#"+n.id+"  "+n.name,String(n.id)));
  source.value=entry?.unlockSource||"";
  if(source.selectedIndex<0)source.add(new Option("Entry #"+entry.unlockSource,entry.unlockSource,true,true));
  source.disabled=locked||!!entry?.jsonSource;
  if(entry?.jsonSource)label.append(element("small","Source set by UnlockConditionsJSON. Edit in Text mode."));

  function group(title:string,key:string,raw:string,json:string) {
    const section=element("div","","unlock-group"),head=element("div","","unlock-heading");
    const rows=element("div"),badge=element("span","","check-count");
    const add=button("Add condition",()=>appendRule(result,"",true));
    add.prepend(element("span","","codicon codicon-add"));
    add.ariaLabel=add.title="Add condition to "+title;
    const readOnly=locked||!!json;
    head.append(element("strong",title),badge);
    section.setAttribute("role","group");section.ariaLabel=title;section.dataset.key=key;
    section.append(head,rows);
    if(json)section.append(element("small","Set by UnlockConditionsJSON. Edit in Text mode."));
    if(!readOnly)section.append(add);
    root.append(section);
    const result={title,rows,badge,add,readOnly,raw,json};
    return result;
  }
  const all=group("Match all","UnlockByVariableAND",entry?.unlockAll,entry?.jsonAll);
  const any=group("Match any","UnlockByVariableOR",entry?.unlockAny,entry?.jsonAny);
  type Group=typeof all;
  function update() {
    const a=all.rows.childElementCount,b=any.rows.childElementCount;
    count.textContent=a+b?String(a+b):"";
    all.badge.textContent=a?String(a):"";
    any.badge.textContent=b?String(b):"";
    hint.textContent=a&&b?"Pass every Match all check and at least one Match any check.":
      a?"Every condition must pass.":b?"At least one condition must pass.":"Add a variable check to control when this entry unlocks.";
    label.hidden=!a&&!b&&!source.value;
  }
  function appendRule(group:Group,raw:string,open=false) {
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
    conditionRow(fields,raw,group.rows.childElementCount,group.readOnly,value=>{
      describe(value);changed();
    });
    const labels=fields.children.length===1?["Custom rule"]:["Variable","Comparison","Value"];
    Array.from(fields.children).forEach((control,i)=>{
      const label=element("label",labels[i]);
      control.replaceWith(label);label.append(control);
    });
    if(!group.readOnly) {
      const actions=element("div","","unlock-actions");
      const other=group===all?any:all;
      if(!other.readOnly)actions.append(button("Move to "+other.title,()=>{
        const bad=item.querySelector<HTMLInputElement>(":invalid");
        if(bad){bad.reportValidity();return;}
        item.remove();appendRule(other,item.dataset.term,true);changed();
      }));
      actions.append(button("Remove condition",()=>{
        item.remove();update();changed();group.add.focus({preventScroll:true});
      },"trash"));
      fields.append(actions);
    }
    group.rows.append(item);
    item.open=open;
    if(open) {
      update();
      item.querySelector<HTMLElement>("select,input").focus();
    }
  }
  for(const group of [all,any]){
    const value=group.json||group.raw;
    if(value)for(const term of value.split("|"))appendRule(group,term);
  }
  update();
  root.open=!!(count.textContent||source.value);
  const read=(group:Group)=>group.json?group.raw:Array.from(group.rows.children,
    row=>(row as HTMLElement).dataset.term).join("|");
  return {
    gated:()=>!!(all.rows.childElementCount||any.rows.childElementCount||entry?.jsonPrerequisites),
    values:()=>({unlockAll:read(all),unlockAny:read(any),unlockSource:entry?.jsonSource?undefined:source.value})
  };
}
