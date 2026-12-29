import type {MissionNode} from "./campaign-graph";

export const cardWidth=204,cardHeight=62;
const gapX=22,gapY=52;
type Point={x:number;y:number;height:number};
type Edge={from:number;to:number;cycle:boolean;conditional:boolean;path:string};

// Walk dependencies iteratively, retaining back edges as visible return links.
export function rankGraph<T extends Pick<MissionNode,"id"|"required"|"parents">>(entries:T[]) {
  const nodes=new Map(entries.map(n=>[n.id,n]));
  const ranks=new Map<number,number>(),active=new Set<number>(),edges:Edge[]=[];
  const rows:T[][]=[];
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
  return {rows,ranks,edges};
}

// Keep the source column for links spanning multiple rows when it is clear.
export function layout<T extends Pick<MissionNode,"id"|"required"|"parents">>(entries:T[],heightOf:(node:T)=>number=()=>cardHeight,
    pinned?:Record<number,{x:number;y:number}>) {
  const {rows,ranks,edges}=rankGraph(entries);
  const positions=new Map<number,Point>();
  let width=rows.reduce((w,row)=>Math.max(w,row.length),1)*(cardWidth+gapX)+52;
  let top=40;
  const center=(n:T)=>{
    const xs=n.required.flatMap(p=>positions.has(p) ? [positions.get(p).x] : []);
    return xs.length ? xs.reduce((a,b)=>a+b,0)/xs.length : 0;
  };
  // When one branch takes an extra step before a join, keep that step
  // under its parent so it doesn't block the other branches.
  const bypass=new Set<number>();
  for (const edge of edges) if (ranks.get(edge.to)===ranks.get(edge.from)+2)
    bypass.add(ranks.get(edge.from)+1);
  rows.forEach((row,rank)=>{
    row.sort((a,b)=>center(a)-center(b) || a.id-b.id);
    row.forEach((n,i)=>positions.set(n.id,{
      x:row.length===1 && bypass.has(rank) && n.required.some(p=>positions.has(p)) ? center(n) :
        (width-cardWidth)/2+(i-(row.length-1)/2)*(cardWidth+gapX),
      y:top,height:heightOf(n)
    }));
    top+=row.reduce((h,n)=>Math.max(h,positions.get(n.id).height),0)+gapY;
  });
  let height=top-16;
  if(pinned)for(const [id,p] of positions){
    const saved=pinned[id];
    if(!saved)continue;
    p.x=saved.x;p.y=saved.y;
    width=Math.max(width,p.x+cardWidth+40);height=Math.max(height,p.y+p.height+40);
  }
  let lane=0;
  for (const e of edges) {
    const a=positions.get(e.from),b=positions.get(e.to);
    const x=a.x+cardWidth/2,y=a.y+a.height,u=b.x+cardWidth/2,v=b.y;
    const from=ranks.get(e.from),to=ranks.get(e.to);
    const clear=v>y+32 && to>from && rows.slice(from+1,to).every(row=>
      row.every(n=>Math.abs(positions.get(n.id).x-a.x)>cardWidth/2+6));
    if (clear) {
      const mid=v-gapY/2;
      // Shared horizontal runs keep forks and joins legible at editor zoom.
      const r=Math.sign(u-x)*Math.min(6,Math.abs(u-x)/2);
      e.path=x===u ? "M"+x+" "+y+" V"+(v-6) :
        "M"+x+" "+y+" V"+(mid-6)+" Q"+x+" "+mid+" "+(x+r)+" "+mid+
        " H"+(u-r)+" Q"+u+" "+mid+" "+u+" "+(mid+6)+" V"+(v-6);
    } else {
      const margin=8+lane++%4*7;
      const outer=x+u>width ? width-margin : margin;
      e.path="M"+x+" "+y+" v20 H"+outer+" V"+(v-22)+" H"+u+" V"+(v-7);
    }
  }
  return {positions,edges,width,height};
}
