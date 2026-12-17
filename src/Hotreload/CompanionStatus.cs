using UnityEngine;
using Newtonsoft.Json;

namespace Hotreload;

// One-way heartbeat. No game resources or commands cross this boundary.
internal sealed class CompanionStatus
{
    private float next;
    private string result = "idle";
    private bool warned;
    private string session = Guid.NewGuid().ToString("N");
    private readonly List<Receipt> recent = new();
    private readonly Dictionary<string, long> batch = new(StringComparer.OrdinalIgnoreCase);

    private sealed class Receipt
    {
        public string path = "";
        public long modified;
        public long completed;
        public string outcome = "";
        public string message = "";
    }

    internal void Begin(IEnumerable<string> paths)
    {
        batch.Clear();
        foreach (var path in paths.Take(64))
        {
            try { batch[path] = new DateTimeOffset(File.GetLastWriteTimeUtc(path)).ToUnixTimeMilliseconds(); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }

    internal void Complete(string outcome, string message = "")
    {
        recent.RemoveAll(item => batch.ContainsKey(item.path));
        long completed = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        foreach (var pair in batch)
            recent.Add(new Receipt {path = pair.Key, modified = pair.Value, completed = completed,
                outcome = outcome, message = message.Substring(0, Math.Min(message.Length, 500))});
        if (recent.Count > 64) recent.RemoveRange(0, recent.Count - 64);
        batch.Clear();
        Publish(outcome);
    }

    private static void Write(string path, string text)
    {
        File.WriteAllText(path + ".tmp", text);
        if (File.Exists(path)) File.Replace(path + ".tmp", path, null);
        else File.Move(path + ".tmp", path);
    }

    internal void Publish(string? outcome = null)
    {
        float now = Time.realtimeSinceStartup;
        if (outcome == null && now < next) return;
        next = now + 5f;
        if (outcome != null) result = outcome;
        if (outcome is "idle" or "watching" or "closed")
        {
            session = Guid.NewGuid().ToString("N");
            batch.Clear();
            recent.Clear();
        }
        try
        {
            string root = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            if (string.IsNullOrEmpty(root)) return;
            string dir = Directory.CreateDirectory(Path.Combine(root, "SeaPowerHotreload")).FullName;
            long timestamp = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            // Keep the original heartbeat readable by released extensions.
            Write(Path.Combine(dir, "status.tsv"), string.Join("\t", "1", Plugin.Version,
                timestamp.ToString(System.Globalization.CultureInfo.InvariantCulture), result));
            Write(Path.Combine(dir, "results.json"), JsonConvert.SerializeObject(new { session, timestamp, recent }));
            warned = false;
        }
        catch (Exception ex)
        {
            if (!warned) Debug.LogWarning($"[Hotreload] Unable to publish status: {ex.Message}");
            warned = true;
        }
    }
}
