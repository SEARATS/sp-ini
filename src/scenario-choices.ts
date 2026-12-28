export type UnitChoice={type:string;variants?:string;loadout?:string;weight:number;count?:number};
const variant=/^(?:Default$|Random$|Variant|Squadron)/;
const numeric=/^[+-]?(?:(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|Infinity|NaN)$/i;

// The game still accepts Type=ship_a,ship_b. Only tuple syntax overrides the
// separate variant and loadout properties. Count is always the final field.
export function unitChoices(value:string):UnitChoice[]{
  const parts=value.split(",").map(v=>v.trim());
  const tuple=value.includes("|")||parts.length>1&&(variant.test(parts[1])||parts.at(-1).startsWith("Count=")||numeric.test(parts.at(-1)));
  const choices=(tuple?value.split("|"):parts).map(raw=>{
    const [type,...args]=raw.split(",").map(v=>v.trim());
    if(!type)throw Error("Choose a unit for each alternative.");
    const row:UnitChoice={type,weight:1};
    if(!tuple)return row;
    if(type==="Random")throw Error("Weighted choices need specific unit IDs.");
    if(args.at(-1)?.startsWith("Count=")){
      const n=args.pop().slice(6);
      if(!/^\d+$/.test(n)||+n<1||+n>12)throw Error("Flight count must be between 1 and 12.");
      row.count=+n;
    }
    if(numeric.test(args.at(-1)))row.weight=Number(args.pop());
    if(!Number.isFinite(row.weight)||row.weight<0)throw Error("Use finite, nonnegative unit weights.");
    if(args.length>2)throw Error("Expected unit, variants, loadout, weight and optional Count=N.");
    row.variants=args[0]||"Default";row.loadout=args[1]||"Default";
    const variants=row.variants.split("/");
    if(variants.some(v=>!variant.test(v)||v.includes(" ")||variants.length>1&&/^(Default|Random)$/.test(v)))
      throw Error("Use Default, Random or specific variants separated by /.");
    return row;
  });
  if(!choices.some(c=>c.weight>0))throw Error("At least one alternative needs a positive weight.");
  return choices;
}
export function choiceText(rows:UnitChoice[]){
  return rows.map(r=>[r.type,r.variants||"Default",r.loadout||"Default",r.weight].join(",")+
    (r.count===undefined?"":",Count="+r.count)).join("|");
}
export function percentages(rows:UnitChoice[]){
  const max=rows.reduce((m,r)=>Math.max(m,r.weight),0);
  const total=rows.reduce((sum,r)=>sum+r.weight/max,0);
  return rows.map(r=>total?Math.round(1000*(r.weight/max)/total)/10:0);
}
