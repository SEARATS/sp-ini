import {test} from "node:test";
import assert from "node:assert/strict";
import {parse} from "../src/ini";
import {scenarioBounds} from "../src/scenario-bounds";
import {expandDEM,tileAt,TerrainReader} from "../src/scenario-dem";
import {location,patchCenter,terrainHeight,Elevation,local,world,width,spacing} from "../src/scenario-terrain";

const close=(actual:number,expected:number,eps=1e-6)=>assert.ok(Math.abs(actual-expected)<eps,actual+" != "+expected);
test("mission bounds follow the oblique Lambert control point and playable margin",()=>{
  const input=`[Environment]
MapCenterLatitude=-54
MapCenterLongitude=-36.6
LambertParallel1=36.8969623806605
LambertParallel2=53.1030376193395
LambertAxisLatitude=-9.00057506561279
LambertAxisLongitude=-36.8837547302246
LambertExtent=0.21153419307098
LambertMarginNm=1`;
  const b=scenarioBounds(parse(input));
  assert.ok(b);
  close(b.outline[24].lat,-41.8671920504474,.0002);
  close(b.outline[24].lon,-36.7118661869314,.0002);
  assert.deepEqual(b.outline[0],b.outline.at(-1));
  assert.equal(b.corners.length,4);
  for(const [i,p] of b.corners.entries()) {
    const {x,z}=b.project(p);
    close(x,[1,2].includes(i)?b.limit:-b.limit);
    close(z,i>=2?b.limit:-b.limit);
  }
  assert.ok(b.contains({lat:-53.96,lon:-36.98}));
  assert.ok(!b.contains({lat:-38,lon:-35}));
  for(const p of [...b.outline,{lat:-53.96,lon:-36.98}]) {
    const {x,z}=b.project(p),q=b.inverse(x,z);
    close(q.lat,p.lat);close(q.lon,p.lon);
  }
  close(scenarioBounds(parse(input.replace("MarginNm=1","MarginNm=0"))).limit-b.limit,1852);
  for(const text of ["[Mission]",input.replace("0.21153419307098","-1"),input.replace("LambertAxisLatitude","Missing")])
    assert.equal(scenarioBounds(parse(text)),undefined);
});

test("legacy placement, geographic DEM offsets and wrapping agree at seams",()=>{
  assert.deepEqual(tileAt(0,0),{tile:"y1x01",offset:0});
  assert.deepEqual(tileAt(2400,2400),{tile:"y2x02",offset:0});
  assert.deepEqual(tileAt(-1,21600),{tile:"y9x18",offset:11519998});
  const center={lat:-53.96,lon:-36.98};
  assert.deepEqual(patchCenter(center),{x:17160,y:17280});
  const p=location({lat:0,lon:0});close(p.x,21597);close(p.y,10799);
  const a={lat:15,lon:179.99},b={lat:15.01,lon:-179.99},d=local(a,b);
  close(d.x,2222.4);close(d.z,-1111.2);
  close(world(a,d.x,d.z).lon,b.lon);close(world(a,d.x,d.z).lat,b.lat);
  assert.deepEqual([115,0,-10,-50,-100].map(terrainHeight),[115,0,-40,-100,-200]);
  const data=new Int16Array(width*width);
  const middle=(width*width-1)/2;
  data[middle]=40;data[middle+1]=20;
  const patch=new Elevation(p,data);
  close(patch.sample(world({lat:0,lon:0},spacing/2,0)),30);
  assert.equal(patch.sample(center),undefined);
});

test("terrain blocks handle overlapping runs, bad offsets, truncation and output limits",async()=>{
  const bytes=Buffer.from([0x12,65,1,0,0x50,66,67,68,69,70,12,0,0,0]);
  assert.equal((await expandDEM(bytes,12)).toString(),"AAAAAAABCDEF");
  for(const [index,value] of [[2,0],[2,2],[0,0x1f],[4,0x60],[10,0]]) {
    const bad=Buffer.from(bytes);bad[index]=value;
    await assert.rejects(expandDEM(bad,12));
  }
  await assert.rejects(expandDEM(bytes));
});

test("adjacent terrain requests reuse tiles and stitch a date-line crossing in order",async()=>{
  const calls:string[]=[];
  const reader=new TerrainReader("",async(_,key)=>{
    calls.push(key);
    const b=Buffer.alloc(2400*2400*2);
    b.fill(key==="y5x18"?1:2);return b;
  });
  const point={x:0,y:10800};
  const [a,b]=await Promise.all([reader.patch(point),reader.patch(point)]);
  assert.deepEqual(calls,["y5x18","y5x01"]);
  assert.equal(a.heights,b.heights);
  const row=Buffer.from(a.heights,"base64");
  assert.equal(row.length,2*width*width);
  assert.equal(row[191],1);assert.equal(row[192],2);
  const [height]=await reader.heights([{lat:0,lon:-180+2.5/120}]);
  close(height,(257+514)/2);
  assert.deepEqual(calls,["y5x18","y5x01"]);
  const detail=Buffer.from(await reader.detail({...point,step:1}),"base64");
  assert.equal(detail.length,600*600);
  assert.ok(detail[299]<detail[300]);
  assert.equal(await reader.detail({...point,step:0}),undefined);
  assert.equal(await reader.patch({x:1,y:0}),undefined);
  assert.equal(await reader.patch({x:-24,y:0}),undefined);
});
