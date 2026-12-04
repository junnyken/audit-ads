using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Threading;

namespace AdsOpsDesktop;

// Transient masked projection only; never added to config, snapshots or logs.
internal sealed record MaskedEmailRow(string id, string? address_hint, string provider,
    string account_kind, string state, string? review_due_at, bool overdue, string? updated_at);
internal sealed record MaskedEmailPage(List<MaskedEmailRow> items, int page, int page_size, int total, int total_pages);
internal sealed record EmailRegistryReply(string type, string requestId, MaskedEmailPage? data, string? error);
internal sealed class EmailRegistryCloud
{
    private readonly HttpClient _http;
    public EmailRegistryCloud(HttpClient http) => _http = http;
    public async Task<MaskedEmailPage> List(string backend, string token, int page)
    {
        if (page < 1 || page > 1000) throw new InvalidOperationException();
        if (!Uri.TryCreate(backend.TrimEnd('/') + "/", UriKind.Absolute, out var origin) ||
            origin.Scheme != "https" || origin.AbsolutePath != "/" || origin.Query.Length > 0 ||
            origin.Fragment.Length > 0 || origin.UserInfo.Length > 0) throw new InvalidOperationException();
        using var request = new HttpRequestMessage(HttpMethod.Get,
            new Uri(origin, "api/v1/email-registry?page=" + page + "&page_size=25&archived=exclude"));
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
        using var response = await _http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException(response.StatusCode == System.Net.HttpStatusCode.Forbidden ? "forbidden" : "request_failed");
        using var stream = await response.Content.ReadAsStreamAsync(timeout.Token);
        var bytes = new byte[65537]; var length = 0;
        while (length < bytes.Length)
        {
            var read = await stream.ReadAsync(bytes.AsMemory(length), timeout.Token);
            if (read == 0) break;
            length += read;
        }
        if (length > 65536) throw new InvalidOperationException();
        using var doc = JsonDocument.Parse(bytes.AsMemory(0, length));
        var root = doc.RootElement;
        var total = root.GetProperty("total").GetInt32();
        var pages = root.GetProperty("total_pages").GetInt32();
        var rows = root.GetProperty("items");
        if (total < 0 || total > 25000000 || pages != (total + 24) / 25 ||
            root.GetProperty("page").GetInt32() != page || root.GetProperty("page_size").GetInt32() != 25 ||
            rows.GetArrayLength() > 25 || rows.GetArrayLength() != Math.Max(0, Math.Min(25, total - (page - 1) * 25))) throw new InvalidOperationException();
        string Choice(JsonElement row, string key, params string[] allowed)
        {
            var value = row.GetProperty(key).GetString();
            return Array.IndexOf(allowed, value) >= 0 ? value! : "unknown";
        }
        string? Time(JsonElement row, string key) => row.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String &&
            v.GetString()!.Length <= 40 && DateTimeOffset.TryParse(v.GetString(), out var date) ? date.ToString("O") : null;
        var items = new List<MaskedEmailRow>();
        foreach (var row in rows.EnumerateArray())
        {
            var hint = row.GetProperty("address_hint").GetString();
            // Invalid/unmasked hints are dropped; no rejected server value reaches WebView.
            if (hint is null || hint.Length > 326 || !Regex.IsMatch(hint, @"\A[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]{1,2}\*{3}@[A-Za-z0-9.-]+\z")) hint = null;
            items.Add(new MaskedEmailRow(Guid.Parse(row.GetProperty("id").GetString()!).ToString("D"), hint,
                Choice(row, "provider", "gmail", "microsoft"), Choice(row, "account_kind", "personal", "managed", "unknown"),
                Choice(row, "state", "unknown", "pending", "recorded", "blocked"), Time(row, "review_due_at"),
                row.GetProperty("overdue").GetBoolean(), Time(row, "updated_at")));
        }
        return new MaskedEmailPage(items, page, 25, total, pages);
    }
}
