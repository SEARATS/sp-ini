import {logicViewport} from "./logic-canvas";
import {logicGates,type Gate,type Clause} from "./trigger-logic";
import {action,el} from "./scenario-toolkit";

const outlines={
  AND:"M2 2 H36 A26 26 0 0 1 36 54 H2 Z",
  OR:"M1 2 Q47 2 67 28 Q47 54 1 54 Q20 28 1 2 Z",
  NOT:"M2 2 L56 28 L2 54 Z"
};
function svgNode(parent:Element,tag:"svg"|"path"|"circle",attrs:Record<string,string|number>={}) {
  const node=document.createElementNS("http://www.w3.org/2000/svg",tag);
  for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
  parent.append(node);
  return node;
}
function symbol(parent:HTMLElement,kind:Gate["kind"]) {
  if(kind==="input")return;
  const svg=svgNode(parent,"svg",{viewBox:"0 0 70 56","aria-hidden":"true"});
  svgNode(svg,"path",{d:outlines[kind]});
  if(kind==="NOT")svgNode(svg,"circle",{cx:62,cy:28,r:6});
}

export function gateSummary(parent:HTMLElement,terms:Clause[]) {
  const {output,rows}=logicGates(terms);
  const line=el("span",parent,"","gate-summary gate-"+output.kind);
  symbol(line,output.kind);
  line.append(output.kind+" · "+rows+(rows===1?" condition":" conditions"));
}

type Details={type:string;value:string};
export function gateDiagram(graph:HTMLElement,terms:Clause[],title:string,
  details:(name:string)=>Details,focus:(slot:number,input:boolean)=>void,edit:()=>void) {
  const {output,gates,rows}=logicGates(terms);
  const area=el("div",graph,"","logic-area gates");
  const wires=svgNode(area,"svg",{class:"gate-wires"});
  const width=216,pitch=142,height=110;
  const x=(g:Gate)=>g.depth?width+g.depth*pitch-70:0;
  const y=(g:Gate)=>(g.row+.5)*height;
  function wire(g:Gate,end:number,to:number) {
    const start=x(g)+(g.kind==="input"?width:g.kind==="AND"?62:68);
    const from=y(g),bend=end-64;
    // Keep long runs horizontal until they clear all the preceding columns.
    svgNode(wires,"path",{d:`M${start} ${from} H${bend} C${bend+34} ${from} ${end-34} ${to} ${end} ${to}`});
    // Only an inverter gets a bubble. Hollow output dots would imply NAND or NOR.
    if(g.kind==="input")svgNode(wires,"circle",{cx:start,cy:from,r:3});
  }
  for(const g of gates) {
    const input=g.kind==="input";
    const b=action(area,"",()=>focus(g.slot,input),input?"gate-card":"gate gate-"+g.kind);
    b.dataset.slot=String(g.slot);
    b.style.left=x(g)+"px";b.style.top=y(g)+"px";
    if(input){
      const {type,value}=details(g.name);
      el("small",b,type||"Unknown condition");
      el("strong",b,g.name);
      if(value)el("span",b,value);
      b.title=b.ariaLabel=[g.name,type,value].filter(Boolean).join(" · ");
    }else{
      symbol(b,g.kind);
      el("span",b,g.kind);
      b.ariaLabel=b.title=g.kind+" · Focus operator";
      g.inputs.forEach((source,i)=>wire(source,x(g)+(g.kind==="OR"?8:2),y(g)+(g.kind==="NOT"?0:i?12:-12)));
    }
  }
  const end=width+(output.depth+1)*pitch-70;
  wire(output,end,y(output));
  const result=action(area,"",edit,"gate-card gate-result");
  result.style.left=end+"px";result.style.top=y(output)+"px";
  area.style.setProperty("--gate-card",width+"px");
  el("small",result,"Trigger");
  el("strong",result,title);
  result.ariaLabel=result.title="Edit "+title;
  const canvas=logicViewport(graph,area,{x:0,y:0,zoom:1},()=>({x:0,y:0,width:end+width,height:rows*height}));
  canvas.fit();
  return canvas;
}
