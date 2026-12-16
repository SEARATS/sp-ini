using UnityEngine;

namespace Hotreload;

// One-way heartbeat. No game resources or commands cross this boundary.
internal sealed class CompanionStatus
{
    private float next;
    private string result = "idle";
    private bool warned;

    internal void Publish(string? outcome = null)
    {
        float now = Time.realtimeSinceStartup;
        if (outcome == null && now < next) return;
        next = now + 5f;
        if (outcome != null) result = outcome;
        try
        {
            string root = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (string.IsNullOrEmpty(root)) return;
            string dir = Directory.CreateDirectory(Path.Combine(root, "SeaPowerHotreload")).FullName;
            string path = Path.Combine(dir, "status.tsv");
            string record = string.Join("\t", "1", Plugin.Version, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds().ToString(System.Globalization.CultureInfo.InvariantCulture), result);
            File.WriteAllText(path + ".tmp", record);
            if (File.Exists(path)) File.Replace(path + ".tmp", path, null);
            else File.Move(path + ".tmp", path);
            warned = false;
        }
        catch (Exception ex)
        {
            if (!warned) Debug.LogWarning($"[Hotreload] Unable to publish status: {ex.Message}");
            warned = true;
        }
    }
}
