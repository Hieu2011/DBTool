using System.Text.Json;

namespace DbStudio.Host.Services;

/// <summary>A sidebar folder that groups connections; ParentId nests it in another folder. Color / Icon: null = inherited / default.</summary>
public sealed record FolderNode(Guid Id, string Name, Guid? ParentId, bool Expanded, string? Color = null, string? Icon = null);

/// <summary>Folders plus which folder each connection sits in (no entry = top level).</summary>
public sealed record FolderLayout(List<FolderNode> Folders, Dictionary<Guid, Guid> Assignments);

/// <summary>Sidebar folders, in %APPDATA%\DbStudio\folders.json. Kept apart from connections.json so that file's format stays untouched.</summary>
internal sealed class FolderStore
{
    private const int MaxFolders = 500;
    private const int MaxNameLength = 100;
    // Same lists as FOLDER_COLORS / FOLDER_ICONS in web/src/folders.ts.
    private static readonly HashSet<string> Colors = ["red", "orange", "amber", "green", "teal", "blue", "purple", "pink"];
    private static readonly HashSet<string> Icons = ["star", "database", "server", "rocket", "cloud", "heart", "flag", "bolt", "box"];

    private readonly string _strFile;
    private readonly object _objLock = new();
    private FolderLayout? _objLayout;

    public FolderStore()
    {
        var strDir = AppPaths.DataDirectory;
        Directory.CreateDirectory(strDir);
        _strFile = Path.Combine(strDir, "folders.json");
    }

    public FolderLayout Get()
    {
        lock (_objLock) return Copy(Load());
    }

    /// <summary>Replaces the whole layout; answers with it as stored.</summary>
    public FolderLayout Save(FolderLayout objLayout)
    {
        var lstFolders = objLayout.Folders ?? [];
        if (lstFolders.Count > MaxFolders) throw new ArgumentException($"At most {MaxFolders} folders are kept.");
        var dicFolders = new Dictionary<Guid, FolderNode>();
        foreach (var objFolder in lstFolders)
        {
            var strName = (objFolder.Name ?? "").Trim();
            if (strName.Length == 0) throw new ArgumentException("A folder needs a name.");
            if (strName.Length > MaxNameLength) throw new ArgumentException($"Folder names hold at most {MaxNameLength} characters.");
            var guidId = objFolder.Id == Guid.Empty ? Guid.NewGuid() : objFolder.Id;
            if (!dicFolders.TryAdd(guidId, objFolder with
                {
                    Id = guidId, Name = strName,
                    // Unknown values fall back to the default look.
                    Color = objFolder.Color is { } strColor && Colors.Contains(strColor) ? strColor : null,
                    Icon = objFolder.Icon is { } strIcon && Icons.Contains(strIcon) ? strIcon : null,
                })) throw new ArgumentException("Duplicate folder id.");
        }

        // A parent that is gone or that closes a loop sends the folder to the top level.
        foreach (var objFolder in dicFolders.Values.ToList())
        {
            var guidParent = objFolder.ParentId;
            var intSteps = 0;
            while (guidParent is Guid guidNext && dicFolders.TryGetValue(guidNext, out var objUp) && guidNext != objFolder.Id && intSteps++ <= MaxFolders)
                guidParent = objUp.ParentId;
            if (objFolder.ParentId is not null && guidParent is not null) dicFolders[objFolder.Id] = objFolder with { ParentId = null };
        }

        var dicAssign = (objLayout.Assignments ?? []).Where(objPair => dicFolders.ContainsKey(objPair.Value)).ToDictionary(objPair => objPair.Key, objPair => objPair.Value);
        var objClean = new FolderLayout([.. dicFolders.Values], dicAssign);
        lock (_objLock) { Write(objClean); return Copy(objClean); }
    }

    /// <summary>A deleted connection leaves its folder.</summary>
    public void RemoveConnection(Guid guidConnection)
    {
        lock (_objLock)
        {
            var objLayout = Load();
            if (!objLayout.Assignments.Remove(guidConnection)) return;
            try { Write(objLayout); } catch (Exception objEx) when (objEx is IOException or UnauthorizedAccessException) { }
        }
    }

    private void Write(FolderLayout objLayout)
    {
        var strTmp = _strFile + ".tmp";
        File.WriteAllText(strTmp, JsonSerializer.Serialize(objLayout));
        File.Move(strTmp, _strFile, overwrite: true);
        _objLayout = objLayout;
    }

    private static FolderLayout Copy(FolderLayout objLayout) => new([.. objLayout.Folders], new(objLayout.Assignments));

    private FolderLayout Load()
    {
        if (_objLayout is not null) return _objLayout;
        try
        {
            if (File.Exists(_strFile)) _objLayout = JsonSerializer.Deserialize<FolderLayout>(File.ReadAllText(_strFile));
        }
        catch (Exception objEx) when (objEx is JsonException or IOException)
        {
            // A broken file only costs the folders.
        }
        if (_objLayout is not null) _objLayout = new(_objLayout.Folders ?? [], _objLayout.Assignments ?? []);
        return _objLayout ??= new([], []);
    }
}
