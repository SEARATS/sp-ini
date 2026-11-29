import {Box2, LoadingManager, Mesh, Vector2, Vector3} from "three";
import {PNG} from "pngjs";
import type {EntityScene} from "./entity-model";
import {assembledEntity} from "./entity-viewer";
import {FlightNetwork} from "./flight-traffic";
import {imageMarkdown} from "./materials";

interface Face {a:Vector3;b:Vector3;c:Vector3;color:number;layer:number;wire:boolean}

function segment(image:PNG,a:Vector3,b:Vector3,color:number) {
  const steps=Math.max(1,Math.ceil(Math.max(Math.abs(b.x-a.x),Math.abs(b.y-a.y))));
  for (let i=0;i<=steps;i++) {
    const x=Math.round(a.x+(b.x-a.x)*i/steps),y=Math.round(a.y+(b.y-a.y)*i/steps);
    if (x>=0 && y>=0 && x<image.width && y<image.height) image.data.writeUInt32BE(color,(y*image.width+x)*4);
  }
}

// Orthographic projection of the same transformed surfaces and deck widgets as the 3D viewer.
export function sectionImage(scene:EntityScene,id:string) {
  const view=assembledEntity(scene,new LoadingManager()), bounds=new Box2(), focus=new Box2(), faces:Face[]=[];
  const widget="object:"+id, lift=scene.elevators?.find(e=>e.name.toLowerCase()===id);
  const related=scene.flightDeck && new FlightNetwork(scene.flightDeck,scene.objects ?? [],scene).related(widget);
  const flight=!!scene.objects, all=id==="colliders", v=new Vector3(), xy=new Vector2();
  view.model.updateMatrixWorld(true);
  view.model.traverse(node=>{
    if (!(node instanceof Mesh) || !node.visible || node.userData.platformOverlay) return;
    const part=node.userData.partId,selected=part===id || part===widget || (lift?.part && part===lift.part);
    const deckWidget=flight && node.userData.widget && (node.userData.deckPoint || node.userData.routeKind==="taxiPaths");
    const collider=all && view.surfaces.has(part);
    if (all ? !collider : part!=="models" && !selected && !deckWidget) return;
    const layer=selected ? 3 : collider || related?.has(part) ? 2 : deckWidget ? 1 : 0;
    const tint=selected ? 0x45cafa : collider ? node.material.color.getHex() : deckWidget ? (layer===2 ? 0x64a9fa : 0x4865a3) : 0x788491;
    const attr=node.geometry.getAttribute("position"),indices=node.geometry.index;
    const points=Array.from({length:attr.count},(_,i)=>{
      v.fromBufferAttribute(attr,i).applyMatrix4(node.matrixWorld);
      const p=flight ? new Vector3(v.z,-v.x,v.y) :
        new Vector3(v.z*.89-v.x*.45,-v.y*.87+(v.x*.89+v.z*.45)*.49,(v.x*.89+v.z*.45)*.87+v.y*.49);
      xy.set(p.x,p.y);bounds.expandByPoint(xy);if (selected) focus.expandByPoint(xy);
      return p;
    });
    for (let i=0;i+2<(indices?.count ?? attr.count);i+=3) {
      const [a,b,c]=[i,i+1,i+2].map(j=>points[indices ? indices.getX(j) : j]);
      const ux=b.x-a.x,uy=b.y-a.y,uz=b.z-a.z,vx=c.x-a.x,vy=c.y-a.y,vz=c.z-a.z;
      const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
      const light=layer ? 1 : .46+.54*Math.abs((-.25*nx-.65*ny+.72*nz)/(Math.hypot(nx,ny,nz)||1));
      const color=((Math.round((tint>>16)*light)<<16)+(Math.round(((tint>>8)&255)*light)<<8)+Math.round((tint&255)*light))*256+255;
      faces.push({a,b,c,color,layer,wire:collider});
    }
  });
  if (!faces.length || (!all && !flight && focus.isEmpty())) return;
  const width=460,height=192,image=new PNG({width,height}), size=bounds.getSize(new Vector2()),center=bounds.getCenter(new Vector2());
  if (all) for (let i=0;i<width*height;i++) image.data.writeUInt32BE(0x22262cff,i*4);
  const scale=Math.min((width-22)/(size.x||1e-8),(height-22)/(size.y||1e-8));
  const project=(p:Vector3)=>new Vector3(width/2+(p.x-center.x)*scale,height/2+(p.y-center.y)*scale,p.z);
  const depth=new Float64Array(width*height).fill(-Infinity),layers=new Int8Array(width*height).fill(-1);
  for (const face of faces.sort((a,b)=>a.layer-b.layer)) {
    const [a,b,c]=[face.a,face.b,face.c].map(project);
    if (face.wire) {segment(image,a,b,face.color);segment(image,b,c,face.color);segment(image,c,a,face.color);continue;}
    const det=(b.y-c.y)*(a.x-c.x)+(c.x-b.x)*(a.y-c.y);
    if (!det) continue;
    for(let y=Math.ceil(Math.min(a.y,b.y,c.y));y<=Math.max(a.y,b.y,c.y);y++) {
      for(let x=Math.ceil(Math.min(a.x,b.x,c.x));x<=Math.max(a.x,b.x,c.x);x++) {
        const u=((b.y-c.y)*(x-c.x)+(c.x-b.x)*(y-c.y))/det;
        const w=((c.y-a.y)*(x-c.x)+(a.x-c.x)*(y-c.y))/det,t=1-u-w;
        if(Math.min(u,w,t)<0) continue;
        const at=y*width+x,z=u*a.z+w*b.z+t*c.z;
        if(face.layer===layers[at] && z<depth[at]) continue;
        layers[at]=face.layer;depth[at]=z;image.data.writeUInt32BE(face.color,4*at);
      }
    }
    if (face.layer && flight) segment(image,a,b,face.color);
  }
  if (!focus.isEmpty() && id!=="models") {
    const mid=focus.getCenter(new Vector2()),p=project(new Vector3(mid.x,mid.y,0));
    if (focus.getSize(new Vector2()).length()*scale<22) for(let i=0;i<32;i++) {
      const rim=(angle:number)=>new Vector3(p.x+10*Math.cos(angle),p.y+10*Math.sin(angle),0);
      segment(image,rim(i*Math.PI/16),rim((i+1)*Math.PI/16),0x45cafaff);
    }
  }
  return imageMarkdown(flight ? "Flight deck plan" : all ? "Collider layout" : "Mesh placement on the unit",image,26000);
}
