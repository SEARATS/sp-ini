import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { watch } from "node:fs";
import { buildFbx } from "./build-fbx";
import { generateIcon } from "./icon";
import { marked } from "marked";
const root = path.resolve(__dirname, "..");
process.chdir(root);

function developmentRevision() {
  const git=(...args:string[])=>execFileSync("git",args,{cwd:root,encoding:"utf8",stdio:["ignore","pipe","ignore"]}).trim();
  try {
    const revision=git("rev-parse","--short","HEAD");
    const branch=git("branch","--show-current") || "detached";
    const dirty=git("status","--porcelain","--untracked-files=normal") ? " (modified)" : "";
    return branch+" @ "+revision+dirty;
  } catch { return "revision unavailable"; }
}

// Render the bundled docs once. Screenshots stay at their pinned GitHub URLs.
async function buildManual() {
  const index=await fs.readFile("docs/manual.md","utf8");
  const chapters=[...index.matchAll(/\[\d+\. [^\]]+\]\((manual\/[\w-]+\.md)\)/g)].map(m=>m[1]);
  if (!chapters.length) throw Error("No manual chapters found");
  const pages=await Promise.all(["manual.md",...chapters,"gallery.md"].map(async file=>{
    const source=await fs.readFile(path.join("docs",file),"utf8");
    const html=marked.parse(source,{async:false}).replaceAll("<img ","<img loading=\"lazy\" ");
    return `<template data-page="${file}">${html}</template>`;
  }));
  await fs.mkdir("dist",{recursive:true});
  await fs.writeFile("dist/manual.html",pages.join("\n"));
}

async function compile() {
  const version=developmentRevision();
  await Promise.all([
    generateIcon(),
    buildManual(),
    buildFbx(),
    build({ entryPoints: ["src/extension.ts", "src/server.ts", "src/preview-stdio.ts", "src/mcp.ts", "src/pspad.ts", "src/generate.ts", "src/lint.ts"], outdir: "dist",
      bundle: true, platform: "node", target: "node18", external: ["vscode"],
      define:{__SP_INI_REVISION__:JSON.stringify(version)} }),
    build({ entryPoints: ["test/fbx-reload-smoke.ts", "test/preview-smoke.ts", "test/stock-smoke.ts", "test/vscode-smoke.ts", "scripts/gallery/capture.ts"],
      outdir: "dist/dev", entryNames: "[name]", bundle: true, platform: "node", target: "node18", external: ["vscode"] }),
    build({ entryPoints: ["src/manual-viewer.ts","src/scenario-viewer.ts","src/event-viewer.ts","src/campaign-viewer.ts","src/local-mod-viewer.ts","src/obj-viewer.ts","src/kitbash-viewer.ts","src/unit-card-viewer.ts","src/export-viewer.ts","src/ini-form-viewer.ts","src/imports-viewer.ts","src/analysis-settings-viewer.ts","src/batch-review-viewer.ts"], outdir: "dist", bundle: true, minify: true, target: "chrome114" })
  ]);
  // The published blurhash package omits the MIT notice from woltapp/blurhash/License.md.
  const licenses = ["blurhash\n"+await fs.readFile("scripts/blurhash-LICENSE.txt","utf8")];
  for (const name of ["world-atlas","topojson-client","diff","three","yaml","@vscode/codicons","@modelcontextprotocol/sdk","zod","three-mesh-bvh"]) {
    const root = path.join("node_modules", name);
    const file = (await fs.readdir(root)).find(f => /^licen[sc]e(?:$|[.-])/i.test(f));
    if (file) licenses.push(name+"\n"+await fs.readFile(path.join(root,file),"utf8"));
  }
  let from=root;
  for(const name of ["d3-geo","d3-array","internmap"]) {
    from=path.resolve(path.dirname(require.resolve(name,{paths:[from]})),"..");
    licenses.push(name+"\n"+await fs.readFile(path.join(from,"LICENSE"),"utf8"));
  }
  await fs.writeFile("dist/third-party-licenses.txt",licenses.join("\n\n"));
  await fs.copyFile("src/export_referenced_meshes.py", "dist/export_referenced_meshes.py");
  for (const file of ["codicon.css","codicon.ttf"]) {
    await fs.copyFile("node_modules/@vscode/codicons/dist/" + file, "dist/" + file);
  }
  await fs.copyFile("node_modules/@vscode/codicons/LICENSE-CODE", "dist/codicon-code-LICENSE.txt");
  await fs.copyFile("node_modules/three/LICENSE", "dist/three-LICENSE.txt");
  await fs.copyFile("node_modules/pngjs/LICENSE", "dist/pngjs-LICENSE.txt");
  await fs.copyFile("node_modules/jpeg-js/LICENSE", "dist/jpeg-js-LICENSE.txt");
}

async function main() {
  if (!process.argv.includes("--watch")) return compile();
  let timer, running = false, pending = false;
  async function rebuild() {
    pending = true;
    if (running) return;
    running = true;
    do {
      pending = false;
      try {
        await compile();
        await fs.writeFile("dist/.dev-build", String(Date.now()));
      } catch (error) { console.error(error.message); }
    } while (pending);
    running = false;
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(rebuild, 180); }
  watch("src", { recursive: true }, schedule);
  watch("docs", { recursive: true }, (_,file)=>{if(file?.endsWith(".md"))schedule();});
  watch(".", (_, file) => {
    if (["language.json", "syntax.json", "package.json", "pnpm-lock.yaml"].includes(file)) schedule();
  });
  await rebuild();
}
main().catch(error => { console.error(error); process.exitCode = 1; });
