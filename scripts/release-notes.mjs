// Short release notes from the CHANGELOG, in the same form as Keel's: the GitHub release and the Discord post show this text.
// Usage: node scripts/release-notes.mjs 1.1.0 [CHANGELOG.md]
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

const REPO="https://github.com/SEARATS/sp-ini";
const HIDDEN=["under the hood"];
// One Discord embed takes 4096 characters.
const LIMIT=2800;

/** The bold title of a bullet, else its first sentence. */
export function bulletTitle(line) {
  const text=line.slice(2).trim();
  const title=text.match(/^\*\*(.+?)\*\*(?=:|\s*$|\s+[-(])/)?.[1] ?? text.match(/^.+?[^\d\s]\.(?=\s+[A-Z*`[])/)?.[0] ?? text;
  // Relative links only work inside the repo.
  return title.replace(/\[([^\]]+)\]\((?!https?:)[^)]*\)/g,"$1").replace(/[.:]$/,"");
}

/** Release notes of one version, or undefined when the CHANGELOG has no bullets for it. */
export function releaseNotes(changelog,version) {
  const section=changelog.replaceAll("\r","").split(/^## /m).slice(1).find(text=>text.split(/\s/,1)[0]===version);
  if (!section) return undefined;
  const [heading,...body]=section.split("\n");
  const groups=[{name:"",items:[]}];
  for (const line of body) {
    if (line.startsWith("### ")) groups.push({name:line.slice(4).trim(),items:[]});
    else if (line.startsWith("- ")) groups.at(-1).items.push(bulletTitle(line));
  }
  if (!groups.some(group=>group.items.length)) return undefined;
  // "1.2.0 - 2026-12-30 - what it is about"
  const summary=heading.split(/\s+[-–]\s+/).slice(2).join(" - ").trim();
  let text=`**Sea Power INI ${version}**${summary ? ": "+summary : ""}\n`;
  let left=0;
  for (const {name,items} of groups) {
    if (!items.length || HIDDEN.includes(name.toLowerCase())) continue;
    let block=name ? `\n**${name}**\n` : "\n";
    let shown=0;
    for (const item of items) {
      const line=`- ${item}\n`;
      if (text.length+block.length+line.length>LIMIT) break;
      block+=line;
      shown++;
    }
    left+=items.length-shown;
    if (shown) text+=block;
  }
  if (left) text+=`- and ${left} more in the full list\n`;
  return `${text}\n[All changes](${REPO}/blob/v${version}/CHANGELOG.md)\n\nAGPL-3.0: source on GitHub.\n`;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [version,file="CHANGELOG.md"]=process.argv.slice(2);
  const notes=releaseNotes(readFileSync(file,"utf8"),version);
  if (!notes) {
    console.error(`${file} has no notes under '## ${version}': cut the release first (docs/release-process.md).`);
    process.exit(1);
  }
  process.stdout.write(notes);
}
