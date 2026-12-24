import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import {templates} from "../src/event-templates";
import {storyPage} from "../src/story-page";
import {newStoryPath} from "../src/story-path";
import {pageElements} from "../src/event-xml";
import {graphEdit,graphData} from "../src/campaign-graph";
import {parse} from "../src/ini";

test("every vanilla inspiration generates an attributed, editable starter without stock assets",()=>{
  const sources=new Set<string>(),ids=new Set<string>();
  for (const template of templates) {
    assert.ok(!ids.has(template.id) && template.sources.length);
    ids.add(template.id);
    for (const {path:source} of template.sources) {
      assert.match(source,/^campaigns\/[^/]+\/art\/[^/]+\.xml$/);
      assert.ok(!sources.has(source));
      sources.add(source);
      const choice={id:template.id,source};
      const xml=storyPage(choice,"Daily & Register",'"News" <today>');
      assert.ok(xml.split("\n")[0].includes(source));
      assert.match(xml,/Daily &amp; Register/);
      assert.match(xml,/&quot;News&quot; &lt;today&gt;/);
      assert.doesNotMatch(xml,/\{Binding/);
      const tags=pageElements(xml);
      assert.equal(tags[0].tag,"Viewbox");
      const names=tags.flatMap(t=>t.fields.has("x:Name") ? [t.fields.get("x:Name")] : []).map(s=>xml.slice(s.start,s.end));
      assert.equal(names.length,new Set(names).size);
      if (template.photo) {
        const illustrated=storyPage({...choice,image:"local_picture"},"Title");
        assert.match(illustrated,/Source="\{Binding Assets\[local_picture\]\}"/);
        assert.doesNotMatch(illustrated,/ImagePlaceholder/);
      }
    }
  }
  assert.equal(sources.size,109);
});

test("template selection validates the source, image binding and user-supplied XML text",()=>{
  const t=templates[0],choice={id:t.id,source:t.sources[0].path};
  assert.throws(()=>storyPage({...choice,id:"unknown"},"News"));
  assert.throws(()=>storyPage({...choice,source:"x --> <Grid/>"},"News"));
  assert.throws(()=>storyPage({...choice,image:"../other"},"News"));
  assert.throws(()=>storyPage({...choice,image:'a]}" />'},"News"));
  assert.match(storyPage(choice,"{Binding X}"),/Text="\{\}\{Binding X\}"/);
});

test("story files must be new local XML files inside the campaign",async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),"sp-story-"));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const base="campaigns/My campaign",file=base+"/art/My event.xml";
  const target=await newStoryPath(root,base,file);
  assert.equal(target,path.join(root,"art","My event.xml"));
  const doc=parse("");
  const [edit]=graphEdit(doc,{kind:"append",type:"FreeEvent",name:"News",file,parents:[],unlocked:true},"\n",base);
  assert.equal(graphData(parse(edit.text)).entries[0].file,file);
  assert.ok(edit.text.includes("AssetsPath_en="+base+"/art"));
  await fs.mkdir(path.dirname(target));
  await fs.writeFile(target,"keep");
  await assert.rejects(newStoryPath(root,base,file),/already exists/);
  assert.equal(await fs.readFile(target,"utf8"),"keep");
  for (const other of ["../other.xml","art/../other.xml","art/./file.xml","art/file.ini","art/NUL.xml","art/f.xml:stream","art/f.xml/"])
    await assert.rejects(newStoryPath(root,base,base+"/"+other));
  await assert.rejects(newStoryPath(root,base,"campaigns/Other/art/test.xml"));
  await fs.symlink(path.join(root,"art"),path.join(root,"redirect"),"junction");
  await assert.rejects(newStoryPath(root,base,base+"/redirect/new.xml"),/links/);
});

test("similar story pages share a template while retaining the selected source",()=>{
  const families=templates.map(t=>t.sources.map(s=>s.variant));
  for (const similar of [["intro","ending"],["weekly","cover"],["broadsheet","gazette","tabloid"],
    ["wire","signal","flash","intercept"],["sitrep","intel","logistics","guidance","orders"],
    ["citation","surrender"],["notice","communique","complete"]]) {
    assert.ok(families.some(f=>similar.every(v=>f.includes(v))),similar.join(", "));
  }
  const forms=templates.map(t=>storyPage({id:t.id,source:t.sources[0].path},"Title"));
  assert.equal(new Set(forms.map(xml=>xml.slice(xml.indexOf("<Viewbox")))).size,forms.length);
});
