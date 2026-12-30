// Station values may name a WeaponSystems entry containing year,store pairs.
export function storeTimeline(value:string|undefined) {
  return (value??"").split("|").flatMap(pair=>{
    const [date,store]=pair.split(",").map(part=>part.trim());
    return /^\d+$/.test(date)&&store!==undefined?[{year:Number(date),store}]:[];
  });
}

export function storeAt(options:ReturnType<typeof storeTimeline>,year?:number) {
  if(year===undefined)return options[0]?.store;
  let latest:typeof options[number];
  for(const item of options)
    if(item.year<=year&&(!latest||item.year>latest.year))latest=item;
  return latest?.store;
}
