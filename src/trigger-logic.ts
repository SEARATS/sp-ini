// Keep the author's groups and operator order. The editor must not infer
// precedence or turn an unrecognised expression into a partial list.
export type Clause={operator:string;target:string|Clause[]};

export const maxGroupDepth=32;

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
