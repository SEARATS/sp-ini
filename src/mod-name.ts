// Sea Power's FileManager ignores these suffixes when enumerating StreamingAssets.
export const reserved=/(?:original|user|EntityScenes)$/i;

export function modNameError(name:string) {
  if (!name.trim()) return "Enter a mod name.";
  if (name!==name.trim() || name.endsWith(".") || name.length>100 ||
      /[\x00-\x1f<>:"/\\|?*#,;=]/.test(name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name))
    return "Use a Windows folder name of up to 100 characters without INI separators or commas.";
  if (reserved.test(name)) return "Sea Power skips folders ending in original, user or EntityScenes.";
}
