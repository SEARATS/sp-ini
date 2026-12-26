// Keep the author's groups and operator order. The editor must not infer
// precedence or turn an unrecognised expression into a partial list.
export type Clause={operator:string;target:string|Clause[]};

export function triggerClauses(source:string):Clause[]|undefined {
  const tokens=source.match(/<[^<>]+>|\(|\)|[^\s()<>]+|[<>]/g)??[];
  let i=0;
  function read(depth:number):Clause[]|undefined {
    if(depth>32)return;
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
