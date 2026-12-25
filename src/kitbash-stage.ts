import {TexturePlaceholders} from "./texture-placeholders";
import {memberFrame} from "./kitbash-frame";
import {placeOrbitCamera} from "./preview-camera";
import {AmbientLight,Box3,DirectionalLight,DoubleSide,Group,HemisphereLight,LoadingManager,Mesh,
  MeshPhongMaterial,OrthographicCamera,Raycaster,RepeatWrapping,Scene,SRGBColorSpace,Texture,TextureLoader,Vector2,Vector3,WebGLRenderer} from "three";
import {OrbitControls} from "three/addons/controls/OrbitControls.js";
import {assembledEntity,entityGeometry,waitForTextures} from "./entity-viewer";
import type {EntityScene} from "./entity-model";
import type {KitGeometry,KitPaint,KitMember} from "./kitbash-assets";

type Surface=Mesh<ReturnType<typeof entityGeometry>,MeshPhongMaterial|MeshPhongMaterial[]>;
const angles={Perspective:[1,.58,.62],Side:[1,0,0],Top:[0,1,.00001],Front:[0,0,1]} as const;
export type KitAngle=keyof typeof angles;

export class KitStage {
  private renderer:WebGLRenderer;
  private scene=new Scene();
  private camera=new OrthographicCamera(-1,1,1,-1,.01,1000);
  private controls:OrbitControls;
  private observer:ResizeObserver;
  private model=new Group();
  private surfaces:Surface[]=[];
  private bounds=new Box3();
  private height=2;
  private textures=new Map<string,Promise<Texture>>();
  private showTextures=true;
  private readonly placeholders=new TexturePlaceholders();
  private shapes=new Map<string,ReturnType<typeof entityGeometry>>();
  private extraShapes=new Set<ReturnType<typeof entityGeometry>>();
  private disposed=false;
  private selected="";
  private solo=false;
  private wire=false;
  private down=new Vector2();
  private angle:KitAngle="Perspective";

