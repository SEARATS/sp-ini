import {Box2, Box3, Color, LoadingManager, Matrix4, Mesh, Vector2, Vector3} from "three";
import {PNG} from "pngjs";
import {visibleRoutePoints,type EntityScene} from "./entity-model";
import {assembledEntity} from "./entity-viewer";
import {FlightNetwork} from "./flight-traffic";
import {imageMarkdown} from "./materials";
import {objectColor,previewColors,selectedWidgetColor} from "./preview-colors";
import {flightSection,type SectionTargets} from "./section-targets";
import {emitterWidgetMarks,type WidgetMark} from "./particle-preview";

interface Face {a:Vector3;b:Vector3;c:Vector3;color:number;layer:number;wire:boolean;uv?:Float32Array;map?:Pick<PNG,"width"|"height"|"data">;light?:number}
const width=238, height=154;
const cyan=0x45cafa;

export function hoverCamera(offset:Vector3,plan:boolean) {
  if (plan) return {right:new Vector3(0,0,1),down:new Vector3(-1,0,0),eye:new Vector3(0,1,0)};
  const eye=new Vector3(offset.x<0 ? -1 : 1,0.85,offset.z<0 ? -1 : 1).normalize();
  const right=new Vector3(eye.z,0,-eye.x).normalize();
  return {right,down:new Vector3().crossVectors(right,eye),eye};
}

// Clip before sampling. A long hull edge may span many viewport widths in a close-up.
function segment(image:PNG,a:Vector3,b:Vector3,color:number) {
  const {width,height}=image;
  const dx=b.x-a.x,dy=b.y-a.y;
  let start=0,end=1;
  for (const [p,q] of [[-dx,a.x],[dx,width-1-a.x],[-dy,a.y],[dy,height-1-a.y]]) {
    if (!p) { if (q<0) return; continue; }
    if (p<0) start=Math.max(start,q/p);
    else end=Math.min(end,q/p);
    if (start>end) return;
  }
  const steps=Math.max(1,Math.ceil((end-start)*Math.max(Math.abs(dx),Math.abs(dy))));
  for (let i=0;i<=steps;i++) {
    const t=start+(end-start)*i/steps,x=Math.round(a.x+dx*t),y=Math.round(a.y+dy*t);
    image.data.writeUInt32BE(color,(y*width+x)*4);
  }
}

function rasterTarget(resolution=1) {
  const image=new PNG({width:width*resolution,height:height*resolution});
  const size=image.width*image.height;
  return {image,depth:new Float64Array(size).fill(-Infinity),layers:new Int8Array(size).fill(-1)};
}

