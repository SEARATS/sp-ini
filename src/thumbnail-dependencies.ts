// VS Code percent-encodes the Windows drive colon. Node's file URLs do not.
const key=(uri:string)=>uri.toLowerCase().replace(/^file:\/\/\/([a-z])%3a/,"file:///$1:");
export function thumbnailAffected(files:string[]|undefined,changed?:string[]) {
  if (!changed?.length || !files?.length) return true;
  const keys=new Set(changed.map(key));
  return files.some(uri=>keys.has(key(uri)));
}
