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
            () => PortableEditor.LaunchAsync("SP.ini", game));
    }
}
