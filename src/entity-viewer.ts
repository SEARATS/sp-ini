import { visibleRoutePoints } from "./entity-model";
import {previewSize} from "./preview-display";
import { Box3, BoxGeometry, BufferAttribute, BufferGeometry, ConeGeometry, DoubleSide, EdgesGeometry, Float32BufferAttribute, Group, Line, LineBasicMaterial, LineLoop, LineSegments, MathUtils, Mesh, MeshBasicMaterial, MeshPhongMaterial, OctahedronGeometry, PlaneGeometry, Quaternion, RepeatWrapping, ShapeUtils, Sphere, SRGBColorSpace, TextureLoader, Vector2, Vector3, type LoadingManager } from "three";
import { deckPointSection, type EntityElevator, type HangarDoors, type EntityObject, type EntityPart, type EntityScene, type EntitySpin, type Vector } from "./entity-model";
import { sampleElevatorClip, timedElevatorClip, type ElevatorMotion } from "./elevator-motion";
import type { OutlineNode } from "./model-outline";
import { deckPointColor, deckZoneColors, flightPathColor, objectColor, previewColors, type PreviewColor } from "./preview-colors";

function floats(encoded: string) {
  return new Float32Array(Uint8Array.from(atob(encoded), char=>char.charCodeAt(0)).buffer);
}

export function transform(node:Pick<Group,"position"|"rotation">, position:Vector, rotation:Vector) {
  const [x,y,z]=position, [rx,ry,rz]=rotation.map(MathUtils.degToRad);
  node.position.set(-x,y,z);
  node.rotation.set(rx,-ry,-rz,"YXZ");
}

function sampleModelTrack(node:Group,steps:EntityElevator["raise"],time:number) {
  sampleElevatorClip(node.position,node.quaternion,steps,time);
  node.position.x *= -1;
  node.quaternion.y *= -1;
  node.quaternion.z *= -1;
}

export function poseDoors(nodes:Map<string,Group>,doors:HangarDoors,motion:"open"|"close",time:number) {
  poseTracks(nodes,doors[motion],time);
}

export function poseTracks(nodes:Map<string,Group>,tracks:HangarDoors["open"],time:number) {
  // Tracks share a clock. Shorter sequences hold their final local pose.
  for (const track of tracks) {
    const node=nodes.get(track.part);
    if (node) sampleModelTrack(node,track.steps,time);
  }
}

export function elevatorClips(lift:EntityElevator) {
  return [lift.raise,lift.lower].filter(timedElevatorClip);
}
export function poseElevator(view:ReturnType<typeof assembledEntity>, part:EntityPart, lift:EntityElevator, selection:string) {
  const node=view.nodes.get(part.id);
  const platform=view.platforms.get(part.id);
  if (platform) {
    const style=platform.fill.userData.renderMode;
    platform.outline.visible=style ? style==="colored" : !!selection;
    platform.fill.visible=style ? style==="colored" : selection==="animate";
  }
  const [motion,index]=selection.split("/");
  const steps=motion==="raise" || motion==="lower" ? lift[motion] : [];
  const pose=steps[Number(index)] ?? part;
  transform(node,pose.position,pose.rotation);
  if (selection!=="animate") return;
  const clips=elevatorClips(lift), duration=clips.reduce((sum,clip)=>sum+clip.at(-1).time,0);
  if (!duration) return;
  return (elapsed:number, motion?:ElevatorMotion)=>{
    let time=motion ? elapsed : elapsed % duration;
    let clip=motion ? lift[motion] : clips[0];
    if (!motion && clips.length>1 && time>=clip.at(-1).time) {
      time-=clip.at(-1).time;
      clip=clips[1];
    }
    sampleModelTrack(node,clip,time);
  };
}

export function entityGeometry(data: EntityScene["geometry"][number]) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position",new BufferAttribute(floats(data.positions),3));
  geometry.setAttribute("uv",new BufferAttribute(floats(data.uvs),2));
  if (data.normals) geometry.setAttribute("normal",new BufferAttribute(floats(data.normals),3));
  else geometry.computeVertexNormals();
  return geometry;
}

