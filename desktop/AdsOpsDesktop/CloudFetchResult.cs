using System;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;

namespace AdsOpsDesktop;

// P3 fetch metadata describes transport observations, never domain health/readiness.
public sealed class CloudSourceState
{
    public string Outcome { get; set; } = "unknown";
    public string AttemptedAt { get; set; } = "";
    public string LastSuccessAt { get; set; } = "";
    public string Error { get; set; } = "";
    public bool HasData { get; set; }
}

internal sealed record CloudFetchResult<T>(T? Value, CloudSourceState State) where T : class;
internal static class CloudFetchContracts
{
    internal static async Task<CloudFetchResult<T>> FetchAsync<T>(Func<Task<T>> fetch,
        T? oldValue, CloudSourceState? previous, bool sameScope, CancellationToken ct = default) where T : class
    {
        var attempted = DateTimeOffset.UtcNow.ToString("O");
        try
        {
            var value = await fetch().ConfigureAwait(false);
            if (value == null) throw new InvalidOperationException("Missing response");
            return new(value, new() { Outcome = "success", AttemptedAt = attempted,
                LastSuccessAt = DateTimeOffset.UtcNow.ToString("O"), HasData = true });
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
        catch (Exception ex)
        {
            // API client emits this fixed prefix; never export response bodies/messages.
            var code = ex is HttpRequestException http ? (int?)http.StatusCode : null;
            if (ex.Message.StartsWith("API 401 (", StringComparison.Ordinal)) code = 401;
            if (ex.Message.StartsWith("API 403 (", StringComparison.Ordinal)) code = 403;
            var outcome = code == 401 ? "expired" : code == 403 ? "forbidden" : "error";
            var keep = sameScope && previous?.HasData == true && oldValue != null;
            return new(keep ? oldValue : null, new() { Outcome = outcome, AttemptedAt = attempted,
                LastSuccessAt = keep ? previous!.LastSuccessAt : "", HasData = keep,
                Error = outcome == "expired" ? "Phiên đăng nhập hết hạn" :
                    outcome == "forbidden" ? "Không có quyền truy cập" : "Không tải được nguồn" });
        }
    }
}