  constructor(private host:HTMLElement,private onPick:(id:string)=>void) {
    this.renderer=new WebGLRenderer({alpha:true,antialias:true,powerPreference:"low-power"});
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    this.renderer.setClearColor(0x000000,0);
    const canvas=this.renderer.domElement;
    canvas.setAttribute("aria-label","3D mesh preview. Drag to orbit, scroll to zoom, or select a mesh.");
    this.host.prepend(canvas);
    this.camera.position.set(2,1,1);
    this.controls=new OrbitControls(this.camera,canvas);
    this.controls.addEventListener("change",this.render);
    this.controls.zoomSpeed=.8;
    const key=new DirectionalLight(0xfff2da,2.25);key.position.set(-2,5,3);
    const rim=new DirectionalLight(0xa6ceeb,1.4);rim.position.set(3,1,-4);
    this.scene.add(this.model,new HemisphereLight(0xe7f2ff,0x54565d,1.65),key,rim,new AmbientLight(0xe0e2db,.24));
    canvas.addEventListener("pointerdown",this.pointerDown);
    canvas.addEventListener("pointerup",this.pointerUp);
    this.observer=new ResizeObserver(()=>this.resize());
    this.observer.observe(host);
    this.resize();
  }
  private frameRequest=0;
  private render=()=>{
    if (this.disposed || this.frameRequest) return;
    this.frameRequest=requestAnimationFrame(()=>{
      this.frameRequest=0;
      this.renderer.render(this.scene,this.camera);
    });
  };
  refreshViewport() { this.resize(); }
  private inspectorWidth() {
    const pane=this.host.closest(".detail-grid")?.querySelector<HTMLElement>(".inspector");
    return pane && !pane.hidden && this.host.clientWidth>680 ? pane.offsetWidth+24 : 0;
  }
  private resize() {
    const w=Math.max(1,this.host.clientWidth),h=Math.max(1,this.host.clientHeight);
    this.renderer.setSize(w,h,false);
    const halfWidth=this.height*w/h/2;
    const shift=this.height*this.inspectorWidth()/h/2;
    this.camera.left=-halfWidth+shift;this.camera.right=halfWidth+shift;
    this.camera.top=this.height/2;this.camera.bottom=-this.camera.top;
    this.camera.updateProjectionMatrix();this.render();
  }
  private pointerDown=(e:PointerEvent)=>this.down.set(e.clientX,e.clientY);
  private pointerUp=(e:PointerEvent)=>{
    if (e.button!==0 || this.down.distanceTo(new Vector2(e.clientX,e.clientY))>4) return;
    const rect=this.renderer.domElement.getBoundingClientRect();
    const pointer=new Vector2((e.clientX-rect.left)/rect.width*2-1,1-(e.clientY-rect.top)/rect.height*2);
    const ray=new Raycaster();ray.setFromCamera(pointer,this.camera);
    const hit=ray.intersectObjects(this.surfaces.filter(s=>s.visible),false)[0];
    if (hit) this.onPick(hit.object.userData.partId);
  };
  private releaseModel() {
    for(const texture of this.unitTextures)texture.dispose();
    this.unitTextures=[];
    const shapes=new Set(this.surfaces.map(m=>m.geometry));
    for (const shape of this.extraShapes) shapes.add(shape);
    this.extraShapes.clear();
    this.shapes.clear();
    this.placeholders.dispose();
    for (const shape of shapes) shape.dispose();
    for (const mesh of this.surfaces) for (const mat of [mesh.material].flat()) mat.dispose();
    for (const texture of this.textures.values()) void texture.then(t=>t.dispose(),()=>{});
    this.textures.clear();
    this.scene.remove(this.model);this.surfaces=[];
  }
  private install(group:Group,hints?:Map<string,string>) {
    this.releaseModel();this.model=group;this.scene.add(group);
    group.traverse(node=>{
      if (!(node instanceof Mesh)) return;
      const mesh=node as Surface;
      for (const mat of [mesh.material].flat()) {mat.side=DoubleSide;mat.shininess=24;}
      const hash=hints?.get(mesh.userData.partId);
      if (hash) for (const mat of [mesh.material].flat()) mat.userData.diffuse=this.placeholders.get(hash);
      this.surfaces.push(mesh);
    });
    this.applyStyle();this.fit();
  }
  private anchors=new Map<string,Group>();
  private memberShape(data:KitGeometry,shapes=this.shapes) {
    if (!data.digest) return entityGeometry(data);
    if (!shapes.has(data.digest)) shapes.set(data.digest,entityGeometry(data));
    return shapes.get(data.digest);
  }
  addMember(member:KitMember,owner:string,id:string) {
    const anchor=this.anchors.get(owner);
    if (!anchor) return;
    const parent=memberFrame(anchor,member.chain);
    const mesh=new Mesh(this.memberShape(member.geometry),new MeshPhongMaterial({side:DoubleSide,shininess:24}));
    if (member.blurHash) {
      mesh.material.userData.diffuse=this.placeholders.get(member.blurHash);
      if (this.showTextures) mesh.material.map=mesh.material.userData.diffuse ?? null;
    }
    mesh.userData.partId=id;mesh.userData.owner=owner;
    mesh.userData.sourceHidden=this.surfaces.find(s=>s.userData.partId===owner)?.userData.sourceHidden;
    parent.add(mesh);this.surfaces.push(mesh);
  }
  setSubassembly(members:KitMember[]) {
    const group=new Group();
    this.anchors.clear();
    const shapes=new Map<string,ReturnType<typeof entityGeometry>>();
    for (const member of members) {
      const parent=memberFrame(group,member.chain);
      const mesh=new Mesh(this.memberShape(member.geometry,shapes),new MeshPhongMaterial());
      mesh.userData.partId=member.part.id;
      parent.add(mesh);
    }
    this.selected="";this.solo=false;this.install(group,new Map(members.map(m=>[m.part.id,m.blurHash])));
    this.shapes=shapes;
  }
  setMesh(data:KitGeometry,scale?:[number,number,number],blurHash?:string) {
    const group=new Group(),surface=new Mesh(entityGeometry(data),new MeshPhongMaterial());
    if (scale) group.scale.fromArray(scale);
    this.anchors=new Map([["mesh",group]]);surface.userData.partId="mesh";group.add(surface);
    this.selected="";this.solo=false;this.install(group,new Map([["mesh",blurHash]]));
    if (data.digest) this.shapes.set(data.digest,surface.geometry);
  }
  // The scenario renderer receives final, variant-specific entity materials.
  // Leave them intact instead of switching to the kit browser's paint slots.
  private unitTextures:Texture[]=[];
  async setUnit(scene:EntityScene) {
    if(!scene?.parts.some(p=>p.visible!==false && !p.collider && p.geometry!==undefined))return false;
    const view=assembledEntity(scene,new LoadingManager());
    this.releaseModel();
    this.unitTextures=view.textures;
    this.anchors=view.nodes;
    this.model=view.model;
    this.scene.add(view.model);
    const hidden=new Set(scene.parts.filter(p=>p.visible===false || p.collider).map(p=>p.id));
    view.model.traverse(node=>{
      if(!(node instanceof Mesh))return;
      node.visible=!hidden.has(node.userData.partId);
      for(const material of [node.material].flat()) {
        material.side=DoubleSide;material.shininess=24;
      }
      this.surfaces.push(node as Surface);
    });
    await waitForTextures(view.textures);
    if(this.disposed||view.model!==this.model)return false;
    this.view("Perspective");
    this.renderer.render(this.scene,this.camera);
    return true;
  }
  clearUnit() {
    this.releaseModel();
    this.anchors.clear();
    this.model=new Group();
  }
  orbit(seconds:number) {
    this.controls.autoRotate=true;
    this.controls.autoRotateSpeed=.55;
    this.controls.update(seconds);
    this.controls.autoRotate=false;
  }
  setHull(scene:EntityScene) {
    const view=assembledEntity(scene,new LoadingManager());
    const visible=new Map(scene.parts.map(p=>[p.id,p.visible]));
    view.model.traverse(node=>{if (node instanceof Mesh) node.userData.sourceHidden=visible.get(node.userData.partId)===false;});
    this.anchors=view.nodes;this.install(view.model,new Map(scene.parts.map(p=>[p.id,p.blurHash])));
  }
  select(id:string,solo:boolean) {
    const reframe=solo!==this.solo || (solo && id!==this.selected);
    this.selected=id;this.solo=solo;this.applyStyle();
    if (reframe) this.fit();
  }
  setWire(value:boolean) {this.wire=value;this.applyStyle();}
  setTextured(value:boolean) {this.showTextures=value;this.applyStyle();}
  async applyPaint(ids:Set<string>,paint:KitPaint) {
    const model=this.model;
    const maps=await Promise.all(paint.maps.map(url=>{
      if (!url) return null;
      if (!this.textures.has(url)) this.textures.set(url,new TextureLoader().loadAsync(url).then(texture=>{
        texture.colorSpace=SRGBColorSpace;texture.wrapS=texture.wrapT=RepeatWrapping;return texture;
      }));
      return this.textures.get(url);
    }));
    if (this.disposed || this.model!==model) return;
    for (const mesh of this.surfaces) {
      if (!ids.has(mesh.userData.partId)) continue;
      const [base,...extra]=[mesh.material].flat();
      for (const mat of extra) mat.dispose();
      mesh.material=base;
      if (paint.groups?.length && maps.length>1) {
        if (!mesh.userData.hasPrivateGeometry) {
          this.extraShapes.add(mesh.geometry);mesh.geometry=mesh.geometry.clone();mesh.userData.hasPrivateGeometry=true;
        }
        mesh.geometry.clearGroups();
        for (const g of paint.groups) mesh.geometry.addGroup(g.start,g.count,Math.min(g.slot,maps.length-1));
        mesh.material=maps.map((_,i)=>i===0?base:base.clone());
      }
      [mesh.material].flat().forEach((mat,i)=>{mat.userData.diffuse=maps[i];mat.userData.alpha=paint.alpha[i];});
    }
    this.applyStyle();
  }
  releaseUnusedTextures() {
    const used=new Set(this.surfaces.flatMap(mesh=>[mesh.material].flat().map(mat=>mat.userData.diffuse)));
    for (const [url,pending] of this.textures) void pending.then(texture=>{
      if (!used.has(texture) && this.textures.get(url)===pending) {this.textures.delete(url);texture.dispose();}
    },()=>this.textures.delete(url));
  }
  private applyStyle() {
    for (const mesh of this.surfaces) {
      const chosen=mesh.userData.partId===this.selected || mesh.userData.owner===this.selected;
      mesh.visible=this.solo ? chosen : !mesh.userData.sourceHidden || chosen;
      for (const mat of [mesh.material].flat()) {
        const oldMap=mat.map;
        mat.map=this.showTextures ? mat.userData.diffuse ?? null : null;
        mat.color.set(mat.map ? chosen ? 0xb2e8dc : 0xffffff : chosen ? 0x65cdb2 : 0xb3bcb9);
        mat.emissive.setHex(chosen ? 0x123b34 : 0);
        mat.alphaTest=mat.map && mat.userData.alpha==="cutout" ? .5 : 0;
        mat.transparent=!!mat.map && mat.userData.alpha==="blend";mat.depthWrite=!mat.transparent;
        mat.wireframe=this.wire;if (mat.map!==oldMap) mat.needsUpdate=true;
      }
    }
    this.render();
  }
  view(angle:KitAngle) {this.angle=angle;this.fit();}
  fit(selection?:string) {
    this.model.updateMatrixWorld(true);
    const bounds=selection?new Box3():this.bounds.makeEmpty();
    for (const mesh of this.surfaces) if (mesh.visible) {
      if (selection && mesh.userData.partId!==selection && mesh.userData.owner!==selection) continue;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      bounds.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
    }
    if (bounds.isEmpty()) return;
    const center=bounds.getCenter(new Vector3()),extent=bounds.getSize(new Vector3());
    const r=Math.max(extent.length(),.001),direction=selection ? this.camera.position.clone().sub(this.controls.target).normalize() : new Vector3(...angles[this.angle]).normalize();
    const distance=selection?Math.max(r*2,this.bounds.getSize(new Vector3()).length()*2):r*2;
    placeOrbitCamera(this.camera,this.controls,center,distance,direction);
    this.camera.near=r*.0001;this.camera.far=distance*5;
    this.camera.zoom=1;
    const right=new Vector3().setFromMatrixColumn(this.camera.matrixWorld,0),up=new Vector3().setFromMatrixColumn(this.camera.matrixWorld,1);
    const span=(axis:Vector3)=>Math.abs(axis.x)*extent.x+Math.abs(axis.y)*extent.y+Math.abs(axis.z)*extent.z;
    this.height=Math.max(span(up),span(right)*this.host.clientHeight/Math.max(1,this.host.clientWidth-this.inspectorWidth()),r*.02)*1.2;
    this.controls.update();this.resize();
  }
  stats() {
    const size=this.bounds.getSize(new Vector3());
    return {triangles:this.surfaces.reduce((n,m)=>n+(m.geometry.index?.count ?? m.geometry.getAttribute("position").count)/3,0),
      size:size.toArray()};
  }
  dispose() {
    this.disposed=true;cancelAnimationFrame(this.frameRequest);this.observer.disconnect();this.controls.dispose();this.releaseModel();
    this.renderer.domElement.remove();this.renderer.dispose();this.renderer.forceContextLoss();
  }
}
