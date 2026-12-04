using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Threading.Tasks;
using System.Linq;
using System.Text.Json;
using System.Text;
using System.Text.RegularExpressions;

namespace AdsOpsDesktop;

// Cloud DTOs only. No draft text or Groups data enters DesktopConfig/snapshots.
internal sealed record CloudGroup(string id, string external_group_id, string canonical_url,
    string display_name, string ownership_type, string? responsible_member_id, string declared_role,
    string membership, string source, string? observed_at, int version, string? active_rules_id, string? archived_at);
internal sealed record CloudGroupPage(List<CloudGroup> items, int total);
internal sealed record CloudGroupRule(string rule_id, string severity, string[] terms, string mode, string[] exceptions);
internal sealed record CloudGroupRevision(string id, int revision, int version, string state,
    List<CloudGroupRule> rules_json, string content_hash, string source, string? source_url,
    string? approved_by, string? approved_at);
internal sealed record CloudGroupMatch(string rule_id, string severity, int count);
internal sealed record CloudGroupCheck(string status, string? reason, string matcher_version, int group_version,
    int? revision, string? revision_id, string? content_hash, List<CloudGroupMatch> matches);

internal sealed class GroupsCloud
{
    private readonly HttpClient _http;
    public GroupsCloud(HttpClient http) => _http = http;
    // Validate nested DTOs before forwarding; backend remains authoritative for evidence and rules.
    public async Task<JsonElement> Mutate(string backend, string token, string operation, string id,
        int version, string revisionId, JsonElement payload)
    {
        if (operation is not ("create" or "edit" or "saveRules" or "approve" or "archive")) throw new InvalidOperationException();
        var path = "/api/v1/groups";
        if (operation != "create")
        {
            if (!Guid.TryParseExact(id, "D", out var gid) || version < 1) throw new InvalidOperationException();
            path += "/" + gid.ToString("D");
        }
        if (operation is "saveRules" or "approve")
        {
            path += "/rules";
            if (revisionId.Length > 0)
            {
                if (!Guid.TryParseExact(revisionId, "D", out var rid)) throw new InvalidOperationException();
                path += "/" + rid.ToString("D");
            }
            else if (operation == "approve") throw new InvalidOperationException();
            if (operation == "approve") path += "/approve";
        }
        if (operation == "archive") path += "/archive";
        if (payload.ValueKind != JsonValueKind.Object || Encoding.UTF8.GetByteCount(payload.GetRawText()) > 65536) throw new InvalidOperationException();
        void Fields(JsonElement value, params string[] fields)
        {
            if (value.ValueKind != JsonValueKind.Object || value.EnumerateObject().Any(p => !fields.Contains(p.Name)) ||
                value.EnumerateObject().Select(p => p.Name).Distinct().Count() != value.EnumerateObject().Count()) throw new InvalidOperationException();
        }
        string Str(JsonElement value, string key, int max)
        {
            var item = value.GetProperty(key);
            if (item.ValueKind != JsonValueKind.String) throw new InvalidOperationException();
            var result = item.GetString()!;
            if (result.Length > max) throw new InvalidOperationException();
            return result;
        }
        void Choice(JsonElement value, string key, params string[] choices)
        { if (!choices.Contains(Str(value, key, 40))) throw new InvalidOperationException(); }
        if (operation is "create" or "edit")
        {
            var metadata = new[] { "display_name", "ownership_type", "responsible_member_id", "declared_role", "membership", "source", "observed_at" };
            Fields(payload, operation == "create" ? metadata.Concat(new[] { "external_group_id", "canonical_url" }).ToArray() : metadata);
            if (string.IsNullOrWhiteSpace(Str(payload, "display_name", 160))) throw new InvalidOperationException();
            Choice(payload, "ownership_type", "own_admin", "other_joined", "unknown");
            Choice(payload, "declared_role", "owner", "admin", "moderator", "member", "unknown");
            Choice(payload, "membership", "joined", "not_joined", "unknown");
            Choice(payload, "source", "manual_attestation", "unknown");
            foreach (var key in new[] { "responsible_member_id", "observed_at" })
                if (payload.TryGetProperty(key, out var value) && value.ValueKind != JsonValueKind.Null)
                {
                    var v = Str(payload, key, 64);
                    if (key == "responsible_member_id" ? !Guid.TryParseExact(v, "D", out _) : !DateTimeOffset.TryParse(v, out _)) throw new InvalidOperationException();
                }
            if (operation == "create")
            {
                var external = Str(payload, "external_group_id", 40);
                if (!Regex.IsMatch(external, "^[1-9][0-9]{0,39}$") || Str(payload, "canonical_url", 100) != "https://www.facebook.com/groups/" + external + "/") throw new InvalidOperationException();
            }
        }
        else if (operation == "saveRules")
        {
            Fields(payload, "source", "source_url", "rules"); Choice(payload, "source", "manual");
            if (payload.TryGetProperty("source_url", out var url) && url.ValueKind != JsonValueKind.Null &&
                !Regex.IsMatch(Str(payload, "source_url", 100), @"^https://www\.facebook\.com/groups/[1-9][0-9]{0,39}/$")) throw new InvalidOperationException();
            var rules = payload.GetProperty("rules");
            if (rules.ValueKind != JsonValueKind.Array || rules.GetArrayLength() is < 1 or > 100) throw new InvalidOperationException();
            var ids = new HashSet<string>();
            foreach (var rule in rules.EnumerateArray())
            {
                Fields(rule, "rule_id", "severity", "terms", "mode", "exceptions");
                if (rule.GetProperty("terms").GetArrayLength() + rule.GetProperty("exceptions").GetArrayLength() > 20) throw new InvalidOperationException();
                if (!ids.Add(Str(rule, "rule_id", 120))) throw new InvalidOperationException();
                Choice(rule, "severity", "block", "warn"); Choice(rule, "mode", "whole_word", "substring");
                foreach (var key in new[] { "terms", "exceptions" })
                {
                    var values = rule.GetProperty(key);
                    if (values.ValueKind != JsonValueKind.Array || values.GetArrayLength() > (key == "terms" ? 20 : 19) || (key == "terms" && values.GetArrayLength() == 0)) throw new InvalidOperationException();
                    foreach (var value in values.EnumerateArray())
                        if (value.ValueKind != JsonValueKind.String || value.GetString()!.Length is < 1 or > 120) throw new InvalidOperationException();
                }
            }
        }
        else Fields(payload);
        using var request = new HttpRequestMessage(operation == "edit" || (operation == "saveRules" && revisionId.Length > 0) ? HttpMethod.Patch : HttpMethod.Post, backend.TrimEnd('/') + path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        request.Headers.CacheControl = new CacheControlHeaderValue { NoStore = true };
        if (operation != "create") request.Headers.TryAddWithoutValidation("If-Match", "\"" + version + "\"");
        request.Content = JsonContent.Create(payload);
        using var response = await _http.SendAsync(request); // Exactly once: never retry a mutation.
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException("Groups Cloud HTTP " + (int)response.StatusCode);
        return await response.Content.ReadFromJsonAsync<JsonElement>();
    }
    public async Task<T> Send<T>(string backend, string token, string operation, string id, int page, string text)
    {
        if (operation is not ("list" or "detail" or "rules" or "check")) throw new InvalidOperationException();
        if (page < 1 || page > 100000 || text.Length > 20000) throw new InvalidOperationException();
        var path = "/api/v1/groups";
        if (operation == "list") path += $"?page={page}&page_size=25&archived=exclude";
        else
        {
            if (!Guid.TryParseExact(id, "D", out var gid)) throw new InvalidOperationException();
            path += "/" + gid.ToString("D") + (operation == "rules" ? "/rules" : operation == "check" ? "/draft-check" : "");
        }
        using var request = new HttpRequestMessage(operation == "check" ? HttpMethod.Post : HttpMethod.Get, backend.TrimEnd('/') + path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        request.Headers.CacheControl = new CacheControlHeaderValue { NoStore = true };
        if (operation == "check") request.Content = JsonContent.Create(new { text });
        using var response = await _http.SendAsync(request);
        // Never expose server validation text (it may echo draft input).
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException("Không thể đọc Groups Cloud (HTTP " + (int)response.StatusCode + "). Vui lòng tải lại.");
        return await response.Content.ReadFromJsonAsync<T>() ?? throw new InvalidOperationException("Phản hồi Groups không hợp lệ.");
    }
}
