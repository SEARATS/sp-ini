// Taxiways are directed. Only junctions can serve as intermediate stops.
// A requested branch can require visiting the same junction before and after it.
export function taxiRoute<T>(from:string,to:string,paths:readonly T[],link:(path:T)=>{from?:string;to?:string},
    junction:(name:string)=>boolean,via?:(path:T)=>boolean):T[]|undefined {
  const outgoing=new Map<string,T[]>();
  for(const edge of paths) {
    const {from,to}=link(edge);
    if(!from||!to)continue;
    if(!outgoing.has(from))outgoing.set(from,[]);
    outgoing.get(from).push(edge);
  }
  const queue=[{at:from,path:[] as T[],matched:!via}],visited=new Set<string>();
  for(let i=0;i<queue.length;i++) {
    const {at,path,matched}=queue[i],key=at+"/"+matched;
    if(visited.has(key))continue;
    visited.add(key);
    if(at===to&&matched)return path;
    if(at!==from&&!junction(at))continue;
    for(const edge of outgoing.get(at)??[])
      queue.push({at:link(edge).to,path:[...path,edge],matched:matched||via?.(edge)});
  }
}
