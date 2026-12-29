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

type Span={left:number;right:number;top:number;bottom:number};

// All connector cubics have horizontal tangents. Bound short pieces of
// each curve so a shortcut can be checked against both cards and wires.
function trace(x:number,y:number){
  const spans:Span[]=[];
  let d=`M${x},${y}`;
  function line(u:number,v:number){
    spans.push({left:Math.min(x,u),right:Math.max(x,u),top:Math.min(y,v),bottom:Math.max(y,v)});
    x=u;y=v;
  }
  function horizontal(u:number){d+=" H"+u;line(u,y);}
  function cubic(c1:number,c2:number,u:number,v:number){
    d+=` C${c1},${y} ${c2},${v} ${u},${v}`;
    const start=x,top=y;
    for(let i=1;i<=32;i++){
      const t=i/32,s=1-t;
      line(s*s*s*start+3*s*t*(s*c1+t*c2)+t*t*t*u,top+(v-top)*t*t*(3-2*t));
    }
  }
  return {spans,horizontal,cubic,get path(){return d;}};
}

const touches=(a:Span,b:Span,pad:number)=>a.left<b.right+pad&&a.right>b.left-pad&&a.top<b.bottom+pad&&a.bottom>b.top-pad;

type Route={from:number;to:number};
type Lane=Route & {i:number;left:number;right:number;y:number};

// Reserve each channel once per frame, including during a drag. Route the
// shortest jumps first so long and returning links wrap around local ones.
export function routeWires(positions:Map<number,Point>,edges:Route[]) {
  const lanes:Lane[]=[],lines:ReturnType<typeof trace>[]=[];
  const ordered=edges.map(({from,to},i)=>{
    const gap=positions.get(to).x-positions.get(from).x-nodeWidth;
    return {from,to,gap,i};
  }).sort((a,b)=>Number(a.gap<0)-Number(b.gap<0)||Math.abs(a.gap)-Math.abs(b.gap));
  const cards=[...positions.values()];
  const direct:(Route & {i:number;left:number;right:number;start:number;top:number;bottom:number})[]=[];
  for(const {from,to,gap,i} of ordered) {
    const a=positions.get(from),b=positions.get(to);
    const x=a.x+nodeWidth,y=a.y+nodeHeight/2,u=b.x,v=b.y+nodeHeight/2;
    const left=gap<0?u-34:x,right=gap<0?x+34:u;
    const obstacles=cards.filter(p=>p.x<right&&p.x+nodeWidth>left&&(gap<0||p!==a&&p!==b));
    if(gap>=0&&!obstacles.some(p=>p.y<Math.max(y,v)+8&&p.y+nodeHeight>Math.min(y,v)-8)){
      const handle=Math.max(36,gap*.48);
      const line=lines[i]=trace(x,y);
      line.cubic(x+handle,u-handle,u,v);
      direct.push({i,from,to,left:x,right:u,start:y,top:Math.min(y,v),bottom:Math.max(y,v)});
      continue;
    }
    const ranges=obstacles.map(p=>[p.y-12,p.y+nodeHeight+12]);
    // Crossing a shorter link can often be avoided by passing outside
    // the connected pair. Don't route around unrelated remote chains.
    for(const line of direct)if(line.left>=left&&line.right<=right&&
      line.top<=Math.max(y,v)&&line.bottom>=Math.min(y,v)&&
      line.bottom-line.top<=row*2&&line.from!==from&&line.to!==to)
      ranges.push([line.top-10,line.bottom+10]);
    for(const l of lanes)if(l.left<right&&l.right>left)ranges.push([l.y-14,l.y+14]);
    ranges.sort((p,q)=>p[0]-q[0]);
    // Prefer leaving on the source row when it already clears the cards.
    let above=y,below=y;
    for(const [top,bottom] of ranges)if(top<below&&bottom>below)below=bottom;
    for(const [top,bottom] of ranges.reverse())if(top<above&&bottom>above)above=top;
    function cost(h:number){
      // Keep a return line on the side nearest its destination. On a
      // forward route, avoid cutting through a fan from the same column.
      if(gap<0)return Math.abs(y-h)+3*Math.abs(v-h);
      const cuts=direct.filter(line=>line.left===x&&line.start!==y&&
        (line.start<y?h<line.bottom:h>line.top)).length;
      return Math.abs(y-h)*1.25+Math.abs(v-h)+cuts*row*2;
    }
    const lane={i,from,to,left,right,y:cost(above)<=cost(below)?above:below};
    lanes.push(lane);
  }
  // Fan bends apart at shared sockets. The outermost wire turns closest
  // to the card, so it doesn't cross the inner wires on its way in.
  const bends=lanes.slice();
  for(const link of direct){
    const target=positions.get(link.to).y+nodeHeight/2;
    if(link.right-link.left>=48&&lanes.some(l=>l.to===link.to&&(l.y-target)*(link.start-target)>0))
      bends.push({...link,y:link.start});
  }
  for(const lane of bends){
    const a=positions.get(lane.from),b=positions.get(lane.to);
    const x=a.x+nodeWidth,y=a.y+nodeHeight/2,u=b.x,v=b.y+nodeHeight/2;
    const bend=(key:"from"|"to",center:number)=>{
      const side=Math.sign(lane.y-center);
      const peers=bends.filter(l=>l[key]===lane[key]&&Math.sign(l.y-center)===side);
      if(peers.length<2)return 32;
      const inner=peers.filter(l=>Math.abs(l.y-center)<Math.abs(lane.y-center)).length;
      return 50-36*inner/(peers.length-1);
    };
    const start=x+bend("from",y),end=u-bend("to",v),lead=u<x?-1:1;
    const line=lines[lane.i]=trace(x,y);
    if(y!==lane.y)line.cubic(start,start,start+lead*12,lane.y);
    if(lane.y===v)line.horizontal(u);
    else {
      line.horizontal(end-lead*10);
      line.cubic(end,end,u,v);
    }
  }
  // Prefer a single shallow curve. Bias the bend towards either end before
  // accepting a dogleg, but never let it cut through an existing connection.
  for(const {from,to,i} of lanes){
    const a=positions.get(from),b=positions.get(to);
    const x=a.x+nodeWidth,y=a.y+nodeHeight/2,u=b.x,v=b.y+nodeHeight/2;
    if(u-x<=column-nodeWidth||y===v)continue;
    const bounds={left:x,right:u,top:Math.min(y,v),bottom:Math.max(y,v)};
    const blocks=cards.filter(p=>p!==a&&p!==b).map(p=>({left:p.x,right:p.x+nodeWidth,top:p.y,bottom:p.y+nodeHeight}))
      .filter(rect=>touches(bounds,rect,10));
    const nearby=lines.flatMap(({spans},j)=>i===j?[]:spans.filter(r=>touches(bounds,r,4)&&
      !(edges[j].from===from&&r.right<x+16||edges[j].to===to&&r.left>u-16)));
    for(const bias of [.5,.66,.34,.78,.22,.86,.14,.92,.08,.97,.03]){
      const control=x+(u-x)*bias;
      const candidate=trace(x,y);
      candidate.cubic(control,control,u,v);
      if(candidate.spans.some(r=>blocks.some(p=>touches(r,p,10))))continue;
      if(candidate.spans.some(r=>nearby.some(p=>touches(r,p,4))))continue;
      lines[i]=candidate;
      break;
    }
  }
  return {paths:lines.map(l=>l.path),lanes};
}
