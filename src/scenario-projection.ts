import {geoArea,geoOrthographic,geoPath,geoProjection} from "d3-geo";
import {Projection} from "./scenario-geography";
import {wrap,type Point} from "./scenario";

const rad=Math.PI/180;
const clampLat=(lat:number)=>Math.max(-90,Math.min(90,lat));
const radiusPerZoom=60/rad;

// Use the same nautical miles per pixel at the center of both projections.
// Campaign thumbnails continue to use the fixed, flat Projection.
export class ChartProjection extends Projection {
  get radius(){return this.zoom*radiusPerZoom;}
  get minimumZoom(){return .435*Math.min(this.width,this.height)/radiusPerZoom;}
  get globe(){
    return this.radius<=1.3*Math.max(this.width,this.height) ||
      (90-Math.abs(this.center.lat))*this.zoom*60<=this.height*.54 ||
      this.radius*this.aspect*2*Math.PI<=this.width;
  }
  limitZoom(value:number) {return Math.max(this.minimumZoom,.001,Math.min(800,value));}
  fit(points:Point[],origin?:Point,maxZoom?:number) {
    super.fit(points,origin,maxZoom);
    this.zoom=this.limitZoom(this.zoom);
  }
  private cameraKey="";
  private camera:ReturnType<typeof geoOrthographic>;
  get projection() {
    const {width:w,height:h,radius:r,center:{lat,lon}}=this;
    const key=[w,h,r,lat,lon].join("/");
    if(this.cameraKey!==key) {
      this.cameraKey=key;
      const aspect=this.aspect;
      const camera=this.globe?geoOrthographic().clipAngle(90).rotate([-lon,-lat]).translate([w/2,h/2]):
        geoProjection((x,y)=>[x*aspect,y]).rotate([-lon,0]).translate([w/2,h/2+lat*rad*r]);
      this.camera=camera.scale(r).precision(.45).clipExtent([[-2,-2],[w+2,h+2]]);
    }
    return this.camera;
  }
  project(p:Point) {
    if(!this.globe)return {...super.project(p),hidden:false};
    const lat=p.lat*rad,phi=this.center.lat*rad,d=(p.lon-this.center.lon)*rad;
    const cosLat=Math.cos(lat),sinLat=Math.sin(lat),z=cosLat*Math.cos(d);
    return {x:this.width/2+this.radius*cosLat*Math.sin(d),
      y:this.height/2-this.radius*(sinLat*Math.cos(phi)-z*Math.sin(phi)),
      hidden:sinLat*Math.sin(phi)+z*Math.cos(phi)<-1e-9};
  }
  inverse(x:number,y:number) {
    if(!this.globe)return super.inverse(x,y);
    if(Math.hypot(x-this.width/2,y-this.height/2)>this.radius+1e-6)return;
    const [lon,lat]=this.projection.invert([x,y]);
    return {lat,lon:wrap(lon)};
  }
  // Solve the camera rotation for a known point under the cursor. This also
  // anchors a wheel gesture when it crosses the flat/globe boundary.
  anchor(point:Point,x:number,y:number) {
    const dx=x-this.width/2,dy=this.height/2-y;
    if(!this.globe) {
      this.center={lat:clampLat(point.lat-dy/(60*this.zoom)),lon:point.lon};
      if(!this.globe) {
        this.center.lon=wrap(point.lon-dx/(60*this.zoom*this.aspect));
        return;
      }
    }
    const u=dx/this.radius,v=dy/this.radius;
    if(u*u+v*v>1)return;
    const z=Math.sqrt(Math.max(0,1-u*u-v*v));
    const sin=Math.sin(point.lat*rad)/Math.max(1e-9,Math.hypot(z,v));
    const angle=Math.atan2(v,z);
    const a=Math.asin(Math.max(-1,Math.min(1,sin)));
    const lat=clampLat((a-angle)/rad);
    const lon=wrap(point.lon-Math.atan2(u,z*Math.cos(lat*rad)-v*Math.sin(lat*rad))/rad);
    this.center={lat,lon};
  }
  zoomAt(factor:number,x:number,y:number) {
    const before=this.inverse(x,y);
    const next=this.limitZoom(this.zoom*factor);
    if(next===this.zoom)return;
    this.zoom=next;
    if(before)this.anchor(before,x,y);
  }
  pan(start:Point,dx:number,dy:number) {
    this.center={lat:clampLat(start.lat+dy/(60*this.zoom)),
      lon:wrap(start.lon-dx/(60*this.zoom*Math.max(.15,Math.cos(start.lat*rad))))};
  }
  // Project local east and south onto the tangent plane for areas and headings.
  tangent(p:Point) {
    if(!this.globe)return [1,0,0,1] as const;
    const lat=p.lat*rad,phi=this.center.lat*rad,d=(p.lon-this.center.lon)*rad;
    return [Math.cos(d),-Math.sin(phi)*Math.sin(d),Math.sin(lat)*Math.sin(d),
      Math.cos(lat)*Math.cos(phi)+Math.sin(lat)*Math.sin(phi)*Math.cos(d)] as const;
  }
  bearing(p:Point,degrees:number) {
    const [a,b,c,d]=this.tangent(p),east=Math.sin(degrees*rad),south=-Math.cos(degrees*rad);
    return Math.atan2(a*east+c*south,-b*east-d*south)/rad;
  }
  // Invert bearing at the placement point. The projected heading should
  // follow the pointer even away from the center of the globe.
  headingFromDrag(p:Point,dx:number,dy:number) {
    const [a,b,c,d]=this.tangent(p);
    const east=d*dx-c*dy,north=b*dx-a*dy;
    return (Math.round(Math.atan2(east,north)/rad)+360)%360;
  }
  trace(c:CanvasRenderingContext2D,vertices:Point[],closed=false) {
    const coordinates=vertices.map(p=>[p.lon,p.lat]);
    if(closed&&coordinates.length>2) {
      coordinates.push(coordinates[0]);
      // D3 expects the exterior of a small spherical polygon to be clockwise.
      const polygon={type:"Polygon" as const,coordinates:[coordinates]};
      if(geoArea(polygon)>2*Math.PI)coordinates.reverse();
      geoPath(this.projection,c)(polygon);
    } else geoPath(this.projection,c)({type:"LineString",coordinates});
  }
}