function render(faces:Face[],center:Vector2,scale:number,path:Vector3[],marks:WidgetMark[],ring?:{center:Vector2;radius:number},target=rasterTarget()) {
  const {image,depth,layers}=target;
  const {width,height}=image;
  const project=(p:Vector3)=>new Vector3(width/2+(p.x-center.x)*scale,height/2+(p.y-center.y)*scale,p.z);
  for (const face of faces) {
    const a=project(face.a),b=project(face.b),c=project(face.c);
    if (face.wire) {segment(image,a,b,face.color);segment(image,b,c,face.color);segment(image,c,a,face.color);continue;}
    const det=(b.y-c.y)*(a.x-c.x)+(c.x-b.x)*(a.y-c.y);
    if (!det) continue;
    const xmax=Math.min(width-1,Math.max(a.x,b.x,c.x)),ymax=Math.min(height-1,Math.max(a.y,b.y,c.y));
    for (let y=Math.max(0,Math.ceil(Math.min(a.y,b.y,c.y)));y<=ymax;y++) {
      for (let x=Math.max(0,Math.ceil(Math.min(a.x,b.x,c.x)));x<=xmax;x++) {
        const u=((b.y-c.y)*(x-c.x)+(c.x-b.x)*(y-c.y))/det;
        const w=((c.y-a.y)*(x-c.x)+(a.x-c.x)*(y-c.y))/det,t=1-u-w;
        if (Math.min(u,w,t)<0) continue;
        const at=y*width+x,z=u*a.z+w*b.z+t*c.z;
        if (face.layer===layers[at] && z<depth[at]) continue;
        let color=face.color;
        if (face.map) {
          const uv=face.uv,map=face.map,tx=u*uv[0]+w*uv[2]+t*uv[4],ty=u*uv[1]+w*uv[3]+t*uv[5];
          const x=Math.min(map.width-1,Math.floor((tx-Math.floor(tx))*map.width));
          const y=map.height-1-Math.min(map.height-1,Math.floor((ty-Math.floor(ty))*map.height));
          const i=4*(y*map.width+x),alpha=map.data[i+3];
          if (alpha<16) continue;
          color=(((Math.round(map.data[i]*face.light)*256+Math.round(map.data[i+1]*face.light))*256+
            Math.round(map.data[i+2]*face.light))*256)+alpha;
        }
        layers[at]=face.layer;depth[at]=z;image.data.writeUInt32BE(color,4*at);
      }
    }
  }
  const screenPath=path.map(project);
  for (const mark of marks) {
    const a=project(mark.a),color=mark.color*256+255;
    if (mark.b) segment(image,a,project(mark.b),color);
    else segment(image,new Vector3(a.x-1,a.y,a.z),new Vector3(a.x+1,a.y,a.z),color);
  }
  const yellow=selectedWidgetColor*256+255;
  for (let i=1;i<screenPath.length;i++) segment(image,screenPath[i-1],screenPath[i],yellow);
  for (const p of screenPath.slice(1,-1)) {
    for (let dy=-3;dy<=3;dy++) {
      const dx=3-Math.abs(dy);
      segment(image,new Vector3(p.x-dx,p.y+dy),new Vector3(p.x+dx,p.y+dy),yellow);
    }
  }
  if (ring) {
    const mid=project(new Vector3(ring.center.x,ring.center.y,0)),r=ring.radius;
    const rim=(n:number)=>new Vector3(mid.x+r*Math.cos(n*Math.PI/20),mid.y+r*Math.sin(n*Math.PI/20),0);
    for (let i=0;i<40;i++) segment(image,rim(i),rim(i+1),0x45cafaff);
  }
  return image;
}

export interface ThumbnailSurface {positions:Float32Array;uvs?:Float32Array;world?:Matrix4;paint?:{
  maps:Pick<PNG,"width"|"height"|"data">[];groups?:{start:number;count:number;slot:number}[]
}}

