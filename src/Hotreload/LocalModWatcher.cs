using System.Collections.Concurrent;

namespace Hotreload;

internal sealed class LocalModWatcher : IDisposable
{
    private readonly List<FileSystemWatcher> watchers = new();
    private static readonly HashSet<string> Images = new(StringComparer.OrdinalIgnoreCase)
        { ".png", ".jpg", ".jpeg", ".dds", ".tga", ".bmp", ".gif", ".webp" };

    internal ConcurrentQueue<(string FullPath, string RelativePath)> Changes { get; } = new();
    private int reconcile;
    internal bool TakeReconcile() => Interlocked.Exchange(ref reconcile, 0) != 0;
    internal ConcurrentQueue<string> Errors { get; } = new();
    internal static bool IsImage(string path) => Images.Contains(Path.GetExtension(path));
    internal static bool HasExtension(string path, string extension) =>
        string.Equals(Path.GetExtension(path), extension, StringComparison.OrdinalIgnoreCase);

    internal LocalModWatcher(IEnumerable<string> localModRoots, string originalRoot)
    {
        foreach (var root in localModRoots.Append(originalRoot).Distinct(StringComparer.OrdinalIgnoreCase))
        {
            bool iniOnly = string.Equals(root, originalRoot, StringComparison.OrdinalIgnoreCase);
            FileSystemWatcher? watcher = null;
            try
            {
                watcher = new FileSystemWatcher(root)
                {
                    IncludeSubdirectories = true,
                    NotifyFilter = NotifyFilters.DirectoryName | NotifyFilters.FileName | NotifyFilters.LastWrite | NotifyFilters.Size
                };
                watcher.Changed += Changed;
                watcher.Created += Changed;
                watcher.Deleted += Changed;
                watcher.Renamed += (_, e) => { Queue(e.OldFullPath); Queue(e.FullPath); };
                watcher.Error += (_, e) =>
                {
                    Errors.Enqueue($"{root}: {e.GetException().Message}");
                    Interlocked.Exchange(ref reconcile, 1);
                };
                watcher.EnableRaisingEvents = true;
                watchers.Add(watcher);
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException)
            {
                watcher?.Dispose();
                Errors.Enqueue($"{root}: {ex.Message}");
            }

            void Changed(object sender, FileSystemEventArgs e) => Queue(e.FullPath, e.ChangeType);
            void Queue(string path, WatcherChangeTypes kind = WatcherChangeTypes.Renamed)
            {
                // A directory move may have no per-file events. A deleted path
                // cannot be statted. Include plain and version-suffixed folders.
                if (kind != WatcherChangeTypes.Changed && Directory.Exists(path))
                {
                    Interlocked.Exchange(ref reconcile, 1);
                    return;
                }
                if (HasExtension(path, ".ini") || (!iniOnly && (HasExtension(path, ".obj") || HasExtension(path, ".mtl") || IsImage(path))))
                    Changes.Enqueue((path, Path.GetRelativePath(root, path).Replace('\\', '/')));
                else if (kind == WatcherChangeTypes.Deleted && (!Path.HasExtension(path) || char.IsDigit(Path.GetExtension(path)[1])))
                    Interlocked.Exchange(ref reconcile, 1);
            }
        }
    }

    public void Dispose()
    {
        foreach (var watcher in watchers) watcher.Dispose();
        watchers.Clear();
    }
}