// The game adds a damped angular step once per rendered frame. Sample its recurrence
// at 60 Hz and full ahead so scrubbing or drawing on a faster display preserves the pose.
function shaftDegrees(seconds:number) {
  const hz=60, damping=0.7**(3/hz), steadyStep=(10/hz)*damping/(1-damping);
  const frame=seconds*hz, wholeFrames=Math.floor(frame), decay=damping**wholeFrames;
  const accumulated=steadyStep*(wholeFrames-damping*(1-decay)/(1-damping));
  const nextStep=steadyStep*(1-decay*damping);
  return accumulated+(frame-wholeFrames)*nextStep;
}

/** Bind after applying the INI pose. Reflecting Unity's X flips rotation about Y and Z. */
export function bindEntitySpins(nodes:Map<string,Group>, spins:EntitySpin[] = []) {
  const axes = {x:new Vector3(1,0,0),y:new Vector3(0,-1,0),z:new Vector3(0,0,-1)};
  const tracks = spins.flatMap(spin=>{
    const node = nodes.get(spin.part);
    return node ? [{node,rest:node.quaternion.clone(),spin}] : [];
  });
  const turn = new Quaternion();
  if (tracks.length) return (seconds:number)=>{
    let shaftAngle:number;
    for (const {node,rest,spin} of tracks) {
      let degrees:number;
      if ("shaft" in spin) {
        shaftAngle ??= shaftDegrees(seconds);
        degrees=spin.shaft*shaftAngle;
      } else if ("aircraftProp" in spin) {
        // StartEnginesOnFlightDeck swaps the meshes halfway through its 30-second startup.
        if (spin.aircraftProp==="flight") {node.visible=seconds>15;continue;}
        node.visible=seconds<=15 || spin.inFlight;
        degrees=spin.direction*(2500/60)*Math.min(seconds,15)**2;
      } else degrees=seconds*spin.rpm*6;
      turn.setFromAxisAngle(axes["shaft" in spin ? "z" : spin.axis],MathUtils.degToRad(degrees%360));
      node.quaternion.copy(rest).multiply(turn);
    }
  };
}

// Give each taxi segment a narrow, pickable surface in the deck plane.
function taxiGeometry(points:Vector[], width:number, markWaypoints:boolean) {
  const geometry = new BufferGeometry(), vertices:number[] = [], indices:number[] = [];
  const [x,y,z] = points[0];
  for (let i=1;i<points.length;i++) {
    const a = points[i-1], b = points[i];
    const dx = a[0]-b[0], dz = b[2]-a[2], length = Math.hypot(dx,dz);
    function ribbon(sideX:number,sideZ:number) {
      const start = vertices.length/3;
      for (const p of [a,b]) for (const sign of [-1,1])
        vertices.push(x-p[0]+sign*sideX,p[1]-y,p[2]-z+sign*sideZ);
      indices.push(start,start+1,start+2,start+1,start+3,start+2);
    }
    if (length>1e-9) ribbon(dz/length*width/2,-dx/length*width/2);
    else if (a[1]!==b[1]) {
      // A vertical ride needs width in both side views.
      ribbon(width/2,0);
      ribbon(0,width/2);
    }
  }
  if (markWaypoints) for (const [px,py,pz] of points.slice(1,-1)) {
    const start=vertices.length/3, r=width*2;
    for (const [dx,dz] of [[-r,0],[0,r],[r,0],[0,-r]]) vertices.push(x-px+dx,py-y,pz-z+dz);
    indices.push(start,start+1,start+2,start,start+2,start+3);
  }
  geometry.setAttribute("position",new Float32BufferAttribute(vertices,3));
  geometry.setIndex(indices);
  return geometry;
}

// The triangle points forward (+Z) from the edge of the square.
function deckMarker(heading:number | undefined) {
  if (heading===undefined) return new PlaneGeometry(1.7,1.7).rotateX(-Math.PI/2);
  const geometry=new BufferGeometry();
  geometry.setAttribute("position",new Float32BufferAttribute([
    -0.85,0,-0.85, -0.85,0,0.85, 0.85,0,0.85, 0.85,0,-0.85,
    -0.32,0,0.85, 0,0,2.15, 0.32,0,0.85
  ],3));
  geometry.setIndex([0,1,2,0,2,3,4,5,6]);
  return geometry;
}

