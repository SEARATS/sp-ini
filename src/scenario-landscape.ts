import {Color,DoubleSide,Float32BufferAttribute,FogExp2,Mesh,MeshLambertMaterial,PlaneGeometry,Line,LineBasicMaterial,BufferGeometry,Vector3,Scene,ShaderMaterial,SphereGeometry,BackSide,type Raycaster} from "three";
import {Elevation,patchCenter,radius,spacing,samples,width,type TerrainPatch} from "./scenario-terrain";
import type {Bounds} from "./scenario-bounds";
import type {Point} from "./scenario";

export class TerrainSource {
  private sequence=0;
  private cache=new Map<string,Promise<Elevation>>();
  private requests=new Map<number,(value?:Elevation)=>void>();
  private batches=new Map<number,(values?:number[])=>void>();
  constructor(private send:(msg:unknown)=>void) {}
  heights(points:Point[]){
    const ticket=++this.sequence;
    return new Promise<number[]>(resolve=>{
      this.batches.set(ticket,resolve);
      this.send({type:"terrain",points,ticket});
    });
  }
  receiveHeights(ticket:number,values?:number[]){
    this.batches.get(ticket)?.(values);
    this.batches.delete(ticket);
  }
  get(p:Point) {
    const {x,y}=patchCenter(p),key=x+"/"+y;
    let patch=this.cache.get(key);
    if(!patch) {
      const ticket=++this.sequence;
      patch=new Promise<Elevation>(resolve=>this.requests.set(ticket,resolve));
      this.send({type:"terrain",x,y,ticket});
      if(this.cache.size>=6)this.cache.delete(this.cache.keys().next().value);
      this.cache.set(key,patch);
    }
    return patch;
  }
  receive(ticket:number,patch?:TerrainPatch) {
    const resolve=this.requests.get(ticket);
    if(!resolve)return;
    this.requests.delete(ticket);
    try {
      if(patch) {
        const raw=Uint8Array.from(atob(patch.heights),c=>c.charCodeAt(0));
        resolve(new Elevation({x:patch.x,y:patch.y},new Int16Array(raw.buffer)));
        return;
      }
    } catch { /* Unavailable DEMs leave the sea plane usable. */ }
    resolve();
  }
  clear() {
    for(const resolve of this.batches.values())resolve();
    this.batches.clear();
    this.cache.clear();
    for(const resolve of this.requests.values())resolve();
    this.requests.clear();
  }
}

function ground(patch:Elevation,bounds?:Bounds) {
  const span=2*radius*spacing;
  const geometry=new PlaneGeometry(span,span,width-1,width-1).rotateX(-Math.PI/2);
  const point=geometry.getAttribute("position"),colors=new Float32Array(point.count*3);
  const grass=new Color("#62754f"),rock=new Color("#716d66"),snow=new Color("#eef4f7");
  const sand=new Color("#b5ae88"),seaFloor=new Color("#294854"),shade=new Color();
  const snowLine=Math.max(500,4100-65*Math.abs(90-patch.center.y/samples));
  for(let i=0;i<point.count;i++) {
    const h=patch.data[i];
    if(bounds) {
      const p=bounds.project({lat:90-(patch.center.y+Math.floor(i/width)-radius+1)/samples,
        lon:(patch.center.x+i%width-radius+3)/samples-180});
      point.setXYZ(i,p.x,h,p.z);
    } else point.setY(i,h);
    if(h<0)shade.copy(seaFloor);
    else shade.copy(sand).lerp(grass,Math.min(1,h/100)).lerp(rock,Math.min(1,h/730))
      .lerp(snow,Math.min(1,Math.max(0,(h-snowLine)/430)));
    shade.toArray(colors,3*i);
  }
  geometry.setAttribute("color",new Float32BufferAttribute(colors,3));
  geometry.computeVertexNormals();
  return new Mesh(geometry,new MeshLambertMaterial({vertexColors:true,side:DoubleSide}));
}

// A still surface gives scale at the waterline without a perpetual animation
// loop. Distance haze joins the far plane to the sky at the horizon.
const vertexShader=`
  varying vec3 p;
  void main() {
    p=(modelMatrix*vec4(position,1.)).xyz;
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  }`;
const skyShader=`
  varying vec3 p;
  void main(){
    vec3 d=normalize(p-cameraPosition);
    gl_FragColor=vec4(mix(vec3(.58,.72,.81),vec3(.075,.26,.50),pow(max(d.y,0.),.48)),1.);
    #include <colorspace_fragment>
  }`;