export function meshLibraryThumbnail(surfaces:ThumbnailSurface[],resolution:1|2=1) {
  const eye=new Vector3(1,.63,.88).normalize();
  const right=new Vector3(eye.z,0,-eye.x).normalize();
  const camera={eye,right,down:new Vector3().crossVectors(right,eye)};
  const bounds=new Box2(),faces:Face[]=[];
  const point=new Vector3(),xy=new Vector2(),edge=new Vector3(),normal=new Vector3();
  for (const {positions,world} of surfaces) for (let i=0;i+2<positions.length;i+=3) {
    point.fromArray(positions,i);
    if (world) point.applyMatrix4(world);
    bounds.expandByPoint(xy.set(point.dot(camera.right),point.dot(camera.down)));
  }
  if (bounds.isEmpty()) return;
  const center=bounds.getCenter(new Vector2()),target=rasterTarget(resolution);
  const scale=resolution*Math.min((width-23)/Math.max(1e-9,bounds.max.x-bounds.min.x),(height-22)/Math.max(1e-9,bounds.max.y-bounds.min.y));
  function flush() {
    render(faces,center,scale,[],[],undefined,target);
    faces.length=0;
  }
  const solidUV = new Float32Array(6);
  for (const {positions,uvs,world,paint} of surfaces) {
    const projected=(offset:number)=>{
      point.fromArray(positions,offset);
      if (world) point.applyMatrix4(world);
      return new Vector3(point.dot(camera.right),point.dot(camera.down),point.dot(camera.eye));
    };
    let group=0;
    for (let i=0;i+8<positions.length;i+=9) {
      const a=projected(i),b=projected(i+3),c=projected(i+6);
      normal.subVectors(b,a).cross(edge.subVectors(c,a)).normalize();
      if (!Number.isFinite(normal.z) || normal.lengthSq()===0) continue;
      if (normal.z<0) normal.negate();
      const light=Math.max(0,normal.dot(thumbnailLight));
      const shade=(Math.round(94+143*light)<<16)+(Math.round(111+119*light)<<8)+Math.round(119+95*light);
      while (paint?.groups?.[group+1]?.start<=i/3) group++;
      const texture=paint?.maps[paint.groups?.[group]?.slot ?? 0];
      const uv=texture && (texture.width===1 && texture.height===1 ? solidUV : uvs?.length>=i/3*2+6 ? uvs.subarray(i/3*2,i/3*2+6) : undefined);
      faces.push({a,b,c,color:shade*256+255,wire:false,layer:1,map:uv && texture,light:.73+.27*light,uv});
      if (faces.length>=4096) flush();
    }
  }
  flush();
  // Lift shadows on dark paint without changing the source material or
  // the exposure of the INI hover renderer.
  const pixels=target.image.data;
  for (let i=0;i<pixels.length;i+=4) if (pixels[i+3]) {
    for (let c=i;c<i+3;c++) pixels[c]=thumbnailTone[pixels[c]];
  }
  return target.image;
}
const thumbnailTone=Uint8Array.from({length:256},(_,v)=>Math.round(255*(v/255)**.77));
const thumbnailLight=new Vector3(-.32,-.72,.62).normalize();

