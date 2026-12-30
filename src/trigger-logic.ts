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

// Sea Power combines clauses from left to right inside each explicit group.
// Keep one input per occurrence so repeated conditions can be edited separately.
export type Gate={
  kind:"input"|"AND"|"OR"|"NOT";
  name?:string;
  inputs:Gate[];
  slot:number;
  row:number;
  depth:number;
};
export function logicGates(terms:Clause[]) {
  const gates:Gate[]=[];
  let row=0,slot=0;
  function append(g:Gate){gates.push(g);return g;}
  function group(clauses:Clause[]) {
    let result:Gate;
    for(const {operator,target} of clauses) {
      const index=slot++;
      let term=typeof target==="string"?
        append({kind:"input",name:target,inputs:[],row:row++,depth:0,slot:index}):group(target);
      if(operator.endsWith(" NOT"))
        term=append({kind:"NOT",inputs:[term],depth:term.depth+1,row:term.row,slot:index});
      result=result?append({kind:operator.startsWith("AND")?"AND":"OR",inputs:[result,term],
        depth:Math.max(result.depth,term.depth)+1,row:(result.row+term.row)/2,slot:index}):term;
    }
    return result;
  }
  const output=group(terms);
  return {gates,output,rows:row};
}

// Enumerate only the visible rows. A repeated reference is one input even
// when it appears negated or in more than one group.
export function truthTable(terms:Clause[]){
  const {gates,output}=logicGates(terms);
  const names:string[]=[],columns=new Map<string,number>();
  for(const g of gates)if(g.kind==="input"){
    const key=g.name.trim().toLowerCase();
    if(!columns.has(key)){
      columns.set(key,names.length);
      names.push(g.name);
    }
  }
  function evaluate(inputs:boolean[]){
    const values=new Map<Gate,boolean>();
    for(const gate of gates){
      const [a,b]=gate.inputs;
      switch(gate.kind){
        case "input":values.set(gate,inputs[columns.get(gate.name.trim().toLowerCase())]);break;
        case "NOT":values.set(gate,!values.get(a));break;
        case "AND":values.set(gate,values.get(a)&&values.get(b));break;
        case "OR":values.set(gate,values.get(a)||values.get(b));break;
      }
    }
    return {inputs,result:values.get(output)};
  }
  // Fixed columns do not take up a bit of the row index. This lets an
  // author narrow even a 40-input expression without walking 2^40 rows.
  function filter(fixed:boolean[]=[],wanted?:boolean){
    const free=names.filter((_,i)=>fixed[i]===undefined).length;
    const total=1n<<BigInt(free);
    function row(index:bigint){
      let bit=free;
      return evaluate(names.map((_,i)=>fixed[i]??Boolean(index & (1n<<BigInt(--bit)))));
    }
    // Filtering by result requires evaluating every remaining assignment.
    const canFilter=total<=4096n&&Number(total)*gates.length<=800000;
    if(wanted===undefined||!canFilter)return {total,row,canFilter};
    const matches:bigint[]=[];
    for(let i=0n;i<total;i++)if(row(i).result===wanted)matches.push(i);
    return {total:BigInt(matches.length),row:(i:bigint)=>row(matches[Number(i)]),canFilter};
  }
  return {names,filter,...filter()};
}

// Match the diagram's pre-order slot to the exact operand, including groups.
// The first input of a join can be the entire left-hand expression so far.
type GateEdit={kind:"switch"}|{kind:"invert";input:0|1}|{kind:"extend";source:string|Gate;negate:boolean};

function gateSlot(terms:Clause[],slot:number){
  let cursor=0;
  function find(group:Clause[]):{group:Clause[];index:number}|undefined {
    for(const [index,{target}] of group.entries()){
      if(cursor++===slot)return {group,index};
      if(typeof target!=="string"){
        const nested=find(target);
        if(nested)return nested;
      }
    }
  }
  return find(terms);
}

