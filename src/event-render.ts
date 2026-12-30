import {imageKey,raster} from "./event-xml";

// Interpret a small, inert subset of campaign XAML. Nothing from the document
// becomes HTML, a URL, an event handler, a style sheet or an executable binding.
export const attr=(e:Element,key:string)=>e.getAttribute(key) ?? "";
const num=(raw:string,fallback=0)=>raw && Number.isFinite(+raw) ? Math.max(-20000,Math.min(20000,+raw)) : fallback;
const px=(raw:string)=>num(raw)+"px";
function thickness(raw:string) {
  const a=raw.split(",").map(px);
  return a.length===4 ? [a[1],a[2],a[3],a[0]].join(" ") : a.length===2 ? a.reverse().join(" ") : a[0];
}
function color(s:string) {
  if (/^#[a-f\d]{8}$/i.test(s)) return "#"+s.slice(3)+s.slice(1,3);
  if (/^#[a-f\d]{6}$|^#[a-f\d]{3}$|^[a-z]+$/i.test(s)) return s;
  if (s.includes("Brush.Window")) return "#22292e";
  return "";
}
function tracks(e:Element,axis:string,key:string) {
  const definitions=Array.from(e.children).find(c=>c.localName==="Grid."+axis+"Definitions");
  if (!definitions) return "minmax(0,1fr)";
  return Array.from(definitions.children,c=>{
    const raw=attr(c,key) || "*";
    if (raw.toLowerCase()==="auto") return "auto";
    if (raw.endsWith("*")) return "minmax(0,"+num(raw.slice(0,-1),1)+"fr)";
    return px(raw);
  }).join(" ");
}
const align=(a:string)=>({Left:"start",Right:"end",Top:"start",Bottom:"end",Center:"center",Stretch:"stretch"})[a];

export function parsePage(xml:string) {
  const doc=new DOMParser().parseFromString(xml,"application/xml");
  const err=doc.querySelector("parsererror");
  if (err) throw Error(err.textContent.slice(0,300));
  if (!["Viewbox","Grid","Border","StackPanel","Canvas","Page","ScrollViewer"].includes(doc.documentElement.localName))
    throw Error("Open a Sea Power campaign event page.");
  return doc.documentElement;
}

// Match only the Boolean conditions used in the Falklands and Molniya reports.
// Unknown expressions cannot activate a setter, even in a multi-condition rule.
export function campaignTest(binding:string,expected:string) {
  const m=/^\{Binding\s+(?:Path=)?CampaignVariables\[\s*([^\]\s]+)\s*\]\.(Exists|Bool)\}$/.exec(binding.trim());
  if(!m||!/^(true|false)$/i.test(expected))return;
  const name=m[1],want=expected.toLowerCase()==="true";
  return {name,matches:(value:boolean|undefined)=>m[2]==="Exists"?(value!==undefined)===want:value===want};
}

function inlineSetters(style:Element,variables:ReadonlyMap<string,boolean>,names:Set<string>) {
  const setters=new Map<string,Element>();
  const set=(container:Element)=>{
    for(const child of container.children)if(child.localName==="Setter"&&child.hasAttribute("Value")) {
      const key=attr(child,"Property");
      if(key==="Visibility"||key==="Text")setters.set(key,child);
    }
  };
  set(style);
  for(const group of style.children)if(group.localName==="Style.Triggers") {
    for(const trigger of group.children) {
      const conditions=trigger.localName==="DataTrigger"?[trigger]:trigger.localName==="MultiDataTrigger"?
        Array.from(trigger.children).find(e=>e.localName==="MultiDataTrigger.Conditions")?.children:undefined;
      if(!conditions?.length)continue;
      let pass=true;
      for(const e of conditions) {
        const test=campaignTest(attr(e,"Binding"),attr(e,"Value"));
        if(test)names.add(test.name);
        if(!test?.matches(variables.get(test.name)))pass=false;
      }
      if(pass)set(trigger);
    }
  }
  return setters;
}

export function renderPage(root:Element,indices:Map<Element,number>,images:Map<string,string>,
    variables:ReadonlyMap<string,boolean>=new Map()) {
  const variableNames=new Set<string>(),textSetters=new Map<Element,Element>();
  const missing=new Set<string>(),unsupported=new Set<string>();
  const fitters:(()=>void)[]=[];
  // A Viewbox may declare resources and transforms before its visible child.
  const outer=root.localName==="Viewbox" ? Array.from(root.children).find(c=>!c.localName.includes(".")) : root;
  if (!outer) throw Error("The page has no visual content.");
  function dimension(key:string,fallback:number) {
    const raw=attr(outer,key);
    return Math.max(1,num(/FallbackValue=(\d+)/.exec(raw)?.[1] ?? raw,fallback));
  }
  const width=dimension("Width",1000),height=dimension("Height",1200);
  function imageURL(source:string) {
    const key=imageKey(source),url=images.get(key.toLowerCase().replace(raster,""));
    if (!url) missing.add(key);
    return url;
  }
  // Newspaper mastheads and columns often define type and spacing in named
  // resources. Resolve simple setters through the same inert attribute readers.
  const styles=new Map<string,Map<string,string>>();
  for(const style of root.getElementsByTagName("Style")) {
    const key=attr(style,"x:Key");
    if(!key)continue;
    const values=new Map<string,string>();
    for(const child of style.children)if(child.localName==="Setter"&&child.hasAttribute("Value"))
      values.set(attr(child,"Property"),attr(child,"Value"));
    styles.set(key,values);
  }
  function build(e:Element,depth:number):HTMLElement {
    if (depth>80) throw Error("Too many nested elements.");
    const tag=e.localName;
    const resource=/^\{StaticResource\s+([^}]+)\}$/.exec(attr(e,"Style"));
    const defaults=resource&&styles.get(resource[1]);
    const local=Array.from(e.children).find(c=>c.localName===tag+".Style")?.firstElementChild;
    const active=local?.localName==="Style"?inlineSetters(local,variables,variableNames):undefined;
    if(active?.has("Text")&&!e.hasAttribute("Text"))textSetters.set(e,active.get("Text"));
    const get=(key:string)=>e.getAttribute(key)??active?.get(key)?.getAttribute("Value")??defaults?.get(key)??"";
    const text=["TextBlock","Run","Span","Bold","Italic","Underline"].includes(tag);
    const node=document.createElement(tag==="LineBreak" ? "br" : tag==="Image" ? "img" :
      text && tag!=="TextBlock" ? "span" : "div");
    const style=node.style,parent=e.parentElement?.localName;
    node.dataset.index=String(indices.get(e));
    if (parent==="Grid" || parent==="Border") {
      style.gridRow=(num(get("Grid.Row"))+1)+" / span "+num(get("Grid.RowSpan"),1);
      style.gridColumn=(num(get("Grid.Column"))+1)+" / span "+num(get("Grid.ColumnSpan"),1);
      style.justifySelf=align(get("HorizontalAlignment")) || (get("Width") ? "center" : "stretch");
      style.alignSelf=align(get("VerticalAlignment")) || (get("Height") ? "center" : "stretch");
    } else if (parent==="ScrollViewer") {
      style.flex="none";
      if (!get("Width")) style.width="100%";
    } else if (parent==="StackPanel") {
      style.flex="none";
      const horizontal=attr(e.parentElement,"Orientation")==="Horizontal";
      style.alignSelf=align(get(horizontal ? "VerticalAlignment" : "HorizontalAlignment")) || "stretch";
    } else if (parent==="Canvas") {
      style.position="absolute";style.left=px(get("Canvas.Left"));style.top=px(get("Canvas.Top"));
    }
    if (get("Width") && get("Width")!=="Auto") style.width=px(get("Width"));
    if (get("Height") && get("Height")!=="Auto") style.height=px(get("Height"));
    if (get("MinWidth")) style.minWidth=px(get("MinWidth"));
    if (get("MinHeight")) style.minHeight=px(get("MinHeight"));
    if (get("MaxWidth")) style.maxWidth=px(get("MaxWidth"));
    if (get("MaxHeight")) style.maxHeight=px(get("MaxHeight"));
    if (get("Margin")) style.margin=thickness(get("Margin"));
    if (get("Padding")) style.padding=thickness(get("Padding"));
    if (get("BorderThickness")) {
      style.borderStyle="solid";style.borderWidth=thickness(get("BorderThickness"));
      style.borderColor=color(get("BorderBrush")) || "transparent";
    }
    if (get("CornerRadius")) style.borderRadius=px(get("CornerRadius"));
    if (get("ClipToBounds")==="True") style.overflow="hidden";
    if (get("Opacity")) style.opacity=String(num(get("Opacity"),1));
    if (get("Visibility")==="Collapsed") node.hidden=true;
    if (get("Visibility")==="Hidden") style.visibility="hidden";
    if (get("IsHitTestVisible")==="False") style.pointerEvents="none";
    style.backgroundColor=color(get("Background") || get("Fill"));
    style.color=color(get("Foreground") || get("TextElement.Foreground"));
    const family=get("FontFamily") || get("TextElement.FontFamily");
    if(family==="/Assets/Resources/ui/fonts/#Special Elite")style.fontFamily='"Special Elite","Courier New",monospace';
    else if (/^[\w -]+$/.test(family)) style.fontFamily='"'+family+'",Arial,sans-serif';
    // Let unresolved game resources inherit the page font. A zero-size
    // fallback erases the entire dispatch on Molniya's interstitials.
    const size=get("FontSize")||get("TextElement.FontSize");
    if(num(size)>0)style.fontSize=px(size);
    if (get("LineHeight")) style.lineHeight=px(get("LineHeight"));
    if (get("FontWeight") || tag==="Bold") style.fontWeight=get("FontWeight")==="SemiBold" ? "600" : get("FontWeight") || "bold";
    if (get("FontStyle")==="Italic" || tag==="Italic") style.fontStyle="italic";
    if (tag==="Underline"||get("TextDecorations")==="Underline") style.textDecoration="underline";
    if (get("TextAlignment")) style.textAlign=get("TextAlignment").toLowerCase();
    if (tag==="ScrollViewer") {
      style.overflow="auto";style.display="flex";style.flexDirection="column";style.alignItems="center";
    } else if (tag==="Grid" || tag==="Border" || tag==="Button" || tag==="Page") {
      style.display="grid";
      style.gridTemplateRows=tracks(e,"Row","Height");
      style.gridTemplateColumns=tracks(e,"Column","Width");
      if (tag==="Button") {
        style.placeItems="center";
        if (get("Content")) node.textContent=get("Content");
        if (get("CommandParameter")) node.title=get("CommandParameter");
        if (get("Style").includes("Arrow")) style.fontSize="54px";
      }
    } else if (tag==="StackPanel") {
      style.display="flex";style.flexDirection=get("Orientation")==="Horizontal" ? "row" : "column";
    } else if (tag==="Viewbox") {
      style.display="flex";style.justifyContent="center";style.alignItems="center";
      style.overflow="hidden";
      fitters.push(()=>{
        const child=node.firstElementChild as HTMLElement;
        if (!child) return;
        child.style.flex="none";
        const scale=Math.min(node.clientWidth/(child.offsetWidth || 1),node.clientHeight/(child.offsetHeight || 1),
          get("StretchDirection")==="DownOnly" ? 1 : 20);
        if (scale>0) child.style.transform="scale("+scale+")";
      });
    } else if (text) {
      if (tag==="TextBlock") {
        const wrap=get("TextWrapping").startsWith("Wrap");
        style.whiteSpace=wrap?"pre-wrap":"pre";
        if(wrap)style.overflowWrap="anywhere";
      }
      if (get("Text")) node.textContent=get("Text").replace(/^\{\}\{/,"{");
    } else if (tag==="Image") {
      const key=imageKey(get("Source")),url=imageURL(get("Source"));
      const img=node as HTMLImageElement;
      img.alt=key.startsWith("{Binding ")?"":key;
      if (url) img.src=url;
      else node.className="missing";
      style.objectFit=get("Stretch")==="UniformToFill" ? "cover" : get("Stretch")==="Fill" ? "fill" : "contain";
      if (parent==="StackPanel"&&!get("Width")&&!get("Height")) {
        style.maxWidth="100%";style.maxHeight="100%";
      }
      if (parent==="Grid" || parent==="Border") {
        const margin=get("Margin").split(",").map(v=>num(v));
        const [l,t=l,r=l,b=t]=margin;
        if (!style.width) style.width="calc(100% - "+(l+r)+"px)";
        if (!style.height) style.height="calc(100% - "+(t+b)+"px)";
      }
    } else if (tag==="Ellipse") style.borderRadius="50%";
    else if (!["Canvas","Rectangle","LineBreak"].includes(tag)) unsupported.add(tag);
    for (const child of e.childNodes) {
      if (child.nodeType===Node.ELEMENT_NODE) {
        const c=child as Element;
        if (c.localName.includes(".")) {
          if (c.localName.endsWith(".RenderTransform")) {
            const rotate=c.getElementsByTagName("RotateTransform")[0];
            if (rotate) style.rotate=num(attr(rotate,"Angle"))+"deg";
          }
          if (c.localName.endsWith(".Background")) {
            const brush=c.getElementsByTagName("ImageBrush")[0];
            if (brush) {
              const url=imageURL(attr(brush,"ImageSource"));
              if (url) {style.backgroundImage="url("+JSON.stringify(url)+")";style.backgroundSize="cover";}
            }
            const stops=Array.from(c.getElementsByTagName("GradientStop"),s=>color(attr(s,"Color"))).filter(Boolean);
            if (stops.length>1) style.backgroundImage="linear-gradient("+stops.join(",")+")";
          }
          continue;
        }
        node.append(build(c,depth+1));
      } else if ((text || tag==="Button") && child.nodeType===Node.TEXT_NODE && child.textContent.trim())
        node.append(child.textContent.trim());
    }
    return node;
  }
  const paper=build(outer,0);
  // Some pages use light type over the game's window instead of painting a background.
  const rgb=paper.style.color.match(/\d+/g)?.map(Number);
  if(!paper.style.backgroundColor && rgb && (rgb[0]*.3+rgb[1]*.59+rgb[2]*.11)>150)
    paper.style.backgroundColor="#22292e";
  paper.style.width=width+"px";paper.style.height=height+"px";
  return {paper,width,height,missing,unsupported,variableNames,textSetters,fit:()=>fitters.forEach(fn=>fn())};
}
