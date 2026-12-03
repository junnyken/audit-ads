using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Threading.Tasks;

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
