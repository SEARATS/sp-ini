import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as os from "node:os";
import { fileURLToPath } from "node:url";

const defaultOrder = ["projectRoot","data","resources","mirror","localMods","installedMods","userMods","workshop","game"] as const;
type SourceId = typeof defaultOrder[number];
type SearchSources = Partial<Record<SourceId,boolean>> & {order?: string[]};
export function orderedSources(order?: string[]): SourceId[] {
  const known: readonly string[] = defaultOrder;
  const overrides = Array.isArray(order) ? order.filter((id): id is SourceId=>known.includes(id)) : [];
  return [...new Set([...overrides,...defaultOrder])];
}
export interface SearchOptions {
  imports?: {onlyProject?:boolean; projects?: string[]; excludeFromAnalysis?: string[]};
  dllMods?:import("./dll-mods").DllSettings;
  search?: SearchSources;
  searchPaths?: {directory?: string; resourcesSubdirectory?: string; dataSubdirectory?: string};
  localModDirectories?: string[];
  workshopDirectories?: string[];
  gameDirectory?: string;
}
export interface ContentRoot {
  dir: string;
  source: string;
  omit?: string[];
  origin?: SourceId;
  dllOnly?:boolean;
}

export function within(root:string, full:string) {
  const rel=path.relative(root,full);
  return rel!==".." && !rel.startsWith(".."+path.sep) && !path.isAbsolute(rel);
}

function nestedImports(project:string, imports:SearchOptions["imports"], folders:string[]) {
  return [...new Set([...folders,...imports?.projects ?? []])].filter(dir=>path.isAbsolute(dir) && within(project,dir) && path.relative(project,dir)!=="");
}

// An imported parent can surround the project being edited. Keep that project's own files.
export function analysisScope(options:SearchOptions, project?:string, content:ContentRoot[]=[], folders:string[]=[]) {
  if (options.imports?.onlyProject && project) {
    const nested=nestedImports(project,options.imports,folders);
    return {active:false,excludes:(file:string)=>!within(project,file) || nested.some(dir=>within(dir,file))};
  }
  const disabled=(options.imports?.excludeFromAnalysis ?? []).filter(dir=>path.isAbsolute(dir) && (!project || path.relative(dir,project)!==""));
  const boundaries=disabled.map(dir=>({dir,excluded:true}));
  const projects=[project,...options.imports?.projects ?? [],...content.filter(r=>r.source==="Workspace" || isModImport(r)).map(r=>r.dir)];
  for (const dir of projects) {
    if (dir && disabled.some(p=>within(p,dir)) && !boundaries.some(b=>path.relative(b.dir,dir)==="")) boundaries.push({dir,excluded:false});
  }
  boundaries.sort((a,b)=>b.dir.length-a.dir.length);
  return {excludes:(file:string)=>boundaries.find(b=>within(b.dir,file))?.excluded ?? false,active:disabled.length>0};
}

export function isModImport(root:ContentRoot) {
  return !root.dllOnly && ["localMods","installedMods","userMods","workshop","game"].includes(root.origin);
}

async function children(dir) {
  try { return await fs.readdir(dir, { withFileTypes: true }); }
  catch (error) {
    if (["ENOENT", "ENOTDIR", "EACCES", "EPERM", "EBUSY"].includes(error.code)) return [];
    throw error;
  }
}

export function userModsFolder(profile = process.env.USERPROFILE) {
  return profile && path.join(profile, "AppData/LocalLow/Triassic Games/Sea Power/Mods");
}

export function workshopTitle(info:string) {
  let section="", fallback="";
  for (const raw of info.split(/\r\n|\n|\r/)) {
    const line=raw.trim(), header=/^\[([^\]]+)\]/.exec(line);
    if (header) { section=header[1].trim().toLowerCase(); continue; }
    const title=/^name\s*=\s*(.+)$/i.exec(line)?.[1].trim();
    if (!title) continue;
    if (section==="language_en") return title;
    if (!section || section.startsWith("language_")) fallback ||= title;
  }
  return fallback;
}

export function containingGame(uri: string): string | undefined {
  if (!uri.startsWith("file:")) return;
  let dir = fileURLToPath(uri);
  while (path.dirname(dir) !== dir) {
    const parent = path.dirname(dir);
    if (path.basename(dir).toLowerCase() === "streamingassets" && path.basename(parent).toLowerCase() === "sea power_data")
      return path.dirname(parent);
    dir = parent;
  }
}

// VS Code file URIs can supply c:\ where Steam supplies C:\. Preserve
// discovery order and distinct source roles, but visit each installation once.
function distinctDirectories(dirs: Iterable<string>) {
  const paths=new Map<string,string>();
  for (const dir of dirs) {
    if (!dir) continue;
    const full=path.resolve(dir), key=process.platform==="win32" ? full.toLowerCase() : full;
    if (!paths.has(key)) paths.set(key,full);
  }
  return paths.values();
}

