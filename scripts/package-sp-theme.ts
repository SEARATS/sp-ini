import { copyFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { createVSIX } from "@vscode/vsce";
import { generateIcon } from "./icon";

async function buildTheme() {
  const cwd = resolve(__dirname, "../sp-theme");
  const output = resolve(__dirname, "../dist/dev/sp-theme.vsix");
  await mkdir(resolve(__dirname, "../dist/dev"), { recursive: true });
  await generateIcon(true);
  await copyFile(resolve(__dirname, "../LICENSE"), resolve(cwd, "LICENSE"));
  await createVSIX({ cwd, packagePath: output, dependencies: false });
  console.log(output);
}

buildTheme().catch(error => { console.error(error); process.exitCode = 1; });
