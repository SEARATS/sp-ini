import {el,action} from "./scenario-toolkit";
import type {contextMenu} from "./scenario-menu";
import type {TriggerGroup,TriggerTree} from "./scenario-triggers";

type Item=TriggerTree[number];
type Row={item:Item;parent?:TriggerGroup};

export function triggerOutline(folder:HTMLDetailsElement,tree:TriggerTree,visible:Set<string>,opts:{
  locked:boolean;search:boolean;collapsed:Set<string>;remember:()=>void;menu:ReturnType<typeof contextMenu>;
  render:(parent:HTMLElement,id:string)=>HTMLButtonElement;edit:(group:TriggerGroup)=>void;
  save:(tree:TriggerTree)=>void;label:(id:string)=>string;
}){
  const groups=tree.filter((item):item is TriggerGroup=>typeof item!=="string"&&item.arrival===undefined);
  const save=()=>opts.save(tree.filter(item=>typeof item==="string"||item.ids.length));
  const header=folder.querySelector("summary");
  const manual=tree.filter((item):item is string=>typeof item==="string"&&visible.has(item));
  function nameForm(id?:string,group?:TriggerGroup){
    folder.querySelector("form")?.remove();
    folder.open=true;
    const form=el("form",folder,"","trigger-name");
    header.after(form);
    const input=el("input",form);input.placeholder=input.ariaLabel="Group name";input.required=true;
    input.value=group?.name??"";
    const choose=!id&&!group?el("select",form):undefined;
    if(choose){
      choose.ariaLabel="First trigger";
      for(const key of manual)choose.add(new Option(opts.label(key),key));
    }
    const submit=el("button",form,group?"Rename":"Create group","primary");
    submit.type="submit";
    action(form,"Cancel",()=>form.remove());
    form.onkeydown=e=>{if(e.key==="Escape"){e.stopPropagation();form.remove();}};
    form.onsubmit=e=>{
      e.preventDefault();
      const name=input.value.trim();
      if(!name)return input.focus();
      if(group)group.name=name;
      else{
        const first=id??choose.value;
        tree[tree.indexOf(first)]={name,ids:[first]};
      }
      save();
    };
    input.focus();input.select();
  }
  if(!opts.locked&&manual.length){
    const add=action(header,"",()=>nameForm(),"","new-folder");
    add.title=add.ariaLabel="New trigger group";
    add.addEventListener("click",e=>e.preventDefault());
    header.prepend(add);
  }
  let drag:Row;
  const list=(row:Row):TriggerTree=>row.parent?.ids??tree;
  function move(row:Row,to:TriggerTree,index:number){
    const from=list(row),old=from.indexOf(row.item);
    from.splice(old,1);
    to.splice(index-Number(from===to&&old<index),0,row.item);
    save();
  }
  function wire(node:HTMLElement,row:Row){
    const {item,parent}=row;
    const group=typeof item==="string"?undefined:item;
    const timed=group?.arrival!==undefined;
    if(opts.locked)return;
    node.oncontextmenu=e=>{
      const siblings=list(row),i=siblings.indexOf(item);
      const actions=[
        {title:"Move up",disabled:i===0,run:()=>move(row,siblings,i-1)},
        {title:"Move down",disabled:i===siblings.length-1,run:()=>move(row,siblings,i+2)}
      ];
      if(group){
        if(timed)actions.unshift({title:"Edit attack…",disabled:false,run:()=>opts.edit(group)});
        else actions.push({title:"Rename group…",disabled:false,run:()=>nameForm(undefined,group)});
        actions.push({title:timed?"Unlink plan and keep triggers":"Ungroup triggers",disabled:false,
          run:()=>{tree.splice(i,1,...group.ids);save();}});
      }else if(!parent)actions.push({title:"New group…",disabled:false,run:()=>nameForm(item as string)});
      if(parent&&parent.arrival===undefined)actions.push({title:"Remove from group",disabled:false,run:()=>move(row,tree,tree.indexOf(parent)+1)});
      if(!group&&parent?.arrival===undefined)for(const target of groups)if(target!==parent)
        actions.push({title:"Move to "+target.name,disabled:false,run:()=>move(row,target.ids,target.ids.length)});
      opts.menu.show(e,group?.name??opts.label(item as string),actions);
    };
    node.draggable=true;
    node.ondragstart=e=>{
      drag=row;e.dataTransfer.effectAllowed="move";
      e.dataTransfer.setData("text/plain",group?.name??String(item));
    };
    node.ondragend=()=>{drag=undefined;};
    function destination(e:DragEvent){
      if(!drag||drag.item===item)return;
      if(group&&!timed&&typeof drag.item==="string"&&drag.parent?.arrival===undefined)
        return {to:group.ids,index:group.ids.length,style:"inside"};
      if(parent&&typeof drag.item!=="string"||parent!==drag.parent&&(parent?.arrival!==undefined||drag.parent?.arrival!==undefined))return;
      const bounds=node.getBoundingClientRect(),after=e.clientY>bounds.top+bounds.height/2;
      return {to:list(row),index:list(row).indexOf(item)+Number(after),style:after?"after":"before"};
    }
    node.ondragover=e=>{
      const next=destination(e);
      if(next){e.preventDefault();node.dataset.drop=next.style;}
    };
    node.ondragleave=()=>delete node.dataset.drop;
    node.ondrop=e=>{
      e.preventDefault();delete node.dataset.drop;
      const next=destination(e);
      if(next)move(drag,next.to,next.index);
    };
  }
  for(const item of tree){
    if(typeof item==="string"){
      if(visible.has(item))wire(opts.render(folder,item),{item});
      continue;
    }
    const ids=item.ids.filter(id=>visible.has(id));
    if(!ids.length)continue;
    const box=el("details",folder,"","unit-group trigger-group"),key="triggers:"+item.ids[0];
    box.open=opts.search||!opts.collapsed.has(key);
    box.ontoggle=()=>{
      if(!box.isConnected||opts.search)return;
      box.open?opts.collapsed.delete(key):opts.collapsed.add(key);
      opts.remember();
    };
    const head=el("summary",box);
    const timed=item.arrival!==undefined;
    if(!opts.locked){
      const edit=action(head,"",()=>timed?opts.edit(item):nameForm(undefined,item),"","edit");
      edit.title=edit.ariaLabel=(timed?"Edit attack ":"Rename group ")+item.name;
      edit.addEventListener("click",e=>e.preventDefault());
    }
    el("small",head,String(ids.length));
    if(timed)el("span",head,"","codicon codicon-target").title="Time on target · "+item.arrival+" s";
    el("span",head,item.name).title=item.name;
    wire(head,{item});
    for(const id of ids)wire(opts.render(box,id),{item:id,parent:item});
  }
}