function routeGeometry(route:EntityObject["route"],width:number) {
  const {kind}=route, points=visibleRoutePoints(route);
  if (points.length===1) return new PlaneGeometry(width*4,width*4).rotateX(-Math.PI/2);
  if (kind==="taxiPaths") return taxiGeometry(points,width,!!(route.from && route.to));
  const [x,y,z] = points[0];
  return new BufferGeometry().setFromPoints(points.map(p=>new Vector3(x-p[0],p[1]-y,p[2]-z)));
}

export function entityBounds(model:Group, includeAir = false) {
  const box = new Box3(), markers = new Box3(), routes = new Box3();
  model.updateMatrixWorld(true);
  model.traverse(node=>{
    if (!(node instanceof Mesh || node instanceof Line)) return;
    if (node.userData.routeKind==="airPaths") {
      if (includeAir && node.layers.mask) routes.expandByObject(node);
    } else if (node.userData.widget) markers.expandByObject(node);
    else box.expandByObject(node);
  });
  // A remote dummy mount is a valid location, but its offset doesn't describe the size of the ship.
  if (box.isEmpty()) box.copy(markers);
  return box.union(routes).getBoundingSphere(new Sphere());
}

const decoding = new WeakMap<ReturnType<TextureLoader["load"]>,Promise<boolean>>();
export async function waitForTextures(textures:ReturnType<TextureLoader["load"]>[]) {
  await Promise.all(textures.map(texture=>decoding.get(texture)));
}

export function entityTexture(loader:TextureLoader, data:EntityScene["textures"][number]) {
  let finish:(ok:boolean)=>void;
  const ready=new Promise<boolean>(resolve=>{finish=resolve;});
  const texture = loader.load("data:image/png;base64,"+data.png,()=>finish(true),undefined,()=>finish(false));
  decoding.set(texture,ready);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  return texture;
}

export function applyEntityTexture(material:MeshPhongMaterial, texture:ReturnType<typeof entityTexture>,
    data:EntityScene["textures"][number]) {
  const apply=(ok:boolean)=>{
    if (material.userData.pendingMap!==texture) return;
    delete material.userData.pendingMap;
    material.map=ok ? texture : null;
    material.color.set(material.userData.systemTint ?? material.userData.baseTint ?? (ok ? 0xffffff : 0xaaaaaa));
    material.userData.missingDiffuse=!ok;
    material.alphaTest=ok && data.alpha==="cutout" ? 0.5 : 0;
    material.transparent=ok && data.alpha==="blend";
    material.depthWrite=!material.transparent;
    material.needsUpdate=true;
  };
  material.userData.pendingMap=texture;
  if (texture.image) apply(true);
  else void decoding.get(texture)?.then(apply);
}

export function partNode(part:EntityPart) {
  const node = new Group();
  node.name = part.name;
  transform(node,part.position,part.rotation);
  node.scale.fromArray(part.scale);
  return node;
}

export function primitiveShape(part:EntityPart,node:Group,shapes:Map<number,BufferGeometry>) {
  if (!part.primitive) return;
  // The unit sphere has diameter 1. Tessellate from the scaled world diameter.
  const divisions=part.primitive==="box" ? 0 : MathUtils.clamp(Math.round(node.matrixWorld.getMaxScaleOnAxis()/0.05),1,4);
  if (!shapes.has(divisions)) shapes.set(divisions,divisions ? new OctahedronGeometry(0.5,divisions-1) : new BoxGeometry());
  return shapes.get(divisions);
}

