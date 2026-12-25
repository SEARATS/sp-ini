import {encodeXml} from "./event-xml";
import {inspiration,storyArt,templates,type TemplateChoice} from "./event-templates";

// Use the same canvas and down-only Viewboxes as campaign XML. Named text
// remains editable in the event editor, including the secondary copy.
export const serif="Times New Roman",mono="Courier New",typewriter="/Assets/Resources/ui/fonts/#Special Elite";
type Style={face?:string;color?:string;bold?:boolean;align?:"Center"|"Right";italic?:boolean;leading?:number};
export const center={align:"Center"} as const,right={align:"Right"} as const;
export function sheet(choice:TemplateChoice) {
  const source=inspiration(choice),art=storyArt(choice);
  const image=choice.image?.trim();
  if(image&&(!templates.find(t=>t.id===choice.id).photo||!/^[\p{L}\p{N}_ .-]+$/u.test(image)||image.includes("..")))
    throw Error("Use an image name without a folder or binding expression.");
  const stamp=/^(\d{4})(\d{2})(\d{2})_/.exec(source.file);
  const atlantic=source.campaign==="argentina"||source.campaign==="uk";
  const months=["January","February","March","April","May","June","July","August","September","October","November","December"];
  const date=stamp?[Number(stamp[3]),months[+stamp[2]-1],stamp[1]].join(" "):atlantic?"3 April 1982":"26 June 1985";
  const parts:string[]=[];
  let width:number,height:number,background:string,ink:string,font:string;
  const bounds=(x:number,y:number,w:number,h:number)=>
    `Canvas.Left="${x}" Canvas.Top="${y}" Width="${w}" Height="${h}"`;
  function rule(x:number,y:number,w:number,h:number,fill=ink) {
    parts.push(`<Rectangle ${bounds(x,y,w,h)} Fill="${fill}"/>`);
  }
  function frame(x:number,y:number,w:number,h:number,color=ink,weight=1) {
    parts.push(`<Border ${bounds(x,y,w,h)} BorderBrush="${color}" BorderThickness="${weight}"/>`);
  }
  function text(key:string,x:number,y:number,w:number,h:number,value:string,size:number,style:Style={}) {
    const literal=encodeXml(value.startsWith("{")?"{}"+value:value);
    const attrs=[style.bold&&'FontWeight="Bold"',style.italic&&'FontStyle="Italic"',
      style.align&&'TextAlignment="'+style.align+'"',style.color&&'Foreground="'+style.color+'"',
      style.face&&'FontFamily="'+style.face+'"',style.leading&&'LineHeight="'+style.leading+'"'].filter(Boolean).join(" ");
    parts.push(`<Viewbox ${bounds(x,y,w,h)} Stretch="Uniform" StretchDirection="DownOnly">
      <TextBlock x:Name="${key}" Text="${literal}" Width="${w}" FontSize="${size}" TextWrapping="Wrap" ${attrs}/>
    </Viewbox>`);
  }
  function picture(key:string,asset:string,x:number,y:number,w:number,h:number,stretch="Uniform",opacity=1) {
    if(!asset)return false;
    parts.push(`<Image x:Name="${key}" ${bounds(x,y,w,h)} Source="{Binding Assets[${encodeXml(asset)}]}" Stretch="${stretch}" Opacity="${opacity}"/>`);
    return true;
  }
  const stock=(key:string)=>art?.keys.includes(key)?key:"";
  function photo(x:number,y:number,w:number,h:number,fallback?:string) {
    return picture("Illustration",image||stock(fallback),x,y,w,h,image?"UniformToFill":"Uniform");
  }
  function paper(w:number,h:number,bg:string,color:string,face="Arial") {
    width=w;height=h;background=bg;ink=color;font=face;
    const texture=art?.keys.find(k=>["bkg_paper","moon_paper_wear","umbra_print_grain"].includes(k));
    if(texture)picture("PaperTexture",texture,0,0,w,h,"Fill",texture==="bkg_paper"?1:.28);
  }
  function xml() {
    return [`<!-- SP.ini starter inspired by Sea Power: ${source.path} -->`,
      '<Viewbox xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" Stretch="Uniform">',
      `  <Canvas Width="${width}" Height="${height}" Background="${background}" ClipToBounds="True" TextElement.FontFamily="${font}" TextElement.Foreground="${ink}">`,
      ...parts.map(part=>"    "+part),"  </Canvas>","</Viewbox>",""].join("\n");
  }
  return {source,date,paper,rule,frame,text,picture,stock,photo,xml};
}
export type Sheet=ReturnType<typeof sheet>;
