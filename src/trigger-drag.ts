import {element} from "./list-controls";
import {canMoveClause,moveClause,type Clause,type ClauseSlot} from "./trigger-logic";

export function expressionDrag(terms:Clause[],changed:(term:Clause)=>void) {
  let source:ClauseSlot,marker:HTMLElement,dragged:HTMLElement;
  function clear() {
    if(marker)delete marker.dataset.drop;
    marker=undefined;
  }
  function end() {
    clear();
    dragged?.classList.remove("dragging");
    dragged=undefined;source=undefined;
  }
  function move(from:ClauseSlot,to:ClauseSlot) {
    const term=moveClause(terms,from,to);
    if(term)changed(term);
  }
  return function bind(row:HTMLElement,slot:ClauseSlot,parent?:ClauseSlot) {
    const {group,index,depth}=slot;
    const term=group[index];
    const after={...slot,index:index+1};
    const inside=(child:Clause[]):ClauseSlot=>({group:child,index:child.length,depth:depth+1});
    if(term) {
      const grip=element("span","","logic-grip codicon codicon-gripper");
      grip.draggable=true;
      grip.tabIndex=0;
      grip.role="button";
      grip.ariaLabel="Move "+(typeof term.target==="string"?term.target:"group");
      grip.title="Drag to move · ↑ ↓ reorder · ← move out · → move into previous group";
      row.prepend(grip);
      grip.ondragstart=e=>{
        source=slot;dragged=row;
        e.dataTransfer.effectAllowed="move";
        e.dataTransfer.setData("application/x-seapower-clause","move");
        e.dataTransfer.setDragImage(row,8,row.offsetHeight/2);
        row.classList.add("dragging");
      };
      grip.ondragend=end;
      grip.onkeydown=e=>{
        const previous=group[index-1]?.target;
        let dest:ClauseSlot;
        if(e.key==="ArrowUp")dest={...slot,index:index-1};
        else if(e.key==="ArrowDown")dest={...slot,index:index+2};
        else if(e.key==="ArrowLeft"&&parent)dest={...parent,index:parent.index+1};
        else if(e.key==="ArrowRight"&&Array.isArray(previous))dest=inside(previous);
        else return;
        e.preventDefault();move(slot,dest);
      };
    }
    // The top edge inserts before a group. Dropping on its label adds a child.
    // The add controls also act as an end-of-list target at each nesting level.
    function destination(e:DragEvent) {
      if(!term)return slot;
      const rect=row.getBoundingClientRect();
      if(e.clientY<rect.top+rect.height*(Array.isArray(term.target)?0.3:0.5))return slot;
      return typeof term.target==="string"?after:inside(term.target);
    }
    row.ondragover=e=>{
      if(!source)return;
      const to=destination(e);
      clear();
      if(!canMoveClause(source,to))return;
      e.preventDefault();
      e.dataTransfer.dropEffect="move";
      marker=row;
      row.dataset.drop=to===slot?"before":to===after?"after":"inside";
    };
    row.ondragleave=e=>{if(row===marker&&!row.contains(e.relatedTarget as Node))clear();};
    row.ondrop=e=>{
      if(!source)return;
      e.preventDefault();
      const from=source;
      end();
      move(from,destination(e));
    };
  };
}
