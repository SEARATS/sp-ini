import test from "node:test";
import assert from "node:assert/strict";
import {Catalog,uriKey} from "../src/catalog";
import {graphData} from "../src/campaign-graph";
import {campaignEventFiles} from "../src/scenario-index";
import {parentPage} from "../src/story-parent";
import {eventPreviews} from "../src/campaign-events";
import {parse} from "../src/ini";
import {variableChanges,variableLinks,variableReport,variableUses} from "../src/campaign-variables";

const uri="file:///mods/campaigns/demo/campaign.ini";
function fixture() {
  const index=new Catalog();
  index.filesByUri.set(uriKey(uri),{uri,rel:"campaign.ini",source:"Workspace"});
  index.sourceRanks.set("Workspace",0);index.sourceRanks.set("Vanilla",1);
  for(const rel of ["art/intro.xml","art/map.jpg","art/news.png","images/map.png","images/unused.jpg","slides/f&g.webp"]) {
    index.assets.set(rel,["Vanilla","Workspace"].map(source=>({
      name:rel,line:0,start:0,file:{source,rel,uri:"file:///"+source+"/"+rel}
    })));
  }
  return index;
}

test("a story template keeps the installed page and its declared cross-campaign art, even with a local override",async()=>{
  const choice={id:"slides",source:"campaigns/south-atlantic-1982-argentina/art/AR00_intro_en.xml"};
  const folder="campaigns/south-atlantic-1982-uk/art",index=fixture();
  const asset=(rel:string)=>["Workspace","Vanilla"].map(source=>({
    name:rel,line:0,start:0,file:{source,rel,uri:"file:///"+source+"/"+rel}
  }));
  const own=choice.source.split("/art/")[0];
  index.assets.set(choice.source.toLowerCase(),asset(choice.source));
  index.paths.set(own+"/campaign.ini",asset(own+"/campaign.ini"));
  for(const base of [own+"/art",folder])index.assets.set(base+"/photo.jpg",asset(base+"/photo.jpg"));
  const read=async (path:string)=>{
    assert.match(path,/^file:\/\/\/Vanilla\//);
    return path.endsWith(".ini")?"[Mission1]\nName_en=Opening\nFilePath_en="+choice.source+"\nAssetsPath_en="+folder:
      '<?xml version="1.0"?><Viewbox><Grid Width="1560"><Image Source="{Binding Assets[Photo]}"/><Button Command="{Binding OpenFileCommand}" CommandParameter="another.xml"/></Grid></Viewbox>';
  };
  const {library}=campaignEventFiles(index,uri,[]);
  const page=await parentPage(choice,library,read);
  assert.equal(page.name,"Opening");
  assert.equal(page.dir,folder);
  assert.deepEqual(page.images,[["photo","file:///Vanilla/"+folder+"/photo.jpg"]]);
  assert.ok(page.xml.startsWith('<?xml version="1.0"?><!-- SP.ini'));
  assert.ok(page.xml.includes('<Grid Width="1560"><Image Source="{Binding Assets[Photo]}"/>'));
  assert.doesNotMatch(page.xml,/Command|another.xml/);
  assert.equal(await parentPage(choice,{...library,images:{}},read),undefined);
  assert.equal(await parentPage(choice,{...library,pages:[]},()=>assert.fail()),undefined);
  await assert.rejects(parentPage({...choice,source:"../unsafe.xml"},library,read),/matching vanilla/);
});

test("story previews match the page locale, resolve overrides, and share XML without mixing art folders",async()=>{
  const {entries}=graphData(parse(String.raw`[Campaign]
Type=Linear
[Mission1]
Type=FreeEvent
FilePath_de=campaigns\demo\Art\Intro.XML
AssetsPath_en=art
AssetsPath_de=campaigns/demo/images/
TileImagePath_de=art/news.png
[Mission2]
Type=FreeEvent
FilePath_en=art/intro.xml
AssetsPath_en=slides
[Mission3]
Type=NewspaperEvent
NewspaperArticle1Headline_en=News
NewspaperArticle1Body_en=Fleet underway
NewspaperDate_en=June 4`));
  assert.equal(entries[2].newspaperDate,"June 4");
  assert.equal(entries[2].body,"Fleet underway");
  const result={missions:{},...campaignEventFiles(fixture(),uri,entries)};
  let calls=0;
  const pages=await eventPreviews(result,async path=>{
    calls++;assert.equal(path,"file:///Workspace/art/intro.xml");
    return '<Grid><Image Source="{Binding Assets[Map]}"/><ImageBrush ImageSource="{Binding DataContext.Assets[f&amp;g.webp], ElementName=CampaignBookRoot}"/></Grid>';
  },s=>s,()=>false);
  assert.equal(calls,1);
  assert.equal(pages[1].tile,"file:///Workspace/art/news.png");
  assert.deepEqual(pages[1].images,[["map","file:///Workspace/images/map.png"]]);
  assert.deepEqual(pages[2].images,[["f&g","file:///Workspace/slides/f&g.webp"],["map","file:///Workspace/art/map.jpg"]]);
  assert.equal(pages[3].xml,undefined);
});

test("story previews reject unsafe paths and declarations, recover on edit, and respect cancellation",async()=>{
  const links=["art/intro.xml","../art/intro.xml","file:///art/intro.xml","art/map.jpg","art/missing.xml"]
    .map((file,id)=>({id,file,assets:"art",tile:"https://example.com/art/news.png"}));
  const result={missions:{},...campaignEventFiles(fixture(),uri,links)};
  let calls=0,xml='<!DOCTYPE Grid><Grid/>';
  const run=(cancelled=false)=>eventPreviews(result,async()=>{calls++;return xml;},()=>assert.fail("untrusted source"),()=>cancelled);
  assert.deepEqual(await run(true),{});
  assert.equal(calls,0);
  assert.ok((await run())[0].error);
  assert.equal(calls,1);
  xml='<Grid><Image Source="https://example.com/map.png"/></Grid>';
  const fresh=await run();
  assert.equal(fresh[0].xml,xml);
  assert.equal(calls,2);
  assert.deepEqual(fresh[0].images,[]);
  assert.equal(fresh[1].xml,undefined);
});

test("campaign-wide rename targets name tokens once and keeps per-mission defaults distinct",async()=>{
  const campaign=`[Campaign]
Type=Linear
[CampaignSettings]
Settings=Flag,Other
[CampaignSetting_Flag]
Default=True # keep
[Mission1]
MissionFile=a.ini
UnlockByVariableAND=Flag,StringEqual,Flag | Flag,IsTrue
UnlockConditionsJSON={ "persistentEquals": [{"key":"Flag","value":"Flag"}] }
OnCompleteActionJSON={"setPersistentOnComplete":[{"value":true,"key":"Flag"}]}
FilePath_en=art.xml
[Mission2]
MissionFile=a.ini
OnCompletePath_de=story.xaml`;
  const mission=`[CampaignVariables]
Flag = False   # Flag
FlagExtra=True
[Trigger1]
Condition_X_Variable=Flag
Action_VariableSet=Flag,Flag|FlagExtra,False
Name=Flag`;
  const page='<TextBlock Text="CampaignVariables[Flag]"><!-- CampaignVariables[Flag] -->\r\n<Condition Binding="{Binding CampaignVariables[Flag].Bool}" Other="{Binding CampaignVariables[Flag].Exists}"/></TextBlock>';
  const files={"campaign.ini":campaign,"a.ini":mission,"art.xml":page,"story.xaml":page};
  const scan=await variableReport({file:"campaign.ini",uri,...variableUses(parse(campaign),true)},variableLinks(parse(campaign)),
    [{file:"a.ini",uri:"a.ini",...variableUses(parse(mission))}],[["art.xml","art.xml"],["story.xaml","story.xaml"]],async f=>files[f],()=>false);
  const index=scan.report.rows.find(r=>r.file==="a.ini"&&r.role==="Default").index;
  const updates=variableChanges(scan,{kind:"default",index,value:"True"});
  assert.equal(updates.length,1);
  assert.equal(updates[0].position.start,7);
  assert.throws(()=>variableChanges(scan,{kind:"rename",index,value:"flagextra"}),/already/);
  const edits=variableChanges(scan,{kind:"rename",index,value:"UK_Lift_Lost"});
  assert.equal(edits.length,13);
  for(const {file,position:p,text} of edits.reverse()) {
    const rows=files[file].split("\n"),line=rows[p.line];
    assert.equal(line.slice(p.start,p.start+p.width),"Flag");
    rows[p.line]=line.slice(0,p.start)+text+line.slice(p.start+p.width);
    files[file]=rows.join("\n");
  }
  assert.match(files["a.ini"],/UK_Lift_Lost = False   # Flag/);
  assert.match(files["campaign.ini"],/"key":"UK_Lift_Lost","value":"Flag"/);
  assert.match(files["a.ini"],/UK_Lift_Lost,Flag\|FlagExtra,False/);
  assert.equal(files["story.xaml"],page.replaceAll("Binding CampaignVariables[Flag]","Binding CampaignVariables[UK_Lift_Lost]"));
  scan.report.missing.push("missing.ini");
  assert.throws(()=>variableChanges(scan,{kind:"rename",index,value:"New"}),/incomplete/);
});

test("add a campaign variable only to selected mission files, including shared and empty missions",async()=>{
  const campaign=parse([
    "[TaskForceMode]","PortsFile=ports.ini","[Mission1]","Type=FreeEvent","FilePath_en=note.xml",
    ...["a.ini","b.ini","a.ini","c.ini","absent.ini"].map((file,i)=>"[Mission"+(i+2)+"]\nType=Mission\nMissionFile="+file)
  ].join("\n"));
  const source={"a.ini":"[CampaignVariables]\nFlag=True # keep\n\n[Trigger1]\nName=Intro",
    "b.ini":"[General]\nTitle=B\n","c.ini":"[CampaignVariables]\n","ports.ini":"[Ports]"};
  const scan=await variableReport({file:"campaign.ini",uri,...variableUses(campaign,true)},variableLinks(campaign),
    Object.entries(source).map(([file,text])=>({file,uri:file,...variableUses(parse(text))})),
    [["note.xml","note.xml"]],async()=>"<Page/>",()=>false);
  assert.deepEqual(scan.report.missions.map(m=>m.entries),[[2,4],[3],[5],[6]]);
  const create={kind:"create" as const,name:"UK_Supply",value:"3",missions:[0,1,0]};
  const edits=variableChanges(scan,create);
  assert.deepEqual(edits.map(e=>e.file),["a.ini","b.ini"]);
  for(const {file,position:p,text} of edits) {
    const lines=source[file].split("\n");
    assert.equal(p.start,lines[p.line].length);
    lines[p.line]+=text;
    source[file]=lines.join("\n");
  }
  assert.equal(source["a.ini"],"[CampaignVariables]\nFlag=True # keep\nUK_Supply=3\n\n[Trigger1]\nName=Intro");
  assert.equal(source["b.ini"],"[General]\nTitle=B\n\n[CampaignVariables]\nUK_Supply=3\n");
  assert.throws(()=>variableChanges(scan,{...create,name:"flag"}),/already/);
  assert.throws(()=>variableChanges(scan,{...create,missions:[0,3]}),/available/);
  assert.throws(()=>variableChanges(scan,{...create,missions:[]}),/at least one/);
  assert.throws(()=>variableChanges(scan,{...create,value:"1\nFlag=False"}),/single-line/);
  const extend={...create,index:0,name:"Flag",value:"False"};
  assert.throws(()=>variableChanges(scan,extend),/already defined/);
  assert.equal(variableChanges(scan,{...extend,missions:[2]})[0].text,"\nFlag=False");
});
