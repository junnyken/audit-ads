using System.Collections.Generic;
using System.Text.Json;

namespace AdsOpsDesktop;

// Pure transition: no file access, paths, secrets, scheduler or job execution.
internal sealed record BackupConfigChange(bool Enabled, int Revision);

internal static class BackupConfigContract
{
    public static bool TryCreate(JsonElement root, int revision, out BackupConfigChange change)
    {
        change = null!;
        if (root.ValueKind != JsonValueKind.Object || revision == int.MaxValue) return false;
        var seen = new HashSet<string>(System.StringComparer.Ordinal);
        bool enabled = false;
        foreach (var property in root.EnumerateObject())
        {
            if (!seen.Add(property.Name)) return false;
            switch (property.Name)
            {
                case "action":
                    if (property.Value.ValueKind != JsonValueKind.String || property.Value.GetString() != "save_backup_config") return false;
                    break;
                case "scope":
                    if (property.Value.ValueKind != JsonValueKind.String || property.Value.GetString() != "local") return false;
                    break;
                case "enabled":
                    if (property.Value.ValueKind != JsonValueKind.True && property.Value.ValueKind != JsonValueKind.False) return false;
                    enabled = property.Value.GetBoolean();
                    break;
                default: return false;
            }
        }
        if (seen.Count != 3) return false;
        change = new BackupConfigChange(enabled, revision + 1);
        return true;
    }
}
