import {ArrowHelper, Box3, Box3Helper, BufferGeometry, Color, Euler, Float32BufferAttribute, Group, Line, LineSegments, Matrix4, Mesh, PerspectiveCamera, Points, PointsMaterial, Quaternion, ShaderMaterial, Vector2, Vector3} from "three";
import type {EntityEmitter, ParticleSystemData} from "./entity-particles";
import {particleDetails} from "./entity-particles";

function systemPlacement(emitter:EntityEmitter, system:ParticleSystemData) {
  const origin=new Matrix4().makeTranslation(...emitter.position);
  for (const t of system.transforms) origin.multiply(new Matrix4().compose(
    new Vector3(...t.position),new Quaternion(...t.rotation),new Vector3(...t.scale)));
  const rotation=new Quaternion();
  origin.decompose(new Vector3(),rotation,new Vector3());
  const angles=system.shapeRotation.map(n=>n*Math.PI/180);
  origin.multiply(new Matrix4().compose(new Vector3(...system.shapePosition),
    new Quaternion().setFromEuler(new Euler(angles[0],angles[1],angles[2],"YXZ")),new Vector3(...system.shapeScale)));
  const origins=system.origins.map(coords=>{
    const point=new Vector3(...coords).applyMatrix4(origin);
    point.x=-point.x;
    return point;
  });
  function velocity(values:number[]) {
    const v=new Vector3().fromArray(values);
    if (!system.worldVelocity) v.applyQuaternion(rotation);
    v.x=-v.x;
    return v;
  }
  return {origins,velocity};
}

function systemBuffers(emitter:EntityEmitter, system:ParticleSystemData, placement:ReturnType<typeof systemPlacement>) {
  const count=Math.min(384,Math.ceil(system.life*system.rate));
  const positions:number[]=[], velocities:number[]=[], phases:number[]=[];
  let seed=42;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for (let i=0;i<count;i++) {
    const point=placement.origins[Math.floor(random()*placement.origins.length)];
    const vel=placement.velocity(system.velocity.map(([a,b])=>a+(b-a)*random()));
    positions.push(point.x,point.y,point.z);
    velocities.push(vel.x,vel.y,vel.z-emitter.speed);
    phases.push((i+random())/count);
  }
  return new BufferGeometry().setAttribute("position",new Float32BufferAttribute(positions,3))
    .setAttribute("velocity",new Float32BufferAttribute(velocities,3)).setAttribute("phase",new Float32BufferAttribute(phases,1));
}

function debugWidgets(system:ParticleSystemData, placement:ReturnType<typeof systemPlacement>) {
  const group=new Group();
  const bounds=new Box3().setFromPoints(placement.origins);
  const center=bounds.getCenter(new Vector3());
  // A point emitter has no volume. Show its initial particle size in that case.
  if (bounds.min.equals(bounds.max)) bounds.expandByScalar(system.size/2);
  const box=new Box3Helper(bounds,0x4cc9ef);
  const markers=new Points(new BufferGeometry().setFromPoints(placement.origins),
    new PointsMaterial({color:0xa6ecff,size:4,sizeAttenuation:false}));
  group.add(box,markers);
  const motion=placement.velocity(system.velocity.map(([a,b])=>(a+b)/2));
  const length=motion.length();
  if (length>0) group.add(new ArrowHelper(motion.normalize(),center,length,0xffac48));
  // Draw inside the hull as well, so submerged or internal emission points can be inspected.
  group.traverse(node=>{
    if ("material" in node && node.material && typeof node.material==="object" && "depthTest" in node.material) {
      node.material.depthTest=false;
      if ("depthWrite" in node.material) node.material.depthWrite=false;
      node.renderOrder=20;
    }
  });
  return group;
}

