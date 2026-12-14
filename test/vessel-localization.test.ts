import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { DiagnosticSeverity } from "vscode-languageserver/node";
import { buildCatalog, Catalog } from "../src/catalog";
import { diagnostics } from "../src/features";
import { parse } from "../src/ini";

test("checks the English fallback for the exact vessel ID and its active variants", async t=>{
  const root=await mkdtemp(path.join(os.tmpdir(),"sp-ini-vessel-names-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const mod=path.join(root,"mod"), stock=path.join(root,"stock");
  async function put(dir:string,rel:string,text:string) {
    const file=path.join(dir,rel);
    await mkdir(path.dirname(file),{recursive:true});
    await writeFile(file,text);
  }
  const vessel="[General]\nUnitType=Vessel";
  const variants="[General]\nNumberOfVariants=1\n[Default]\n[Variant1]\n[Variant2]";
  for (const id of ["test","test_85"]) {
    await put(mod,"vessels/"+id+".ini",vessel);
    await put(mod,"vessels/"+id+"_variants.ini",variants);
  }
  const labels="Type=CA,Heavy Cruiser\nDefault=Test class\nVariant1=Test";
  await put(mod,"language_en/vessel_names.ini","[test]\n"+labels);
  await put(mod,"language_cn/vessel_names.ini","[test_85]\n"+labels);
  const roots=[{dir:mod,source:"Workspace"},{dir:stock,source:"Vanilla"}];
  function warnings(cat:Catalog,file:string,text=vessel) {
    return diagnostics(parse(text),cat,pathToFileURL(path.join(mod,"vessels",file+".ini")).href)
      .filter(d=>d.code==="missing-vessel-localization");
  }
  let catalog=await buildCatalog(roots);
  assert.deepEqual(warnings(catalog,"test"),[]);
  const absent=warnings(catalog,"test_85");
  assert.equal(absent.length,1);
  assert.equal(absent[0].severity,DiagnosticSeverity.Warning);
  assert.match(absent[0].message,/\[test_85\].*English vessel_names/);
  assert.deepEqual(warnings(catalog,"test_85_variants",variants),[]);
  assert.deepEqual(warnings(catalog,"test_85","#!extend vessels/test_85.ini\n"+vessel),[]);

  await put(mod,"language_en/vessel_names_ext.ini","[TEST_85]\nDefault=Test refit");
  await put(stock,"language_en/vessel_names/fleet.ini","[test_85]\n"+labels);
  await put(stock,"language_en/vessel_names/fleet.json",JSON.stringify({test_85:{Type:{Abbr:"CA",Full:"Heavy Cruiser"}}}));
  const projectOnly=new Catalog();
  catalog=await buildCatalog(roots,undefined,{index:projectOnly,excludes:file=>file.startsWith(stock)});
  assert.deepEqual(warnings(catalog,"test_85"),[]);
  assert.match(warnings(projectOnly,"test_85")[0].message,/Missing Type for/);
  const missingVariant=warnings(catalog,"test_85_variants",variants);
  assert.equal(missingVariant.length,1);
  assert.equal(warnings(catalog,"test_85_variants",variants.replace("Variant1","variant1")).length,1);
  assert.equal(missingVariant[0].range.start.line,3);
  assert.match(missingVariant[0].message,/Missing Variant1/);

  await put(mod,"language_en/vessel_names/refits.json",JSON.stringify({test_85:{Variant1:{Name:"Test",Class:"Test class"}}}));
  await put(mod,"language_en/vessel_names.ini","[test_85]\nType=CA,\nDefault=\nVariant1=");
  catalog=await buildCatalog(roots);
  assert.match(warnings(catalog,"test_85")[0].message,/Missing Type for/);
  await put(mod,"language_en/vessel_names_ext.ini","[test_85]\nDefault=Test refit\nType=CA,Heavy Cruiser");
  catalog=await buildCatalog(roots);
  assert.deepEqual(warnings(catalog,"test_85"),[]);
  assert.deepEqual(warnings(catalog,"test_85_variants",variants),[]);
});