export function assembledEntity(scene: EntityScene, manager: LoadingManager, meshes = scene.geometry.map(entityGeometry),
    textures = scene.textures.map(t=>entityTexture(new TextureLoader(manager),t))) {
  const model = new Group();
  const tree = (name: string): OutlineNode => ({name, tree:true, children:[], parts:[]});
  const meshTree = tree("Meshes"), colliderTree = tree("Colliders"), objectTree = tree("Objects");
  const byId = new Map(scene.parts.map(part=>[part.id,part]));
  const nodes = new Map<string,Group>(), rows = new Map<string,OutlineNode>();
  const platformIds=new Set(scene.elevators?.map(lift=>lift.part));
  const platforms=new Map<string,{outline:LineSegments;fill:Mesh}>();
  const objectColliders = new Map<string,string[]>();
  const widgets = new Map<string,Mesh | Line>(), surfaces = new Map<string,Mesh<BufferGeometry,MeshBasicMaterial | MeshPhongMaterial>>();
  const objectGroups = new Map((scene.objects || []).map(obj=>[obj.name.toLowerCase(),obj.group]));
  function colliderColor(part: EntityPart): PreviewColor {
    const owners = part.referencedBy || [];
    const groups = owners.map(name=>objectGroups.get(name.toLowerCase()));
    if (groups.includes("Weapons")) return "weapon";
    if (part.hullCollider) return "hull";
    if (groups.includes("Magazines")) return "magazine";
    if (groups.includes("Sensors")) return "sensor";
    if (groups.includes("Flight deck")) return "flight";
    if (owners.length) return "object";
    const magazineName = /(?:^|[^a-z])mag(?:azine)?(?:$|[^a-z])/i;
    if ([part.name,part.meshName].some(name=>name && magazineName.test(name))) return "magazine";
    return "unassigned";
  }
  for (const part of scene.parts) {
    nodes.set(part.id,partNode(part));
    rows.set(part.id,{name:part.inactiveReason ? part.name+" (inactive)" : part.name,meshName:part.meshName,entityId:part.id,children:[],parts:[],
      colliderStyle:part.collider ? colliderColor(part) : undefined});
  }
  for (const part of scene.parts) {
    (nodes.get(part.parent) || model).add(nodes.get(part.id));
    const branch = part.collider ? colliderTree : meshTree;
    let parent = byId.get(part.parent);
    while (parent && parent.collider !== part.collider) parent = byId.get(parent.parent);
    (rows.get(parent?.id) || branch).children.push(rows.get(part.id));
  }
  model.updateMatrixWorld(true);
  const shapes = new Map<number,BufferGeometry>();
  for (const part of scene.parts) {
    const node = nodes.get(part.id);
    const shape = primitiveShape(part,node,shapes) ?? meshes[part.geometry];
    if (!shape) continue;
    const map = textures[part.texture];
    const surface = new Mesh(shape,part.collider
      ? new MeshBasicMaterial({color:previewColors[rows.get(part.id).colliderStyle]})
      : new MeshPhongMaterial({color:0xaaaaaa}));
    if (part.paint) surface.material.userData.baseTint=part.paint.color;
    if (map && surface.material instanceof MeshPhongMaterial) applyEntityTexture(surface.material,map,scene.textures[part.texture]);
    if (part.missingDiffuse && !part.collider) surface.material.userData.missingDiffuse = true;
    for (const name of part.referencedBy || []) {
      const key = name.toLowerCase();
      if (!objectColliders.has(key)) objectColliders.set(key,[]);
      objectColliders.get(key).push(part.id);
    }
    surface.castShadow = !part.collider && part.castShadows !== false;
    surface.receiveShadow = !part.collider;
    surface.userData.elevatorSurface=platformIds.has(part.id);
    surface.name = part.name;
    surface.userData.partId = part.id;
    surface.userData.meshRole = part.meshRole;
    surface.userData.previewRole = rows.get(part.id).colliderStyle;
    if (part.collider) surfaces.set(part.id,surface);
    node.add(surface);
    if (platformIds.has(part.id)) {
      const outline=new LineSegments(new EdgesGeometry(shape),new LineBasicMaterial({color:previewColors.flight,depthTest:false,depthWrite:false}));
      const fill=new Mesh(shape,new MeshBasicMaterial({color:previewColors.flight,transparent:true,opacity:0.42,depthTest:false,depthWrite:false}));
      for (const overlay of [fill,outline]) {
        overlay.userData.partId=part.id;
        overlay.userData.platformOverlay=true;
        overlay.visible=false;
      }
      node.add(fill);
      node.add(outline);
      platforms.set(part.id,{outline,fill});
    }
    rows.get(part.id).parts.push({id:part.id,collider:part.collider});
  }
  const groups = new Map<string,OutlineNode>();
  for (const obj of scene.objects || []) {
    if (!groups.has(obj.group)) {
      const group: OutlineNode = {name:obj.group, children:[], parts:[]};
      groups.set(obj.group,group);
      objectTree.children.push(group);
    }
    const row: OutlineNode = {name:[obj.name,obj.source?.detail || obj.system].filter(Boolean).join(" · "),entityId:obj.id,children:[],parts:[]};
    groups.get(obj.group).children.push(row);
    const parent = nodes.get(obj.anchor);
    if (!obj.position || !parent) continue;
    const role = objectColor(obj.group);
    const deckPoint = deckPointSection.test(obj.name);
    const parentScale = parent.matrixWorld.getMaxScaleOnAxis() || 1;
    const pathWidth = previewSize.taxiWidth/parentScale;
    if (obj.zone) {
      const {type,points}=obj.zone;
      const [ox,oy,oz] = obj.position;
      const vertices = points.map(([x,y,z])=>new Vector3(ox-x,y-oy,z-oz));
      const shape = new BufferGeometry().setFromPoints(vertices);
      shape.setIndex(ShapeUtils.triangulateShape(vertices.map(v=>new Vector2(v.x,v.z)),[]).flat());
      const color=deckZoneColors[type];
      const fill=new Mesh(shape,new MeshBasicMaterial({color,side:DoubleSide,transparent:true,
        opacity:type==="Deck" ? 0.12 : 0.3,depthTest:false,depthWrite:false}));
      const border=new LineLoop(new BufferGeometry().setFromPoints(vertices),new LineBasicMaterial({color,depthTest:false,depthWrite:false}));
      for (const node of [fill,border]) {
        Object.assign(node.userData,{partId:obj.id,widget:true,deckZone:type,previewRole:role,color:node.material.color.getHex()});
        node.renderOrder=(type==="Deck" ? 0 : type==="Runway" ? 2 : 4)+(node===fill ? 0 : 1);
      }
      fill.position.set(-ox,oy,oz);
      fill.add(border);
      parent.add(fill);
      widgets.set(obj.id,fill);
      row.parts.push({id:obj.id,collider:false,widget:true,routeKind:"deckZones"});
      continue;
    }
    const shape = obj.route ? routeGeometry(obj.route,pathWidth) :
      deckPoint ? deckMarker(obj.heading) :
      role==="sensor" ? new OctahedronGeometry(1) : role==="weapon" ? new ConeGeometry(1,2,4) : new BoxGeometry(1.5,1.5,1.5);
    const style = {color:obj.route ? flightPathColor : deckPoint ? deckPointColor : previewColors[role],depthTest:false,depthWrite:false};
    const widget = obj.route?.kind==="airPaths" && obj.route.points.length>1
      ? new Line(shape,new LineBasicMaterial(style))
      : new Mesh(shape,new MeshBasicMaterial({...style,
        ...(deckPoint || obj.route ? {side:DoubleSide} : {})}));
    const [x,y,z] = obj.position;
    widget.position.set(-x,y,z);
    if (obj.mountRotation) transform(widget,obj.position,obj.mountRotation);
    if (obj.heading!==undefined) widget.rotation.y=-MathUtils.degToRad(obj.heading);
    if (obj.route) {
      widget.userData.pathWidth = pathWidth;
      widget.userData.routeKind = obj.route.kind;
    }
    else widget.scale.setScalar(previewSize.widget/parentScale);
    widget.userData.partId=obj.id;
    widget.userData.widget=true;
    widget.userData.previewRole=role;
    if (!deckPoint && !obj.route) widget.userData.colliderIds=objectColliders.get(obj.name.toLowerCase());
    widget.userData.color=widget.material.color.getHex();
    widget.userData.deckPoint=deckPoint;
    widget.renderOrder=deckPoint ? 14 : obj.route ? 9 : 10;
    parent.add(widget);
    widgets.set(obj.id,widget);
    row.parts.push({id:obj.id,collider:false,widget:true,routeKind:obj.route?.kind});
  }
  return {model,outline:[meshTree,colliderTree,objectTree],surfaces,nodes,widgets,platforms,meshes,textures};
}

