import {rankGraph} from "./campaign-layout";

export type Point={x:number;y:number};
export const nodeWidth=208,nodeHeight=112;
const column=nodeWidth+84,row=nodeHeight+48;
type Vertex={id:number;parents:number[];required:number[]};

export function logicLayout(nodes:Vertex[],pinned:Record<number,Point>={}) {
  const {rows,ranks,edges}=rankGraph(nodes);
  const neighbors=new Map(nodes.map(n=>[n.id,[] as number[]]));
  for(const {from,to} of edges){
    neighbors.get(from).push(to);
    neighbors.get(to).push(from);
  }
  // Keep disconnected chains together instead of stretching all the roots
  // across a single row. Isolated triggers are just single-node components.
  const component=new Map<number,number>();
  const blocks:{columns:number[][];width:number;height:number}[]=[];
  for(const {id} of nodes){
    if(component.has(id))continue;
    const stack=[id],index=blocks.length;
    blocks.push({columns:[],width:0,height:0});
    component.set(id,index);
    while(stack.length)for(const next of neighbors.get(stack.pop())){
      if(component.has(next))continue;
      component.set(next,index);stack.push(next);
    }
  }
  rows.forEach((level,i)=>{
    for(const {id} of level)(blocks[component.get(id)].columns[i]??=[]).push(id);
  });
  for(const block of blocks){
    const cols=block.columns;
    block.width=cols.length*column;
    block.height=Math.max(...cols.map(c=>c.length))*row;
    // Order siblings by their neighbours, sweeping in both directions so
    // joins as well as forks affect the ordering. Stable ties keep file order.
    const order=new Map<number,number>();
    const update=(c:number[])=>c.forEach((id,i)=>order.set(id,i-(c.length-1)/2));
    cols.forEach(update);
    for(const step of [1,-1,1]){
      for(let i=step>0?1:cols.length-2;i>=0&&i<cols.length;i+=step){
        const score=new Map<number,number>();
        for(const id of cols[i]){
          const adjacent=neighbors.get(id).filter(n=>ranks.get(n)===i-step);
          score.set(id,adjacent.length?adjacent.reduce((s,n)=>s+order.get(n),0)/adjacent.length:order.get(id));
        }
        cols[i].sort((a,b)=>score.get(a)-score.get(b));update(cols[i]);
      }
    }
  }
  const positions=new Map<number,Point>();
  const maxWidth=Math.max(column,Math.ceil(Math.sqrt(blocks.reduce((a,b)=>a+b.width*b.height,0)*1.65)/column)*column);
  let x=0,y=0,height=0;
  blocks.sort((a,b)=>b.height-a.height||b.width-a.width);
  for(const block of blocks){
    if(x&&x+block.width>maxWidth){x=0;y+=height;height=0;}
    block.columns.forEach((col,c)=>col.forEach((id,r)=>{
      positions.set(id,{x:42+x+c*column,y:40+y+r*row+(block.height-col.length*row)/2});
    }));
    x+=block.width;height=Math.max(height,block.height);
  }
  // Preserve manual positions. Only move automatic cards that would cover one.
  const fixed=[...positions.keys()].filter(id=>pinned[id]);
  if(fixed.length){
    const occupied=fixed.map(id=>pinned[id]);
    for(const [id,p] of positions){
      if(pinned[id]){positions.set(id,{...pinned[id]});continue;}
      while(occupied.some(q=>Math.abs(p.x-q.x)<nodeWidth+8&&Math.abs(p.y-q.y)<nodeHeight+8))p.y+=row;
      occupied.push(p);
    }
  }
  return {positions,edges,component};
}

export function curve(x:number,y:number,u:number,v:number) {
  const handle=Math.max(36,Math.abs(u-x)*.48);
  return `M${x},${y} C${x+handle},${y} ${u-handle},${v} ${u},${v}`;
}

// Route return links and long jumps through a free horizontal channel.
// Direct neighbours use a single Bezier, including while dragging a card.
export type Lane={left:number;right:number;y:number};
export function wire(a:Point,b:Point,positions:Iterable<Point>,lanes:Lane[]=[]) {
  const x=a.x+nodeWidth,y=a.y+nodeHeight/2,u=b.x,v=b.y+nodeHeight/2;
  if(u>=x&&u-x<=column-nodeWidth)return curve(x,y,u,v);
  const left=Math.min(x,u)-28,right=Math.max(x,u)+28;
  const obstacles=Array.from(positions).filter(p=>p.x<right&&p.x+nodeWidth>left);
  if(u>x&&!obstacles.some(p=>p!==a&&p!==b&&p.y<Math.max(y,v)+6&&p.y+nodeHeight>Math.min(y,v)-6))
    return curve(x,y,u,v);
  const mid=(y+v)/2;
  const ranges=obstacles.map(p=>[p.y-12,p.y+nodeHeight+12]);
  for(const l of lanes)if(l.left<right&&l.right>left)ranges.push([l.y-9,l.y+9]);
  ranges.sort((p,q)=>p[0]-q[0]);
  let above=mid,below=mid;
  for(const [top,bottom] of ranges)if(top<below&&bottom>below)below=bottom;
  for(const [top,bottom] of ranges.reverse())if(top<above&&bottom>above)above=top;
  const lane=mid-above<below-mid?above:below;
  lanes.push({left,right,y:lane});
  const lead=u<x?-1:1;
  return `M${x},${y} C${x+46},${y} ${x+16},${lane} ${x+26+lead*12},${lane} H${u-26-lead*12} C${u-16},${lane} ${u-46},${v} ${u},${v}`;
}