async function roots(options: SearchOptions = {}, folders: {uri:string}[] = [], documentGames: string[] = [], watchParents?: Set<string>) {
  const search = options.search || {}, result: ContentRoot[] = [];
  const workspaces = folders.filter(f => f.uri.startsWith("file:")).map(f => fileURLToPath(f.uri));
  const resolvePaths = (parents: string[], setting: string) => path.isAbsolute(setting)
    ? [path.resolve(setting)] : parents.map(dir => path.resolve(dir,setting));
  const settings = options.searchPaths || {};
  const only=options.imports?.onlyProject, primary=workspaces[0];
  if (only && !primary) return [];
  const projects=only ? [primary] : [...workspaces];
  for (const dir of only ? [] : options.imports?.projects ?? []) {
    if (path.isAbsolute(dir) && !projects.some(p=>path.relative(p,dir)==="")) projects.push(dir);
  }
  const parents = resolvePaths(projects,settings.directory?.trim() || "Assets");
  const resources = new Set(resolvePaths(parents,settings.resourcesSubdirectory?.trim() || "Resources"));
  const data = new Set(resolvePaths(parents,settings.dataSubdirectory?.trim() || "StreamingAssets"));
  const projectPaths = [...new Set([...resources,...data,...resolvePaths(projects,"Assets/Resources"),...resolvePaths(projects,"Assets/StreamingAssets")])];
  const order = orderedSources(search.order);
  const sorted = () => result.sort((a,b)=>order.indexOf(a.origin)-order.indexOf(b.origin));
  const add = (dir: string, source: string, origin: SourceId) => {
    if (dir && path.isAbsolute(dir)) result.push({dir:path.resolve(dir), source,origin});
  };
  const addChildren = async (dir, label, origin: SourceId, accept: (name:string) => boolean = () => true) => {
    watchParents?.add(dir);
    for (const item of await children(dir)) {
      if (item.isDirectory() && accept(item.name)) add(path.join(dir, item.name), label + " " + item.name, origin);
    }
  };
  for (const dir of projects) {
    const omit=[...projectPaths.filter(p=>within(dir,p)),...projects.filter(p=>path.relative(dir,p)!=="" && within(dir,p))];
    if (search.projectRoot !== false) result.push({dir,source:"Workspace",origin:"projectRoot",omit});
    if (search.mirror !== false) result.push({dir,source:"Unity mirror",origin:"mirror",omit});
  }
  if (search.data !== false) for (const dir of data) add(dir,"Data","data");
  if (search.resources !== false) for (const dir of resources) add(dir,"Resources","resources");
  if (only) {
    const nested=nestedImports(primary,options.imports,workspaces);
    return sorted().filter(r=>within(primary,r.dir) && !nested.some(dir=>within(dir,r.dir)))
      .map(r=>({...r,omit:[...r.omit ?? [],...nested]}));
  }
  if (search.localMods !== false) for (const dir of options.localModDirectories || []) add(dir, "Local " + path.basename(dir),"localMods");
  const addUserMods = async () => {
    const mods=userModsFolder();
    if (search.userMods !== false && mods)
      await addChildren(mods, "User mod","userMods");
  };
  if (search.game === false && search.workshop === false && search.installedMods === false) {
    await addUserMods();
    return sorted();
  }

  const steam = [process.env.STEAM_DIR, process.env["ProgramFiles(x86)"] && path.join(process.env["ProgramFiles(x86)"], "Steam"),
    path.join(os.homedir(), ".steam/steam"), path.join(os.homedir(), ".local/share/Steam"),
    path.join(os.homedir(), "Library/Application Support/Steam")].filter(Boolean);
  const libraries = new Set(steam);
  for (const dir of steam) {
    const vdf = await fs.readFile(path.join(dir, "steamapps/libraryfolders.vdf"), "utf8").catch(() => "");
    for (const match of vdf.matchAll(/"path"\s*"([^"]+)"/gi)) libraries.add(match[1].replaceAll("\\\\", "\\"));
  }
  const explicit = options.gameDirectory || process.env.SEA_POWER_DIR;
  const games = explicit ? [explicit] : distinctDirectories([
    ...documentGames, ...folders.map(folder=>containingGame(folder.uri)).filter(Boolean),
    ...[...libraries].map(dir => path.join(dir, "steamapps/common/Sea Power"))
  ]);
  const vanilla = [];
  const workshops = new Set(options.workshopDirectories || []);
  for (const game of games) {
    const assets = path.join(game, "Sea Power_Data/StreamingAssets");
    if (search.installedMods !== false) await addChildren(assets, "Installed mod","installedMods", name => name.toLowerCase() !== "original");
    const plugins=path.join(game,"BepInEx/plugins");
    if (search.installedMods!==false && (await fs.stat(plugins).catch(()=>undefined))?.isDirectory())
      result.push({dir:plugins,source:"Installed DLLs",origin:"installedMods",dllOnly:true});
    const original = path.join(assets,"original");
    if (search.game !== false && (await fs.stat(original).catch(()=>undefined))?.isDirectory()) vanilla.push(original);
    workshops.add(path.resolve(game, "../../workshop/content/1286220"));
  }
  await addUserMods();
  if (search.workshop !== false) {
    for (const lib of libraries) workshops.add(path.join(lib, "steamapps/workshop/content/1286220"));
    for (const dir of distinctDirectories(workshops)) {
      watchParents?.add(dir);
      const items=(await children(dir)).filter(item=>item.isDirectory() && /^\d+$/.test(item.name));
      const titles=await Promise.all(items.map(item=>fs.readFile(path.join(dir,item.name,"_info.ini"),"utf8").then(workshopTitle,()=>"")));
      items.forEach((item,i)=>add(path.join(dir,item.name),
        titles[i] ? `Workshop ${titles[i]} (${item.name})` : `Workshop ${item.name}`,"workshop"));
    }
  }
  vanilla.forEach(dir => add(dir, "Vanilla","game"));
  return sorted();
}

export { children, roots };