// Most INI edits only move parts, toggle visibility or change source lines. Keep their GPU assets.
export function patchEntity(view:ReturnType<typeof assembledEntity>, before:EntityScene, after:EntityScene, loader?:TextureLoader) {
  // Leaf scales are local to the group. Parent scales can also affect widget
  // sizes and sphere tessellation, which require rebuilding the affected scene.
  const dependencies=new Set([...before.parts.map(p=>p.parent),...(before.objects ?? []).map(o=>o.anchor)]);
  const partShape = ({source,position,rotation,visible,texture,missingDiffuse,scale,...rest}:EntityPart)=>{
    const fixed=rest.primitive==="sphere" || dependencies.has(rest.id) ? scale : undefined;
    return loader ? {...rest,fixed} : {...rest,fixed,texture,missingDiffuse};
  };
  const objectShape = ({source,position,heading,placement,firingArcs,elevationArc,viewArcs,route,...rest}:EntityObject)=>({...rest,detail:source?.detail,placed:!!position,directed:heading!==undefined,kind:route?.kind,single:route?.points.length===1});
  if (before.geometry.length!==after.geometry.length || (!loader && before.textures.length!==after.textures.length) ||
    JSON.stringify(before.elevators?.map(e=>e.part))!==JSON.stringify(after.elevators?.map(e=>e.part)) ||
    before.geometry.some((g,i)=>g.positions!==after.geometry[i].positions || g.uvs!==after.geometry[i].uvs || g.normals!==after.geometry[i].normals) ||
    (!loader && before.textures.some((t,i)=>t.png!==after.textures[i].png || t.alpha!==after.textures[i].alpha)) ||
    JSON.stringify(before.parts.map(partShape))!==JSON.stringify(after.parts.map(partShape)) ||
    JSON.stringify(before.objects?.map(objectShape))!==JSON.stringify(after.objects?.map(objectShape))) return false;
  if (loader) {
    const old=new Map(before.textures.map((t,i)=>[t,view.textures[i]]));
    const maps=after.textures.map((t,i)=>old.get(t) ?? (t.png===before.textures[i]?.png && t.alpha===before.textures[i]?.alpha
      ? view.textures[i] : entityTexture(loader,t)));
    for (const [i,part] of after.parts.entries()) {
      if (part.collider || (view.textures[before.parts[i].texture]===maps[part.texture] && part.missingDiffuse===before.parts[i].missingDiffuse)) continue;
      const surface=view.nodes.get(part.id).children.find(c=>c instanceof Mesh && c.material instanceof MeshPhongMaterial) as Mesh<BufferGeometry,MeshPhongMaterial>;
      if (!surface) continue;
      const mat=surface.material;
      if (maps[part.texture]) applyEntityTexture(mat,maps[part.texture],after.textures[part.texture]);
      else {
        delete mat.userData.pendingMap;
        mat.map=null; mat.color.setHex(0xaaaaaa); mat.alphaTest=0; mat.transparent=false; mat.depthWrite=true;
        mat.userData.missingDiffuse=part.missingDiffuse; mat.needsUpdate=true;
      }
    }
    const keep=new Set(maps);
    for (const t of view.textures) if (!keep.has(t)) t.dispose();
    view.textures=maps;
  }
  for (const spin of before.spins ?? [])
    if ("aircraftProp" in spin && view.nodes.has(spin.part)) view.nodes.get(spin.part).visible=true;
  for (const part of after.parts) {
    const node=view.nodes.get(part.id);
    transform(node,part.position,part.rotation);
    node.scale.fromArray(part.scale);
  }
  for (const [i,obj] of (after.objects || []).entries()) {
    const widget = view.widgets.get(obj.id);
    if (!widget || !obj.position) continue;
    widget.position.set(-obj.position[0],obj.position[1],obj.position[2]);
    if (obj.heading!==undefined) widget.rotation.y=-MathUtils.degToRad(obj.heading);
    if (obj.route && JSON.stringify(visibleRoutePoints(obj.route))!==JSON.stringify(visibleRoutePoints(before.objects[i].route))) {
      widget.geometry.dispose();
      widget.geometry = routeGeometry(obj.route,widget.userData.pathWidth);
    }
  }
  return true;
}
