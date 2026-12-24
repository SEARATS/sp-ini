import type {MissionNode} from "./campaign-graph";

export const cardWidth=238,cardHeight=100;
const gapX=30,gapY=62;
type Point={x:number;y:number};
type Edge={from:number;to:number;cycle:boolean;conditional:boolean;path:string};

// Break only back edges for layout, retaining them as visible return arrows.
// Long links share the outside margin so they never pass through a card.
export function layout(entries:MissionNode[]) {
  const nodes=new Map(entries.map(n=>[n.id,n]));
  const ranks=new Map<number,number>(),active=new Set<number>(),edges:Edge[]=[];
  const rows:MissionNode[][]=[];
  for (const root of entries) {
    if (ranks.has(root.id)) continue;
    const stack=[{node:root,index:0,rank:0}];
    while (stack.length) {
      const frame=stack.at(-1),{node}=frame;
      active.add(node.id);
      if (frame.index===node.required.length) {
        (rows[frame.rank] ??=[]).push(node);
        active.delete(node.id);
        ranks.set(node.id,frame.rank);
        stack.pop();
        continue;
      }
      const parent=nodes.get(node.required[frame.index]);
      if (!parent) {frame.index++;continue;}
      const cycle=active.has(parent.id);
      if (!cycle && !ranks.has(parent.id)) {
        stack.push({node:parent,index:0,rank:0});
        continue;
      }
      edges.push({from:parent.id,to:node.id,cycle,conditional:!node.parents.includes(parent.id),path:""});
      if (!cycle) frame.rank=Math.max(frame.rank,ranks.get(parent.id)+1);
      frame.index++;
    }
  }
  const positions=new Map<number,Point>();
  const width=rows.reduce((w,row)=>Math.max(w,row.length),1)*(cardWidth+gapX)+100;
  const height=rows.length*(cardHeight+gapY)+24;
  const center=(n:MissionNode)=>{
    const xs=n.required.flatMap(p=>positions.has(p) ? [positions.get(p).x] : []);
    return xs.length ? xs.reduce((a,b)=>a+b,0)/xs.length : 0;
  };
  rows.forEach((row,rank)=>{
    row.sort((a,b)=>center(a)-center(b) || a.id-b.id);
    row.forEach((n,i)=>positions.set(n.id,{
      x:(width-cardWidth)/2+(i-(row.length-1)/2)*(cardWidth+gapX),
      y:40+rank*(cardHeight+gapY)
    }));
  });
  let lane=0;
  for (const e of edges) {
    const a=positions.get(e.from),b=positions.get(e.to);
    const x=a.x+cardWidth/2,y=a.y+cardHeight,u=b.x+cardWidth/2,v=b.y;
    if (ranks.get(e.to)===ranks.get(e.from)+1) {
      const mid=(y+v)/2;
      e.path="M"+x+" "+y+" C"+x+" "+mid+" "+u+" "+mid+" "+u+" "+(v-7);
    } else {
      const margin=16+lane++%4*10;
      const outer=x+u>width ? width-margin : margin;
      e.path="M"+x+" "+y+" v20 H"+outer+" V"+(v-22)+" H"+u+" V"+(v-7);
    }
  }
  return {positions,edges,width,height};
}
