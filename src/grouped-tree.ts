export type Branch<T>={label:string;path:string;depth:number;items:T[];parent?:Branch<T>};
type TreeNode<T>=Branch<T>|{item:T;display:string;depth:number;parent?:Branch<T>};
export const natural=new Intl.Collator(undefined,{numeric:true,sensitivity:"base"});

// Keep the original name for editing. Each part records exactly how much
// text can be omitted if that shared prefix becomes an actual branch.
export function prefixParts(name:string) {
  const parts:{label:string;end:number}[]=[];
  let start=0;
  for(const m of name.matchAll(/([^_.]+)[_.]+/g)) {
    if(m.index!==start || m.index+m[0].length===name.length)break;
    start=m.index+m[0].length;
    parts.push({label:m[1],end:start});
  }
  const tail=name.slice(start);
  // Mission codes like UK01Defeat and UK07AAirliftDenied have no separator.
  // Keep the full leaf in a numbered series so Lift10Lost stays readable.
  const code=/^([A-Z]{2,}\d{2,}[A-Z]?)(?=[A-Z][a-z])/.exec(tail)?.[1];
  const series=/^([A-Za-z]{2,})(?=\d)/.exec(tail)?.[1];
  if(code)parts.push({label:code,end:start+code.length});
  else if(series)parts.push({label:series,end:start});
  return parts;
}

// Only group shared prefixes. The flat traversal keeps the same order in tables and nested lists.
export function groupedTree<T extends {name:string}>(rows:T[],mode="prefix",
    parts:(item:T)=>ReturnType<typeof prefixParts> = item=>prefixParts(item.name),
    compare:(a:Branch<T>,b:Branch<T>)=>number=(a,b)=>natural.compare(a.label,b.label)) {
  const result:TreeNode<T>[]=[];
  const paths=new Map(rows.map(item=>[item,parts(item)]));
  const visit=(items:T[],depth:number,parent?:Branch<T>)=>{
    const buckets=new Map<string,T[]>();
    for(const item of items) {
      const label=paths.get(item)[depth]?.label;
      if(!label)continue;
      if(!buckets.has(label))buckets.set(label,[]);
      buckets.get(label).push(item);
    }
    const branches:Branch<T>[]=[];
    for(const [label,children] of buckets) {
      if(children.length<2)continue;
      const path=(parent?.path??mode)+"/"+label;
      branches.push({label,path,depth,items:children,parent});
    }
    branches.sort(compare);
    for(const branch of branches) {
      result.push(branch);
      visit(branch.items,depth+1,branch);
    }
    for(const item of items) {
      const path=paths.get(item);
      if(buckets.get(path[depth]?.label)?.length>1)continue;
      result.push({item,depth,parent,display:item.name.slice(path[depth-1]?.end??0)});
    }
  };
  visit(rows,0);
  return result;
}
