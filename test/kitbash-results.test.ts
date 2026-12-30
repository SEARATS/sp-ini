import test from "node:test";
import assert from "node:assert/strict";
import {stockCardKey,gridCapacity,cardPage,compareParts,filterParts,stackCards,starterParts} from "../src/kitbash-results";
import {ThumbnailQueue} from "../src/thumbnail-queue";
import type {KitPart} from "../src/kitbash-library";

test("filters, metric sorting and stacks determine both pages consistently",()=>{
  const parts=[1,2,3,4].map(i=>({id:String(i),mesh:"door"+i,root:"house",section:"Door",pickCount:1,meshSize:i,
    nations:[i===4?"B":"A"],profile:{geometryId:String(i),stackId:i<3?1:i,dimensions:[1,1,1]}} as KitPart));
  const any={include:[],exclude:[]};
  const state={...any,exclude:["B"],tab:"parts",reference:"",donorTypes:any,classes:any,meshDetail:any,meshRole:any,
    category:any,systemTags:any,shapeTags:any,descending:true,order:"size",seed:1,stackNear:true};
  const filtered=filterParts(parts,state,false,["door"],new WeakMap());
  filtered.sort((a,b)=>compareParts(a,b,state));
  assert.deepEqual(filtered.map(p=>p.id),["3","2","1"]);
  const {cards}=stackCards(filtered,state);
  assert.deepEqual(cardPage(cards,0,1),{page:0,pages:2,visible:[parts[2]],next:[parts[1]]});
  assert.equal(cardPage(cards,10,1).page,1);
  assert.equal(cardPage([],5).page,0);
});

test("starter cards use the first visible name in each stack and retain all source members",()=>{
  const part=(mesh:string,root:string,geometryId:string,stackId?:number)=>({
    mesh,root,id:root+mesh,section:mesh,donor:root,source:"Vanilla",role:"Submodel",pickCount:1,
    folder:"ships/",profile:{geometryId,stackId,triangles:4,dimensions:[1,1,1]}
  } as KitPart);
  const parts=[
    part("radar","late","same",1),part("dummy_helper","hidden","other"),
    part("base_lod2","hidden","other"),{...part("afterburner","hidden","effect"),folder:"aircraft/"},
    part("antenna","early","exact",1),part("whip","other","exact"),
    {...part("door","aux","single"),origin:"packed" as const},
    {...part("wheel","extra","mod"),source:"Local"}
  ];
  assert.deepEqual(starterParts(parts).map(p=>p.mesh),["antenna","door"]);
  assert.equal(parts.length,8);
  // A different query can still pick a member that had no baked thumbnail.
  assert.equal(stackCards(parts.filter(p=>p.mesh==="whip"),
    {tab:"parts",order:"name",descending:false,stackNear:true}).cards[0],parts[5]);
});

test("late thumbnail jobs cannot overwrite a replacement or unblock preloading early",async()=>{
  const jobs=[];
  const queue=new ThumbnailQueue((id,paint)=>new Promise(resolve=>jobs.push({id,paint,resolve})),()=>{},()=>{},pump);
  function pump() {queue.pump(["a"],["a"],["b"]);}
  async function complete(index:number,image:string) {
    jobs[index].resolve({image});
    await new Promise(resolve=>setImmediate(resolve));
  }
  pump();
  queue.invalidate();
  pump();
  await complete(0,"stale");
  assert.equal(queue.images.size,0);
  await complete(1,"fresh");
  assert.deepEqual(jobs.map(j=>[j.id,j.paint]),[["a",false],["a",false],["a",true]]);
  await complete(2,"painted");
  assert.equal(queue.images.get("a"),"painted");
  assert.equal(jobs[3].id,"b");
});

test("kitbash pages cover the viewport in complete rows",()=>{
  assert.equal(gridCapacity(8,1098,282,16),32);
  assert.equal(gridCapacity(8,878,282,16),24);
  assert.equal(gridCapacity(8,879,282,16),32);
  assert.equal(gridCapacity(7,1440,200,12),49);
  assert.equal(gridCapacity(3,390,170,12),24);
});

test("vanilla card hints follow the same model across installs and distinguish duplicate titles",()=>{
  const part={source:"Vanilla",role:"Body",section:"Models",mesh:"hull",rel:"vessels/adams.ini",hullName:"Adams-class"} as KitPart;
  const key=stockCardKey(part);
  assert.ok(key);
  assert.equal(stockCardKey({...part,id:"other",uri:"file:///other/adams.ini",hullName:"Localized"}),key);
  assert.notEqual(stockCardKey({...part,rel:"vessels/adams_early.ini"}),key);
  assert.notEqual(stockCardKey(part,true),key);
  assert.equal(stockCardKey({...part,source:"Local"}),undefined);
});
