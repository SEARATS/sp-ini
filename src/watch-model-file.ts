import * as vscode from "vscode";
import {relative} from "node:path";

/** Coalesce a writer's delete/create sequence while invalidating earlier reads immediately. */
export function watchModelFile(uri: vscode.Uri, reload: vscode.Event<void>, invalidate: () => void, read: () => void) {
  const folder = vscode.Uri.joinPath(uri,"..");
  const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder,"*"));
  let timer: ReturnType<typeof setTimeout>;
  function schedule(changed?: vscode.Uri) {
    if (changed && relative(uri.fsPath,changed.fsPath)) return;
    invalidate();
    clearTimeout(timer);
    timer = setTimeout(read,200);
  }
  watcher.onDidChange(schedule);
  watcher.onDidCreate(schedule);
  watcher.onDidDelete(schedule);
  return vscode.Disposable.from(watcher,reload(()=>schedule()),{dispose:()=>clearTimeout(timer)});
}
