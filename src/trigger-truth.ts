import {element,button,select} from "./list-controls";
import {triggerClauses,truthTable} from "./trigger-logic";

function column(i:number):string {
  return (i>=26?column(Math.floor(i/26)-1):"")+String.fromCharCode(65+i%26);
}

// A split editor can change width without recreating the inspector. Measure
// the actual rendered names and release the observer with the panel.
class TruthPanel extends HTMLElement {
  private width=-1;
  private resize=new ResizeObserver(()=>{
    if(this.clientWidth!==this.width)this.fit();
  });
  connectedCallback(){this.resize.observe(this);}
  disconnectedCallback(){this.resize.disconnect();}
  fit(){
    this.width=this.clientWidth;
    const table=this.querySelector("table");
    if(!table||!this.width)return;
    const head=table.tHead.rows[0],cells=Array.from(head.cells);
    const result=cells.pop(),width=table.getBoundingClientRect().width/head.cells.length;
    const labels=cells.map(c=>c.firstElementChild as HTMLElement);
    table.classList.remove("angled");
    for(const label of labels)label.style.maxWidth="none";
    const length=Math.max(...labels.map(b=>b.scrollWidth));
    const height=labels[0].offsetHeight;
    // Parallel labels can use the empty space above the next heading. Keep
    // their baselines apart, including the horizontal Result at the far end.
    let degrees=0,space=width-8,offset=0;
    if(length>space){
      const resultWidth=(result.firstElementChild as HTMLElement).offsetWidth;
      for(degrees=1;degrees<=45;degrees++){
        const angle=degrees*Math.PI/180,sin=Math.sin(angle);
        offset=4+height*sin;
        space=(2*width-offset-6)/Math.cos(angle);
        const gap=Math.min(width,1.5*width-resultWidth/2-offset);
        if(degrees===45||length<=space&&gap*sin>=height+5)break;
      }
    }
    const rise=Math.min(space,length)*Math.sin(degrees*Math.PI/180);
    table.classList.toggle("angled",degrees>0);
    head.style.height=Math.ceil(rise+height+10)+"px";
    for(const label of labels){
      label.style.maxWidth=Math.floor(space)+"px";
      label.style.left=offset+"px";
      label.style.transform="rotate(-"+degrees+"deg)";
    }
  }
}
customElements.define("sp-truth-table",TruthPanel);

export function truthPanel(parent:HTMLElement,jump:(condition?:string)=>void){
  const panel=document.createElement("sp-truth-table") as TruthPanel;
  panel.className="truth-panel";
  parent.append(panel);
  const fixed=new Map<string,boolean>();
  return (source:string,legacy?:string)=>{
    panel.replaceChildren();
    const terms=source?triggerClauses(source):undefined;
    const model=terms?truthTable(terms):!source&&legacy?truthTable([{operator:"IF",target:legacy}]):undefined;
    panel.hidden=!model;
    if(!model)return [];
    const {names}=model;
    for(const name of fixed.keys())if(!names.includes(name))fixed.delete(name);
    const title=element("div","","truth-heading"),count=element("small");
    title.append(element("h3","Truth table"),count);
    const scroll=element("div","","truth-scroll"),table=element("table");
    table.style.minWidth=54*(names.length+1)+"px";
    table.ariaLabel="When expression truth table";
    const header=table.createTHead().insertRow();
    names.forEach((name,i)=>{
      const th=element("th");
      const text=column(i)+" ("+name+")";
      const label=terms?button(text,()=>jump(name)):element("span",text);
      label.title=text;th.append(label);
      header.append(th);
    });
    const result=element("th");
    result.append(terms?button("Result",()=>jump()):element("span","Result"));
    header.append(result);
    const filters=table.tHead.insertRow(),body=table.createTBody();
    function choice(label:string){
      const s=select("Filter "+label);
      s.add(new Option("Any",""));s.add(new Option("True","true"));s.add(new Option("False","false"));
      filters.insertCell().append(s);
      return s;
    }
    const inputs=names.map(name=>{
      const control=choice(name);
      control.value=String(fixed.get(name)??"");
      control.onchange=()=>{
        if(control.value)fixed.set(name,control.value==="true");else fixed.delete(name);
        refresh();
      };
      return control;
    });
    const outcome=choice("result");
    outcome.onchange=()=>refresh();
    const reset=button("Clear truth table filters",()=>{
      fixed.clear();
      for(const s of [...inputs,outcome])s.value="";
      refresh();
    },"clear-all");
    title.append(reset);
    scroll.append(table);
    panel.append(title,scroll);
    const size=16n;
    let start=0n;
    const prev=button("Previous rows",()=>{start-=size;render();},"chevron-left");
    const next=button("Next rows",()=>{start+=size;render();},"chevron-right");
    title.append(prev,next);
    let {total,row}=model;
    function refresh(){
      const view=model.filter(names.map(name=>fixed.get(name)),outcome.value?outcome.value==="true":undefined);
      outcome.disabled=!view.canFilter;
      if(outcome.disabled)outcome.value="";
      outcome.title=outcome.disabled?"Fix more inputs to filter by result":"Filter by result";
      ({total,row}=view);
      reset.hidden=!fixed.size&&!outcome.value;
      prev.hidden=next.hidden=total<=size;
      start=0n;
      render();
    }
    function render(){
      body.replaceChildren();
      const end=start+size<total?start+size:total;
      prev.disabled=!start;next.disabled=end===total;
      let matches=0;
      for(let i=start;i<end;i++){
        const {inputs,result}=row(i);
        const tr=body.insertRow();
        for(const value of [...inputs,result]){
          const cell=tr.insertCell();
          cell.textContent=value?"True":"False";
          if(value)cell.className="true";
        }
        if(result){tr.className="match";matches++;}
      }
      if(!total){
        const cell=body.insertRow().insertCell();
        cell.colSpan=names.length+1;
        cell.textContent="No combinations match these filters";
      }
      count.textContent=total>size?`${start+1n}–${end} of ${total}`:`${matches} of ${total} true`;
    }
    refresh();panel.fit();
    return terms?names.map((name,i)=>({name,letter:column(i)})):[];
  };
}