export function particlePreview(emitters:EntityEmitter[]) {
  const group=new Group();
  const rows=new Map<string,{effect:Group; debug:Group; description:string; marks:WidgetMark[]}>();
  const clock={value:0}, height={value:1};
  for (const emitter of emitters) for (const system of emitter.systems) {
    if (!system.origins.length || !(system.size>0 && system.life>0 && system.rate>0)) continue;
    const smoke=emitter.name.endsWith("Smoke");
    const material=new ShaderMaterial({transparent:true,depthWrite:false,uniforms:{
      clock,height,life:{value:system.life},size:{value:system.size},color:{value:new Color(smoke ? 0x888485 : 0xd4edf4)},
      opacity:{value:smoke ? 0.18 : 0.34}
    },vertexShader:`
      attribute vec3 velocity; attribute float phase;
      uniform float clock, height, life, size;
      varying float age;
      void main() {
        age = fract(clock / life + phase);
        vec4 p = modelViewMatrix * vec4(position + velocity * (age * life), 1.0);
        gl_Position = projectionMatrix * p;
        gl_PointSize = clamp(size * (0.45 + age) * height * projectionMatrix[1][1] / max(0.001, -2.0*p.z), 1.0, 128.0);
      }`,fragmentShader:`
      uniform vec3 color; uniform float opacity; varying float age;
      void main() {
        float radius = length(gl_PointCoord*2.0 - 1.0);
        gl_FragColor = vec4(color, opacity * (1.0-smoothstep(0.0,1.0,radius)) * smoothstep(0.0,0.08,age) * (1.0-age));
        #include <colorspace_fragment>
      }`});
    const placement=systemPlacement(emitter,system);
    const points=new Points(systemBuffers(emitter,system,placement),material);
    points.name=emitter.name;
    points.frustumCulled=false;
    if (!rows.has(emitter.name)) {
      const effect=new Group(), debug=new Group();
      debug.visible=false;
      group.add(effect,debug);
      rows.set(emitter.name,{effect,debug,description:particleDetails(emitter),marks:[]});
    }
    const row=rows.get(emitter.name);
    row.effect.add(points);
    const widget=debugWidgets(system,placement);
    row.debug.add(widget);
    row.marks.push(...widgetMarks(widget));
  }
  return {group,clock,height,rows};
}

export interface WidgetMark {a:Vector3; b?:Vector3; color:number}
function widgetMarks(widget:Group) {
  const marks:WidgetMark[]=[];
  widget.updateMatrixWorld(true);
  widget.traverse(node=>{
    if (!(node instanceof Line || node instanceof Points || node instanceof Mesh)) return;
    const attr=node.geometry.getAttribute("position"), index=node.geometry.index;
    const vertices=Array.from({length:attr.count},(_,i)=>new Vector3().fromBufferAttribute(attr,i).applyMatrix4(node.matrixWorld));
    const at=(i:number)=>vertices[index ? index.getX(i) : i];
    const color=node.material.color.getHex(), count=index?.count ?? attr.count;
    if (node instanceof Points) for (const a of vertices) marks.push({a,color});
    else if (node instanceof Mesh) for (let i=0;i+2<count;i+=3) {
      for (let j=0;j<3;j++) marks.push({a:at(i+j),b:at(i+(j+1)%3),color});
    } else for (let i=0;i+1<count;i+=node instanceof LineSegments ? 2 : 1) marks.push({a:at(i),b:at(i+1),color});
  });
  return marks;
}
export function emitterWidgetMarks(emitter:EntityEmitter) {
  return emitter.systems.flatMap(system=>widgetMarks(debugWidgets(system,systemPlacement(emitter,system))));
}

export function pickEmitter(preview:ReturnType<typeof particlePreview>, camera:PerspectiveCamera, pointer:Vector2, width:number, height:number) {
  if (!preview?.group.visible) return;
  let best=Infinity, name:string;
  const matrix=new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(preview.group.matrixWorld);
  const a=new Vector3(), b=new Vector3(), pos=new Vector3(), vel=new Vector3();
  function measure(key:string, start:Vector3, end?:Vector3, tolerance=5) {
    a.copy(start).applyMatrix4(matrix);
    if (a.z < -1 || a.z > 1) return;
    b.copy(end ?? start).applyMatrix4(matrix);
    const x=(a.x-pointer.x)*width/2,y=(a.y-pointer.y)*height/2;
    const dx=(b.x-a.x)*width/2,dy=(b.y-a.y)*height/2;
    const t=Math.max(0,Math.min(1,-(x*dx+y*dy)/(dx*dx+dy*dy || 1)));
    const distance=Math.hypot(x+t*dx,y+t*dy);
    if (distance<=tolerance && distance<best) {best=distance;name=key;}
  }
  for (const [key,row] of preview.rows) {
    if (row.debug.visible) for (const mark of row.marks) measure(key,mark.a,mark.b);
    if (row.effect.visible) for (const cloud of row.effect.children as Points<BufferGeometry,ShaderMaterial>[]) {
      const {position,velocity,phase}=cloud.geometry.attributes;
      const {life,size}=cloud.material.uniforms;
      for (let i=0;i<position.count;i++) {
        const age=(preview.clock.value/life.value+phase.getX(i))%1;
        pos.fromBufferAttribute(position,i).addScaledVector(vel.fromBufferAttribute(velocity,i),age*life.value);
        const depth=-a.copy(pos).applyMatrix4(preview.group.matrixWorld).applyMatrix4(camera.matrixWorldInverse).z;
        const radius=size.value*(0.45+age)*height*camera.projectionMatrix.elements[5]/(4*depth);
        measure(key,pos,undefined,Math.max(4,Math.min(64,radius)));
      }
    }
  }
  return name && "particle:"+name;
}
