using System.Text.Json;
using AdsOpsDesktop;

int count = 0;
void Check(string json, bool valid, bool expected = false, int revision = 41)
{
    using var document = JsonDocument.Parse(json);
    var accepted = BackupConfigContract.TryCreate(document.RootElement, revision, out var change);
    if (accepted != valid) throw new Exception($"Case {count + 1}: acceptance mismatch");
    if (valid && (change.Enabled != expected || change.Revision != revision + 1))
        throw new Exception($"Case {count + 1}: config transition mismatch");
    if (!valid && change is not null) throw new Exception("Rejected input produced a config change");
    count++;
}
const string yes = "{\"action\":\"save_backup_config\",\"enabled\":true,\"scope\":\"local\"}";
Check(yes, true, true);
Check(yes.Replace("true", "false"), true, false);
foreach (var extra in new[] { "path", "passphrase", "customFolder", "autoDailyFullPipeline", "autoKeepAliveScheduler", "runner", "requestId" })
    Check(yes[..^1] + $",\"{extra}\":\"blocked\"}}", false);
foreach (var field in new[] { "\"action\":\"save_backup_config\"", "\"enabled\":true", "\"scope\":\"local\"" })
{
    Check(yes[..^1] + "," + field + "}", false);
    Check(yes.Replace(field + ",", "").Replace("," + field, ""), false);
}
foreach (var value in new[] { "null", "0", "\"false\"", "{}", "[]" })
    Check(yes.Replace("true", value), false);
foreach (var value in new[] { "\"cloud\"", "\"LOCAL\"", "null", "true", "{}" })
    Check(yes.Replace("\"local\"", value), false);
Check(yes.Replace("save_backup_config", "save_local_guard_config"), false);
Check(yes.Replace("\"save_backup_config\"", "false"), false);
Check("[]", false);
Check("null", false);
Check("{}", false);
Check(yes, false, revision: int.MaxValue);
// Save-false transition from an enabled configuration, preserving other settings.
using (var document = JsonDocument.Parse(yes.Replace("true", "false")))
{
    var config = (Backup: true, AutoPilot: true, Path: "existing", Passphrase: "unchanged", Rev: 9);
    if (!BackupConfigContract.TryCreate(document.RootElement, config.Rev, out var change)) throw new Exception("Valid save rejected");
    config = (change.Enabled, config.AutoPilot, config.Path, config.Passphrase, change.Revision);
    if (config != (false, true, "existing", "unchanged", 10)) throw new Exception("Save-false semantics changed unrelated configuration");
    count++;
}
Console.WriteLine($"PASS {count} backup config contract cases");