export function sectionImage(scene:EntityScene,{id,roles}:SectionTargets) {
  const view=assembledEntity(scene,new LoadingManager()), flight=flightSection.test(id), all=id==="colliders";
  const lift=scene.elevators?.find(e=>e.name.toLowerCase()===id);
  const related=scene.flightDeck && new FlightNetwork(scene.flightDeck,scene.objects ?? [],scene).related("object:"+id);
  const system=scene.objects?.find(o=>o.id==="object:"+id);
  const primaryRole=system && objectColor(system.group);
  const color=new Color();
  const meshes: {node:Mesh;layer:number;tint:number;wire:boolean;primary:boolean}[]=[];
  const target=new Box3(), origin=new Vector3();
  const marks=(scene.particles ?? []).flatMap(emitterWidgetMarks);
  for (const {a,b} of marks) {target.expandByPoint(a);if (b) target.expandByPoint(b);}
  view.model.updateMatrixWorld(true);
  view.nodes.get("models")?.getWorldPosition(origin);
  // Prefer the rendered mount to the generic system marker at its pivot.
  const mounted=new Set(scene.objects?.filter(o=>o.anchor && o.anchor!=="models" && roles.has(o.anchor) &&
    view.nodes.get(o.anchor)?.children.some(c=>c instanceof Mesh)).map(o=>o.id));
  view.model.traverse(node=>{
    if (!(node instanceof Mesh) || !node.visible || node.userData.platformOverlay) return;
    const part=node.userData.partId,collider=view.surfaces.has(part);
    if (all && !collider || !flight && mounted.has(part)) return;
    const role=part===lift?.part ? "selected" : roles.get(part);
    const deck=flight && node.userData.widget && (node.userData.deckPoint || node.userData.routeKind==="taxiPaths");
    if (!all && !role && part!=="models" && !deck) return;
    const primary=role==="selected", linked=related?.has(part) || (id==="flightdeck" && deck);
    const layer=primary ? 3 : (role || all || linked) ? 2 : 0;
    const meshRole=node.userData.meshRole ?? (primary ? primaryRole : role);
    const tint=primary && flight && node.userData.widget ? selectedWidgetColor : collider || node.userData.widget ? node.material.color.getHex() :
      meshRole ? color.set(previewColors[meshRole]).getHex() : primary ? cyan : 0x94a1ad;
    meshes.push({node,layer,tint,wire:collider,primary});
    if (primary) {
      const g=node.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      target.union(g.boundingBox.clone().applyMatrix4(node.matrixWorld));
    }
  });
  if (!meshes.length || (!all && id!=="flightdeck" && target.isEmpty())) return;
  const offset=target.isEmpty() ? new Vector3() : target.getCenter(new Vector3()).sub(origin);
  const camera=hoverCamera(offset,flight),bounds=new Box2(),focus=new Box2(),faces:Face[]=[];
  function projectMark(p:Vector3) {
    const x=p.dot(camera.right),y=p.dot(camera.down),xy=new Vector2(x,y);
    focus.expandByPoint(xy);bounds.expandByPoint(xy);
    return new Vector3(x,y,p.dot(camera.eye));
  }
  const projectedMarks=marks.map(({a,b,color})=>({a:projectMark(a),b:b && projectMark(b),color}));
  const v=new Vector3(),xy=new Vector2(),u=new Vector3(),normal=new Vector3();
  for (const {node,layer,tint,wire,primary} of meshes) {
    const attr=node.geometry.getAttribute("position"),indices=node.geometry.index;
    const points=Array.from({length:attr.count},(_,i)=>{
      v.fromBufferAttribute(attr,i).applyMatrix4(node.matrixWorld);
      const p=new Vector3(v.dot(camera.right),v.dot(camera.down),v.dot(camera.eye));
      xy.set(p.x,p.y);bounds.expandByPoint(xy);if (primary) focus.expandByPoint(xy);
      return p;
    });
    for (let i=0;i+2<(indices?.count ?? attr.count);i+=3) {
      const [a,b,c]=[i,i+1,i+2].map(j=>points[indices ? indices.getX(j) : j]);
      normal.subVectors(b,a).cross(u.subVectors(c,a)).normalize();
      const light=wire || node.userData.widget ? 1 : .55+.45*Math.abs(-.25*normal.x-.65*normal.y+.72*normal.z);
      const rgb=(Math.round((tint>>16)*light)<<16)+(Math.round(((tint>>8)&255)*light)<<8)+Math.round((tint&255)*light);
      faces.push({a,b,c,layer,wire,color:rgb*256+(layer ? 255 : 95)});
    }
  }
  if (!faces.length) return;
  faces.sort((a,b)=>a.layer-b.layer || Number(a.wire)-Number(b.wire));
  const fit=(b:Box2)=>Math.min((width-24)/Math.max(b.max.x-b.min.x,1e-9),(height-24)/Math.max(b.max.y-b.min.y,1e-9));
  const scale=fit(bounds),center=bounds.getCenter(new Vector2());
  const aggregate=focus.isEmpty() || id==="models",mid=aggregate ? center : focus.getCenter(new Vector2());
  const zoom=aggregate ? scale*2 : Math.max(scale,Math.min(scale*32,fit(focus)*0.82));
  const radius=focus.isEmpty() ? 0 : Math.max(8,focus.getSize(new Vector2()).length()*scale/2+2);
  const anchor=view.nodes.get(system?.anchor);
  const path=system?.route?.from && system.route.to && anchor ? visibleRoutePoints(system.route).map(([x,y,z])=>{
    const p=anchor.localToWorld(new Vector3(-x,y,z));
    return new Vector3(p.dot(camera.right),p.dot(camera.down),p.dot(camera.eye));
  }) : [];
  const overview=render(faces,center,scale,path,projectedMarks,!aggregate && radius<height/2 ? {center:mid,radius} : undefined);
  const detail=render(faces,mid,zoom,path,projectedMarks);
  const placement=flight ? "Deck plan" : all ? "Collider layout" : "Placement";
  return "| "+placement+" | Close-up |\n| --- | --- |\n| "+imageMarkdown(placement,overview,14000,true)+" | "+imageMarkdown("Close-up",detail,14000,true)+" |";
}
