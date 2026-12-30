import {projectPaths} from "./mod-name";
import {parse} from "./ini";
import {createItem,editScenario,starter} from "./scenario";
import {playable} from "./scenario-drawing";
import {graphEdit,type NewEntry} from "./campaign-graph";

const exercises=[
  {name:"Outbound passage",time:"12,0",intro:"Follow the plotted course east. Watch for a merchant crossing from the south."},
  {name:"Night watch",time:"22,0",intro:"Return west after dark. Track the southbound merchant and keep clear."}
];

function exercise(title:string,index:number) {
  const {time,intro}=exercises[index];
  const center={lat:39.6,lon:-72};
  const direction=index===0?1:-1;
  let text=editScenario(starter,[
    ...playable(center,32,0,1),
    {section:"Environment",key:"Time",value:time},
    {section:"Language_en",key:"Name",value:title},
    {section:"Language_en",key:"Description",value:intro+" This exercise ends automatically after three minutes."},
    {section:"Language_en",key:"Side0Trigger1Message",value:"Title="+title+"\\nBody="+intro+"\\nButtonText=Understood\\nPopupStyle=Notification"}
  ]);
  function add(kind:string,side:string,name:string,lat:number,lon:number,heading:number,fields:Record<string,string>){
    const {section,changes}=createItem(parse(text),kind,side,name,{lat,lon},[],undefined,heading);
    for(const [key,value] of Object.entries(fields)){
      const existing=changes.find(c=>c.section===section&&c.key===key);
      if(existing)existing.value=value;
      else changes.push({section,key,value});
    }
    text=editScenario(text,changes);
  }
  add("Vessel","Taskforce1","usn_ff_knox",39.6,-72-.1*direction,index===0?90:270,{
    Waypoints:index===0?"geo,39.6,-72,0|geo,39.65,-71.9,0":"geo,39.6,-72,0|geo,39.55,-72.1,0"
  });
  add("Vessel","Neutral","civ_ms_act_1",39.6-.06*direction,-72,index===0?0:180,{
    Waypoints:index===0?"geo,39.73,-72,0":"geo,39.47,-72,0"
  });
  add("Trigger","","Show briefing",0,0,0,{Condition_Condition1_Time:"1",Action_Taskforce1_Message:"Side0Trigger1Message"});
  add("Trigger","","Finish exercise",0,0,0,{Condition_Condition1_Time:"180",Action_EndMission:"True",Action_Victory:"Taskforce1"});
  return text;
}

// The caller validates the mod name before building any relative paths.
export function starterFiles(name:string,preset:string) {
  const [info,main,...missions]=projectPaths(name,preset);
  const files=new Map<string,string>();
  files.set(info,"[Language_en]\nName="+name+"\nDescription=\n");
  if(preset==="empty")return files;
  if(preset==="scenario"){
    files.set(main,exercise(name,0));
    return files;
  }
  const folder="campaigns/"+name;
  let campaign="";
  exercises.forEach(({name:title,intro},i)=>{
    const file=missions[i];
    files.set(file,exercise(title,i));
    const entry:NewEntry={kind:"append",type:"Mission",name:title,intro,file,parents:i?[i]:[],unlocked:!i};
    const doc=parse(campaign);
    for(const {line,start,endLine,end,text} of graphEdit(doc,entry,"\n",folder).reverse()){
      doc.lines.splice(line,endLine-line+1,doc.lines[line].slice(0,start)+text+doc.lines[endLine].slice(end));
    }
    campaign=doc.lines.join("\n");
  });
  files.set(main,campaign);
  return files;
}
