import {test} from "node:test";
import assert from "node:assert/strict";
import {ChartProjection} from "../src/scenario-projection";
import {unwrapRing} from "../src/scenario-geography";
import {wrap,type Point} from "../src/scenario";

const close=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-6,a+" != "+b);
function same(a:Point,b:Point) {
  close(a.lat,b.lat);close(wrap(a.lon-b.lon),0);
}

test("flat and globe coordinates agree with the coast projection across the date line",()=>{
  const chart=new ChartProjection(undefined,1000,700);
  chart.center={lat:-54,lon:179};
  for(const zoom of [4,.25,chart.minimumZoom]) {
    chart.zoom=zoom;
    assert.equal(chart.globe,zoom!==4);
    for(const p of [{lat:-53,lon:-179},{lat:-54,lon:178},{lat:-55.32,lon:179.6}]) {
      const pixel=chart.project(p),xy=chart.projection([p.lon,p.lat]);
      assert.equal(pixel.hidden,false);
      close(pixel.x,xy[0]);close(pixel.y,xy[1]);
      same(chart.inverse(pixel.x,pixel.y),p);
      for(const heading of [0,45,90,180,270,359]){
        const angle=chart.bearing(p,heading)*Math.PI/180;
        assert.equal(chart.headingFromDrag(p,80*Math.sin(angle),-80*Math.cos(angle)),heading);
      }
    }
  }
});

test("the back hemisphere cannot be picked and the sky has no coordinates",()=>{
  const chart=new ChartProjection(undefined,900,640);
  chart.zoom=chart.minimumZoom;
  for(const center of [{lat:65,lon:12},{lat:89.999,lon:145},{lat:-74,lon:180}]) {
    chart.center=center;
    same(chart.inverse(450,320),center);
    assert.ok(chart.project({lat:-center.lat,lon:wrap(center.lon+180)}).hidden);
    assert.equal(chart.inverse(0,0),undefined);
    const east=chart.inverse(450+chart.radius,320);
    close(east.lat,0);
    close(wrap(east.lon-center.lon),90);
  }
  chart.pan({lat:5,lon:179},-90,0);
  assert.ok(chart.center.lon<0);
});

test("wheel zoom keeps a location under the pointer through both transitions",()=>{
  const chart=new ChartProjection(undefined,1000,700);
  chart.center={lat:-54,lon:-36};chart.zoom=1;
  const target=chart.inverse(610,300);
  for(const factor of [.8,.5,.8,.5,2,2,2,2]) {
    chart.zoomAt(factor,610,300);
    same(chart.inverse(610,300),target);
  }
  chart.zoomAt(.0001,500,350);
  close(chart.zoom,chart.minimumZoom);
  assert.ok(chart.globe);
  const before=chart.center;
  chart.zoomAt(1.05,0,0);
  same(chart.center,before);
});

test("Pacific islands unwrap locally and polar caps close through the pole",()=>{
  const island=unwrapRing([[179,-17],[-179,-17],[-179,-16],[179,-16],[179,-17]]);
  assert.ok(!island.polar);
  assert.deepEqual(island.points.map(p=>p[0]),[179,181,181,179,179]);
  const antarctica=unwrapRing([[-180,-84],[-80,-66],[0,-75],[80,-68],[180,-84],[-180,-84]]);
  assert.ok(antarctica.polar);
  for(const ring of [island,antarctica]) {
    for(let i=1;i<ring.points.length;i++)assert.ok(Math.abs(ring.points[i][0]-ring.points[i-1][0])<=180);
  }
});
