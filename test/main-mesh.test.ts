import assert from "node:assert/strict";
import test from "node:test";
import {TextDocument} from "vscode-languageserver-textdocument";
import {parse} from "../src/ini";
import {Catalog} from "../src/catalog";
import {diagnostics} from "../src/features";
import {diagnosticFixes} from "../src/diagnostic-fixes";
import {moveMainMesh,rootScaleCode} from "../src/main-mesh";
import {entityParts} from "../src/entity-model";

const uri="file:///land_units/truck.ini", catalog=new Catalog();
const document=(s:string)=>TextDocument.create(uri,"ini",3,s);
const warnings=(s:string)=>diagnostics(parse(s),catalog,uri).filter(d=>d.code===rootScaleCode);
const parts=(s:string)=>entityParts(parse(s),new Set()).map(x=>x.part);
const base=["[Models]","ResourcesRoot=truck.obj, CORRECT_OBJ_ORIENTATION","ResourcesMesh=Truck"];
function fix(s:string) {
  const doc=document(s), issues=warnings(s);
  assert.equal(issues.length,1);
  assert.equal(issues[0].severity,2);
  const [action]=diagnosticFixes(doc,parse(s),catalog,issues[0],false);
  assert.equal(action.kind,"quickfix");
  const result=TextDocument.applyEdits(doc,action.edit.changes[uri]);
  assert.deepEqual(warnings(result),[]);
  return result;
}

test("main scale is ignored until the quick fix creates a registered mesh with its own material",()=>{
  const s=[...base,"ResourcesMaterialFolder=paint/","ResourcesMaterial=body.ini ; finish",
    "Scale=2,3,4 ; resize","[Submodels]","MainMesh=Door","[Door]","Parent=Truck","Mesh=door","Scale=3,3,3"].join("\r\n");
  assert.deepEqual(parts(s)[0].scale,[1,1,1]);
  const result=fix(s);
  assert(!result.replaceAll("\r\n","").includes("\n"));
  assert(result.includes("ResourcesRoot=truck.obj, CORRECT_OBJ_ORIENTATION"));
  assert(result.includes("[Submodels]\r\nMainMesh2=Truck\r\nMainMesh=Door"));
  assert(result.includes("[Truck]\r\nMesh=Truck\r\nResourcesMaterialFolder=paint/\r\nMaterial=body.ini ; finish\r\nScale=2,3,4 ; resize"));
  assert.deepEqual(parts(result).map(p=>[p.meshName,p.parent,p.scale]),[
    ["Dummy",undefined,[1,1,1]],["Truck","models",[2,3,4]],["door","truck",[3,3,3]]]);
});

test("legacy registration keeps numbered entries, parent links and comments when a name is occupied",()=>{
  const result=fix([...base,"Scale=2,2,2","NumberOfSubModels=1","SubModel1=Door ; original",
    "[Door]","Mesh=door","Parent=Truck","[Truck]","Other=1","[MainMesh]","Other=2"].join("\n"));
  assert(result.includes("NumberOfSubModels=2"));
  assert(result.includes("SubModel1=MainMesh2"));
  assert(result.includes("SubModel2=Door ; original"));
  assert.equal(parts(result)[2].parent,"mainmesh2");
});

test("right-click refactor works without a scale and refuses dummy or inherited roots",()=>{
  const s=base.join("\n");
  const action=moveMainMesh(document(s),parse(s),2,true);
  assert.equal(action.kind,"refactor.rewrite");
  const [change]=action.edit.documentChanges;
  assert("textDocument" in change && change.textDocument.version===3);
  const result=TextDocument.applyEdits(document(s),change.edits);
  assert(result.includes("[Submodels]\nMainMesh=Truck"));
  assert.equal(moveMainMesh(document(result),parse(result),2,true),undefined);
  const inherited="#!extend other.ini\n"+s;
  assert.equal(moveMainMesh(document(inherited),parse(inherited),3,true),undefined);
  assert.deepEqual(warnings(s+"\nScale=2,2,2 ; sp-ini-ignore "+rootScaleCode),[]);
});
