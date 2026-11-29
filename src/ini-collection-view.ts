import type {Collection} from "./ini-collection";
import type {FormProperty} from "./ini-form";

export function collectionEditor(field:HTMLInputElement,property:FormProperty,shape:Collection,startOpen:boolean,complete:(input:HTMLInputElement,column:number,choices?:string[])=>void) {
  const wrap=field.parentElement,editor=document.createElement("div"),rows=document.createElement("div");
  const units=property.unit?.split(",").map(u=>u.trim()) ?? [];
  let current:string,values:string[][]=[],open=startOpen;
  const action=(label:string,run:()=>void,title=label)=>{
    const b=document.createElement("button");b.type="button";b.textContent=label;b.title=title;b.setAttribute("aria-label",title);b.onclick=run;return b;
  };
  function save() {
    const required=shape.airGroup ? 2 : shape.columns;
    if (values.some(row=>row.length<required || row.slice(0,required).some(cell=>!cell.trim()))) return;
    const next=values.map(parts=>(shape.airGroup && !parts[2]?.trim() ? parts.slice(0,2) : parts).join(",")).join(shape.separator);
    if (next===field.value) return;
    current=field.value=next;
    field.dispatchEvent(new Event("change"));
  }
  function draw() {
    rows.replaceChildren();
    for (const [index,parts] of values.entries()) {
      const row=document.createElement("div");row.className="collection-row";rows.append(row);
      for (let col=0;col<shape.columns;col++) {
        const input=document.createElement("input");
        input.value=(parts[col] ?? "").trim();input.disabled=field.disabled;
        input.setAttribute("aria-label",property.name+" item "+(index+1)+(shape.columns>1 ? " component "+(col+1) : ""));
        if (shape.airGroup) {
          const label=["Squadron","Count","Crew skill (optional)"][col];
          input.setAttribute("aria-label",property.name+" "+label+" "+(index+1));
          const cell=document.createElement("label"),caption=document.createElement("span");cell.className="tuple-cell";caption.textContent=label;cell.append(caption,input);row.append(cell);
          if (col===1) {input.type="number";input.min="1";input.step="1";}
          else complete(input,col,col===2 ? ["Green","Trained","Seasoned","Veterans","Ultra"] : undefined);
        } else {
          row.append(input);
          if (shape.columns>1) input.inputMode="decimal";
          else complete(input,col,shape.choices);
        }
        const submit=()=>{
          if (input.value.trim()===(parts[col] ?? "").trim()) return;
          if (input.value.includes(shape.separator) || shape.columns>1 && input.value.includes(",")) {input.setCustomValidity("Enter one value per field.");input.reportValidity();return;}
          if (!input.checkValidity()) {input.reportValidity();return;}
          parts[col]=input.value.trim();save();
        };
        input.oninput=()=>input.setCustomValidity("");
        input.onchange=submit;
        input.onkeydown=e=>{
          if (e.key==="Escape") input.value=(parts[col] ?? "").trim();
          if (e.key==="Enter") {e.preventDefault();submit();}
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==="s") {
            submit();field.dispatchEvent(new KeyboardEvent("keydown",{key:"s",ctrlKey:true}));e.preventDefault();
          }
        };
        const label=units.length===1 ? units[0] : units[col];
        if (label) {const small=document.createElement("small");small.className="unit";small.textContent=label;row.append(small);}
      }
      if (shape.variable && !field.disabled) {
        const move=(delta:number)=>{[values[index],values[index+delta]]=[values[index+delta],values[index]];save();draw();};
        const up=action("↑",()=>move(-1),"Move item up"),down=action("↓",()=>move(1),"Move item down");
        up.disabled=index===0;down.disabled=index===values.length-1;
        row.append(up,down,action("×",()=>{values.splice(index,1);save();draw();},"Remove item"));
      }
    }
  }
  const sync=()=>{
    if (current===field.value) return;
    current=field.value;
    const items=shape.variable ? (current==="" ? [] : current.split(shape.separator)) : [current];
    values=items.map(v=>shape.columns>1 ? v.split(",") : [v]);draw();
  };
  editor.className="collection";editor.append(rows);
  if (shape.variable && !field.disabled) editor.append(action(shape.airGroup ? "+ Squadron" : "+ Item",()=>{
    values.push(shape.airGroup ? ["","1"] : Array(shape.columns).fill(""));draw();rows.lastElementChild?.querySelector("input")?.focus();
  },"Add item to "+property.name));
  const toggle=action("",()=>{open=!open;display();if (!open) field.focus();});
  function display() {
    editor.hidden=!open;field.hidden=open;toggle.textContent=open ? "Text" : shape.variable ? "List" : "Array";
    toggle.title=open ? "Edit the full INI value" : "Open "+(shape.variable ? "list" : "array")+" editor";toggle.setAttribute("aria-label",toggle.title+" for "+property.name);
    if (open) sync();
  }
  wrap.append(editor,toggle);display();return sync;
}