const seaShader=`
  uniform float opacity;
  varying vec3 p;
  float hash(vec2 u){
    vec3 v=fract(u.xyx*.1031);
    v+=dot(v,v.yzx+33.33);
    return fract((v.x+v.y)*v.z);
  }
  float ripple(vec2 uv){
    vec2 i=floor(uv),f=fract(uv);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
  }
  void main(){
    vec3 eye=cameraPosition-p;
    float dist=length(eye);
    vec2 uv=vec2(p.x+.14*p.z,p.z-.14*p.x);
    float waves=(ripple(uv*vec2(.28,1.7))-.5)*(1.-smoothstep(250.,1400.,dist));
    waves+=(ripple(uv*vec2(.038,.27))-.5)*.72*(1.-smoothstep(700.,5500.,dist));
    float fresnel=pow(clamp(1.-abs(eye.y)/dist+waves*.08,0.,1.),4.);
    vec3 sea=mix(vec3(.011,.080,.12),vec3(.23,.39,.48),fresnel)*(1.+.49*waves);
    gl_FragColor=vec4(mix(sea,vec3(.58,.72,.81),smoothstep(8000.,76000.,dist)),opacity);
    #include <colorspace_fragment>
  }`;

export class Landscape {
  private sky=new Mesh(new SphereGeometry(145000,32,16),new ShaderMaterial({vertexShader,fragmentShader:skyShader,side:BackSide,depthWrite:false}));
  private water=new Mesh(new PlaneGeometry(320000,320000,100,100).rotateX(-Math.PI/2),new ShaderMaterial({vertexShader,fragmentShader:seaShader,side:DoubleSide,uniforms:{opacity:{value:1}}}));
  private land?:ReturnType<typeof ground>;
  private edge?:Line<BufferGeometry,LineBasicMaterial>;
  private frame?:Bounds;
  patch?:Elevation;
  constructor(private scene:Scene) {
    scene.add(this.sky,this.water);
    this.sky.renderOrder=-1;
    scene.fog=new FogExp2(0xc8dce8,.000019);
  }
  pick(ray:Raycaster) {
    const land=this.land&&ray.intersectObject(this.land,false)[0];
    if(land&&(!this.water.visible||land.point.y>=0))return land.point;
    const {origin,direction}=ray.ray;
    if(!this.water.visible||direction.y>=0||origin.y<=0)return;
    const distance=-origin.y/direction.y;
    if(distance<85000)return origin.clone().addScaledVector(direction,distance);
  }
  set(origin:Point,patch?:Elevation,underwater=false,bounds?:Bounds,showBounds=false,water=true) {
    this.water.visible=water;
    this.water.material.transparent=underwater;
    this.water.material.depthWrite=!underwater;
    this.water.material.uniforms.opacity.value=underwater ? .24 : 1;
    this.sky.visible=!underwater;
    this.scene.background=underwater?new Color("#113746"):null;
    if(this.patch!==patch||bounds!==this.frame) {
      this.clear();
      this.patch=patch;
      this.frame=bounds;
      if(patch)this.scene.add(this.land=ground(patch,bounds));
      if(bounds) {
        const m=bounds.limit;
        const vertices=[[-m,-m],[m,-m],[m,m],[-m,m],[-m,-m]].map(([x,z])=>new Vector3(x,0,z));
        this.edge=new Line(new BufferGeometry().setFromPoints(vertices),new LineBasicMaterial({color:0xffc362,depthTest:false,transparent:true}));
        this.scene.add(this.edge);
      }
    }
    if(bounds) {
      const p=bounds.project(origin);
      this.land?.position.set(-p.x,0,-p.z);
      this.edge.position.set(-p.x,0,-p.z);
      this.edge.visible=showBounds;
    } else if(patch) {
      const {x,z}=patch.offset(origin);
      this.land.position.set(x,0,z);
    }
  }
  clear() {
    this.frame=undefined;
    if(this.edge) {
      this.scene.remove(this.edge);
      this.edge.geometry.dispose();this.edge.material.dispose();this.edge=undefined;
    }
    if(!this.land)return;
    this.scene.remove(this.land);
    this.land.material.dispose();this.land.geometry.dispose();
    this.land=undefined;this.patch=undefined;
  }
  dispose() {
    this.clear();
    for(const mesh of [this.sky,this.water]) {
      mesh.geometry.dispose();mesh.material.dispose();
    }
  }
}
