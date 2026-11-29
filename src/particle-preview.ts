import {ArrowHelper, Box3, Box3Helper, BufferGeometry, Color, Euler, Float32BufferAttribute, Group, Matrix4, Points, PointsMaterial, Quaternion, ShaderMaterial, Vector3} from "three";
import type {EntityEmitter, ParticleSystemData} from "./entity-particles";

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
  const rows=new Map<string,{effect:Group; debug:Group; description:string}>();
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
      rows.set(emitter.name,{effect,debug,description:""});
    }
    const row=rows.get(emitter.name);
    row.effect.add(points);
    row.debug.add(debugWidgets(system,placement));
    const display=(n:number)=>Number(n.toPrecision(3));
    const details=`${display(system.rate)} particles/s · ${display(system.life)} s lifetime · ${display(system.size)} uu initial size`;
    row.description=row.description ? row.description+"\n"+details : details;
  }
  return {group,clock,height,rows};
}
