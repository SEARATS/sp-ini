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
    private readonly Dictionary<string,List<string>> messages = new(StringComparer.OrdinalIgnoreCase);

    private sealed class Receipt
    {
        public string path = "";
        public long modified;
        public long completed;
        public string outcome = "";
        public string message = "";
        public string[] errors = Array.Empty<string>();
    }

    internal void Begin(IEnumerable<string> paths)
    {
        batch.Clear();
        messages.Clear();
        foreach (var path in paths)
        {
            try { batch[path] = new DateTimeOffset(File.GetLastWriteTimeUtc(path)).ToUnixTimeMilliseconds(); }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }
    }

    // Listen only on the main thread during the synchronous reload. Do not forward
    // stack traces, unrelated log traffic or commands through the companion.
    internal void Observe(string text, string trace, LogType kind)
    {
        if (kind is not (LogType.Error or LogType.Exception or LogType.Assert)
            || batch.Count == 0 || string.IsNullOrWhiteSpace(text)) return;
        string line = text.Substring(0, Math.Min(500, text.Length)).Replace('\\', '/').Trim();
        var paths = batch.Keys.Where(path => LocalModWatcher.HasExtension(path, ".ini"));
        var exact = paths.Where(path => line.IndexOf(path.Replace('\\', '/'), StringComparison.OrdinalIgnoreCase) >= 0).ToArray();
        var matches = exact.Length != 0 ? exact : paths.Where(path =>
            MentionsFile(line, Path.GetFileName(path))).ToArray();
        string? target = matches.Length == 1 ? matches[0] : null;
        if (matches.Length == 0 && batch.Count == 1 && line.IndexOf(".ini", StringComparison.OrdinalIgnoreCase) < 0)
            target = paths.FirstOrDefault();
        if (target == null) return;
        if (!messages.TryGetValue(target, out var list)) messages[target] = list = new();
        if (list.Count < 12 && !list.Contains(line)) list.Add(line);
    }

    private static bool MentionsFile(string text, string name)
    {
        int index = text.IndexOf(name, StringComparison.OrdinalIgnoreCase);
        if (index < 0) return false;
        static bool Part(char c) => char.IsLetterOrDigit(c) || c is '_' or '-' or '.';
        return (index == 0 || !Part(text[index - 1])) &&
            (index + name.Length == text.Length || !Part(text[index + name.Length]));
    }

    internal void Complete(string outcome, string message = "")
    {
        recent.RemoveAll(item => batch.ContainsKey(item.path));
        long completed = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        // Bound the published history only after matching errors against the entire batch.
        foreach (var pair in batch.OrderBy(pair => messages.ContainsKey(pair.Key)))
            recent.Add(new Receipt {path = pair.Key, modified = pair.Value, completed = completed,
                outcome = outcome, message = message.Substring(0, Math.Min(message.Length, 500)),
                errors = messages.TryGetValue(pair.Key, out var list) ? list.ToArray() : Array.Empty<string>()});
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
