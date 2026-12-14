using AnchorChain;
using UnityEngine;

namespace Hotreload;

[ACPlugin("crimean-tom.hotreload", "Hotreload", Plugin.Version)]
public sealed class Plugin : IAnchorChainMod
{
    internal const string Version = "0.2.3";

    public void TriggerEntryPoint()
    {
        var host = new GameObject("Hotreload");
        UnityEngine.Object.DontDestroyOnLoad(host);
        host.AddComponent<EncyclopediaReload>();
        Debug.Log("[Hotreload] Loaded.");
    }
}
