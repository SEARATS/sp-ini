// Keep the author's groups and operator order. The editor must not infer
// precedence or turn an unrecognised expression into a partial list.
export type Clause={operator:string;target:string|Clause[]};

export const maxGroupDepth=32;

// The insertion index is a gap in the original group, before removing the source.
export type ClauseSlot={group:Clause[];index:number;depth:number};

export function canNest(terms:Clause[],depth:number,destination?:Clause[]):boolean {
  return terms!==destination&&depth<maxGroupDepth&&terms.every(({target})=>
    typeof target==="string"||canNest(target,depth+1,destination));
}

export function canMoveClause(from:ClauseSlot,to:ClauseSlot) {
  const term=from.group[from.index];
  if(!term||to.index<0||to.index>to.group.length)return false;
  if(from.group===to.group)return to.index!==from.index&&to.index!==from.index+1;
  return typeof term.target==="string"||canNest(term.target,to.depth,to.group);
}

function setJoin(term:Clause,join:string) {
  term.operator=join+(term.operator.endsWith(" NOT")?" NOT":"");
}

export function moveClause(root:Clause[],from:ClauseSlot,to:ClauseSlot) {
  if(!canMoveClause(from,to))return;
  // AND/OR belong to the gaps. NOT stays with the condition or subgroup.
  const joins=to.group.slice(1).map(t=>t.operator.split(" ")[0]);
  const [term]=from.group.splice(from.index,1);
  let at=to.index;
  if(from.group!==to.group) {
    // Extend an OR group with OR, even when the source was an AND group.
    const gap=Math.max(0,at-1);
    joins.splice(gap,0,joins[gap]??joins.at(-1)??"AND");
    if(from.group.length)setJoin(from.group[0],"IF");
  } else if(from.index<at)at--;
  to.group.splice(at,0,term);
  to.group.forEach((entry,i)=>setJoin(entry,i?joins[i-1]:"IF"));
  // Insert first so moving the last child up into an ancestor cannot detach it.
  if(!from.group.length)prune(root);
  return term;
}

function prune(group:Clause[]) {
  for(let i=group.length-1;i>=0;i--) {
    const {target}=group[i];
    if(typeof target==="string")continue;
    prune(target);
    if(!target.length)group.splice(i,1);
  }
  if(group.length)setJoin(group[0],"IF");
}

export function leastUsedConditions(names:string[],terms:Clause[],extra:string[]=[]) {
  const counts=new Map<string,number>();
  const key=(name:string)=>name.trim().toLowerCase();
  const count=(name:string)=>counts.get(key(name))??0;
  const add=(name:string)=>counts.set(key(name),count(name)+1);
  function visit(group:Clause[]) {
    for(const {target} of group) {
      if(typeof target==="string")add(target);
      else visit(target);
    }
  }
  visit(terms);
  extra.forEach(add);
  return [...names].sort((a,b)=>count(a)-count(b));
}

// Keep NOT on the first operand. A AND NOT B OR C becomes A AND (NOT B OR C).
export function groupWithNext(terms:Clause[],index:number) {
  const first=terms[index],next=terms[index+1];
  if(!first||!next)return;
  const operator=index?first.operator.split(" ")[0]:"IF";
  const inner={operator:first.operator.endsWith(" NOT")?"IF NOT":"IF",target:first.target};
  terms.splice(index,2,{operator,target:[inner,next]});
}

export function ungroup(terms:Clause[],index:number) {
  const {operator,target}=terms[index];
  // Dropping parentheses on a negated group would silently change the scope of NOT.
  if(typeof target==="string"||operator.endsWith(" NOT"))return;
  const [first,...rest]=target;
  const join=(index?operator:"IF")+(first.operator.endsWith(" NOT")?" NOT":"");
  terms.splice(index,1,{operator:join,target:first.target},...rest);
}

export function triggerClauses(source:string):Clause[]|undefined {
  const tokens=source.match(/<[^<>]+>|\(|\)|[^\s()<>]+|[<>]/g)??[];
  let i=0;
  function read(depth:number):Clause[]|undefined {
    if(depth>maxGroupDepth)return;
    const clauses:Clause[]=[];
    while(i<tokens.length&&tokens[i]!==")") {
      let operator="IF";
      if(clauses.length) {
        operator=tokens[i++].toUpperCase();
        if(operator!=="AND"&&operator!=="OR")return;
      }
      if(tokens[i]?.toUpperCase()==="NOT"){operator+=" NOT";i++;}
      const token=tokens[i++];
      if(token==="(") {
        const target=read(depth+1);
        if(!target||tokens[i++]!==")")return;
        clauses.push({operator,target});
      } else if(token?.startsWith("<")&&token.endsWith(">")&&token.slice(1,-1).trim()) {
        clauses.push({operator,target:token.slice(1,-1)});
      } else return;
    }
    return clauses.length?clauses:undefined;
  }
  const result=read(0);
  if(i===tokens.length)return result;
}

export function triggerExpression(clauses:Clause[]):string {
  return clauses.map(({operator,target},i)=>{
    const prefix=(i?operator.split(" ")[0]+" ":"")+(operator.endsWith(" NOT")?"NOT ":"");
    return prefix+(typeof target==="string"?"<"+target+">":"("+triggerExpression(target)+")");
  }).join(" ");
}
