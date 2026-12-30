import test from "node:test";
import {campaignTest} from "../src/event-render";
import assert from "node:assert/strict";
import {pageElements,pageEdits,bodyKey,campaignResource,imageKey,encodeXml} from "../src/event-xml";

test("event previews distinguish missing campaign flags from false flags",()=>{
  const exists=campaignTest("{Binding CampaignVariables[UK01Defeat].Exists}","True");
  const lost=campaignTest("{Binding CampaignVariables[UK01Defeat].Bool}","False");
  assert.equal(lost.name,"UK01Defeat");
  assert.deepEqual([undefined,false,true].map(exists.matches),[false,true,true]);
  assert.deepEqual([undefined,false,true].map(lost.matches),[false,true,false]);
  assert.equal(campaignTest("{Binding CampaignVariables[X].Bool, Converter=Other}","True"),undefined);
  assert.equal(campaignTest("{Binding CampaignVariables[X].Bool}","Maybe"),undefined);
});

const original=[
  '<?xml version="1.0"?>',
  '<Viewbox xmlns:x="urn:test"><Grid>',
  '<!-- <TextBlock Text="skip" /> -->',
  '<TextBlock x:Name="Heading" Text = \'News &amp; reports\' FontSize="40"/>',
  '<TextBlock><Run Text="a > b"/><LineBreak/><Run>More news</Run></TextBlock>',
  '<Image Source="{Binding Assets[photo]}"/>',
  '</Grid></Viewbox>'
].join("\r\n");

test("event XML pairs attributes and simple text with their original UTF-16 spans",()=>{
  const xml=original.replace("skip","🚢");
  const items=pageElements(xml);
  assert.deepEqual(items.map(item=>item.tag),["Viewbox","Grid","TextBlock","TextBlock","Run","LineBreak","Run","Image"]);
  assert.equal(items[3].fields.has(bodyKey),false);
  const {start,end}=items[4].fields.get("Text");
  assert.equal(xml.slice(start,end),"a > b");
  assert.equal(xml.slice(items[2].start,items[2].end),xml.split("\r\n")[3]);
});

test("multi-field event edit preserves comments, CRLF, formatting and nested markup",()=>{
  const edits=pageEdits(original,[
    {index:6,key:bodyKey,value:"Dispatch <1>"},
    {index:2,key:"Text",value:"Today's news\nA & B"},
    {index:7,key:"Source",value:"{Binding Assets[harbour]}"}
  ]);
  let actual=original;
  for (const edit of edits.sort((a,b)=>b.start-a.start))
    actual=actual.slice(0,edit.start)+edit.text+actual.slice(edit.end);
  assert.equal(actual,original.replace("News &amp; reports","Today&apos;s news&#10;A &amp; B")
    .replace("More news","Dispatch &lt;1&gt;").replace("[photo]","[harbour]"));
  assert.equal(encodeXml('🚢\r\n"\t'),"🚢&#10;&quot;&#9;");
});

test("event edits reject missing and duplicate targets, namespaces and invalid XML text",()=>{
  const change={index:2,key:"Text",value:"Changed"};
  for (const edit of [{...change,index:10},{...change,key:"Other"},{...change,value:"bad\x00"},
    {...change,key:"xmlns:x",index:0}]) assert.throws(()=>pageEdits(original,[edit]));
  assert.throws(()=>pageEdits(original,[change,change]));
  for (const text of ['<!DOCTYPE Grid><Grid/>','<TextBlock Text="x" Text="y"/>','<Grid x="','<!-- unfinished','<Grid !!!>'])
    assert.throws(()=>pageElements(text));
  assert.equal(pageElements("<Grid><![CDATA[<Test/>]]></Grid>").length,1);
});

test("event image bindings and navigation stay within campaign paths",()=>{
  assert.equal(imageKey("{Binding Assets[galtieri_balcony]}"),"galtieri_balcony");
  assert.equal(imageKey("photo.jpg"),"photo.jpg");
  assert.equal(campaignResource("campaigns\\Argentina\\art\\slide.xml"),"campaigns/Argentina/art/slide.xml");
  assert.equal(campaignResource("campaigns/Argentina/art/"),"campaigns/Argentina/art");
  for (const s of ["campaigns/../outside/one.xml","campaigns/a/../secret.xml","campaigns/a/.. /bad.xml",
    "campaigns/a//slide.xml","campaigns/a/C:/image.xml","https://example.org/file.xml","/absolute.xml"])
    assert.equal(campaignResource(s),undefined);
});
