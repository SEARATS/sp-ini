using AnchorChain;
using SpCli.Editor;
using UI;
using UnityEngine;

namespace WorkshopEditor;

[ACPlugin("searats.sp-ini.editor", "SP.ini INI Editor", "0.1.0")]
public sealed class Plugin : IAnchorChainMod
{
    public void TriggerEntryPoint()
    {
        if (Application.platform != RuntimePlatform.WindowsPlayer) return;
        var game = Path.GetDirectoryName(Application.dataPath)!;
        MainMenuAction.Register("SpIniEditor", "INI EDITOR", "OPENING EDITOR…",
            () => PortableEditor.LaunchAsync("SP.ini", game, mods =>
            {
                // Activate even when a new player's Mods folder contains no _info.ini yet.
                string marker = Path.Combine(mods, ".sp-ini-launch");
                if (!File.Exists(marker)) File.Open(marker, FileMode.CreateNew, FileAccess.Write).Dispose();
            }));
    }
}