export function editGate(terms:Clause[],slot:number,edit:GateEdit) {
  const copy=structuredClone(terms);
  const {group,index}=gateSlot(copy,slot);
  const term=group[index];
  if(edit.kind==="switch"){
    setJoin(term,term.operator.startsWith("AND")?"OR":"AND");
  }else if(edit.kind==="extend"){
    const join=term.operator.split(" ")[0];
    const {source}=edit;
    let target:Clause["target"];
    if(typeof source==="string")target=source;
    else {
      // INI has no shared subexpressions. Reference the same condition names
      // and copy only the selected operation, never the receiving expression.
      const src=gateSlot(terms,source.slot);
      target=source.kind==="NOT"?[{operator:"IF NOT",target:src.group[src.index].target}]:src.group.slice(0,src.index+1);
    }
    group.splice(index+1,0,{operator:join+(edit.negate?" NOT":""),target});
  }else if(edit.input===0&&index>1){
    const prefix=group.splice(0,index);
    group.unshift({operator:"IF NOT",target:prefix});
  }else{
    const operand=group[edit.input===0?0:index];
    operand.operator=operand.operator.endsWith(" NOT")?operand.operator.slice(0,-4):operand.operator+" NOT";
  }
  return triggerExpression(copy);
}

// Try removing a branch only when every assignment of the original inputs
// still produces the same output. The INI cannot store a Boolean constant,
// so keep a real expression even for tautologies and contradictions.
export function simplifyLogic(terms:Clause[]):string|undefined {
  const {gates,output}=logicGates(terms);
  const names=[...new Set(gates.filter(g=>g.kind==="input").map(g=>g.name))];
  if(names.length>12||gates.length>160||gates.length<3)return;
  // One bit per truth-table row. Repeated references use the same column.
  const mask=(1n<<(1n<<BigInt(names.length)))-1n;
  const inputs=new Map(names.map((name,i)=>{
    const width=1n<<BigInt(i);
    const stripe=1n<<width;
    return [name,(mask/(stripe+1n))*stripe] as const;
  }));
  const values=new Map<Gate,bigint>();
  const bypass=new Map<Gate,Gate>();
  function evaluate(){
    for(const g of gates){
      const [a,b]=g.inputs;
      if(bypass.has(g))values.set(g,values.get(bypass.get(g)));
      else if(g.kind==="input")values.set(g,inputs.get(g.name));
      else if(g.kind==="NOT")values.set(g,mask^values.get(a));
      else if(g.kind==="AND")values.set(g,values.get(a)&values.get(b));
      else values.set(g,values.get(a)|values.get(b));
    }
    return values.get(output);
  }
  const original=evaluate();
  function resolve(g:Gate){
    while(bypass.has(g))g=bypass.get(g);
    return g;
  }
  for(const gate of [...gates].reverse()){
    if(gate.kind==="input")continue;
    const child=resolve(gate.inputs[0]);
    const options=gate.kind==="NOT"&&child.kind==="NOT"?child.inputs:gate.inputs;
    for(const candidate of options){
      bypass.set(gate,candidate);
      if(evaluate()===original)break;
      bypass.delete(gate);
    }
  }
  if(!bypass.size)return;
  function emit(node:Gate):Clause[]{
    const g=resolve(node),[a,b]=g.inputs;
    if(g.kind==="input")return [{operator:"IF",target:g.name}];
    const left=emit(a);
    if(g.kind==="NOT"){
      if(left.length>1)return [{operator:"IF NOT",target:left}];
      left[0].operator=left[0].operator==="IF"?"IF NOT":"IF";
      return left;
    }
    const right=emit(b);
    if(right.length>1)left.push({operator:g.kind,target:right});
    else {setJoin(right[0],g.kind);left.push(right[0]);}
    return left;
  }
  const reduced=triggerExpression(emit(output));
  if(triggerClauses(reduced))return reduced;
}
