using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace AdsOpsDesktop;

internal sealed class SafeAuthApiException : InvalidOperationException
{
    public SafeAuthApiException(string safeMessage) : base(safeMessage) { }
}

internal static class SafeApiError
{
    private static readonly HashSet<string> Fields = new(StringComparer.Ordinal)
        { "email", "password", "replace_oldest_device", "turnstile_token" };
    private static readonly HashSet<string> Types = new(StringComparer.Ordinal)
        { "missing", "string_type", "string_too_short", "string_too_long", "value_error", "bool_parsing", "bool_type", "extra_forbidden" };
    public static string Format(int status, string route, string raw)
    {
        // Never accept route/query/request id/error text as free-form display content.
        route = route == "/api/v1/auth/login" ? route : "/api/v1/auth/me";
        var message = status switch
        {
            422 => "Dữ liệu đăng nhập chưa hợp lệ. Vui lòng kiểm tra thông tin đã nhập.",
            401 => "Thông tin đăng nhập không hợp lệ hoặc phiên đã hết hạn.",
            409 => "Không thể đăng nhập do giới hạn hoặc xung đột phiên thiết bị.",
            429 => "Quá nhiều yêu cầu. Vui lòng thử lại sau.",
            _ => "Không thể xác minh đăng nhập. Vui lòng thử lại."
        };
        var diagnostics = new List<string> { route, "HTTP " + status };
        try
        {
            using var doc = JsonDocument.Parse(raw);
            if (doc.RootElement.TryGetProperty("error", out var error) && error.ValueKind == JsonValueKind.Object)
            {
                if (error.TryGetProperty("request_id", out var id) && id.ValueKind == JsonValueKind.String &&
                    Regex.IsMatch(id.GetString() ?? "", @"\A[0-9a-fA-F]{32}\z|\A[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}\z"))
                    diagnostics.Add("request_id=" + id.GetString());
                if (status == 422 && error.TryGetProperty("details", out var details) && details.ValueKind == JsonValueKind.Object &&
                    details.TryGetProperty("errors", out var errors) && errors.ValueKind == JsonValueKind.Array)
                    foreach (var item in errors.EnumerateArray())
                    {
                        if (diagnostics.Count >= 8) break;
                        if (item.ValueKind != JsonValueKind.Object || !item.TryGetProperty("loc", out var loc) ||
                            loc.ValueKind != JsonValueKind.Array || loc.GetArrayLength() != 2 ||
                            loc[0].ValueKind != JsonValueKind.String || loc[0].GetString() != "body" ||
                            loc[1].ValueKind != JsonValueKind.String || !Fields.Contains(loc[1].GetString() ?? "") ||
                            !item.TryGetProperty("type", out var type) || type.ValueKind != JsonValueKind.String ||
                            !Types.Contains(type.GetString() ?? "")) continue;
                        diagnostics.Add("body." + loc[1].GetString() + ":" + type.GetString());
                    }
            }
        }
        catch (JsonException) { }
        catch (InvalidOperationException) { }
        return message + " (" + string.Join("; ", diagnostics) + ")";
    }
}
