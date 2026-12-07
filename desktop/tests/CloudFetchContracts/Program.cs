using System.Net;
using System.Text.Json;
using AdsOpsDesktop;

// No test framework, GUI, transport, provider or package dependencies.
var failures = 0;
async Task Case(string name, Func<Task> test)
{
    try { await test(); Console.WriteLine($"PASS {name}"); }
    catch (Exception ex) { failures++; Console.Error.WriteLine($"FAIL {name}: {ex}"); }
}
void Check(bool condition, string message)
{
    if (!condition) throw new Exception(message);
}
void Timestamp(string value) => Check(DateTimeOffset.TryParse(value, out _), "Expected timestamp");
Task<CloudFetchResult<int[]>> Fail(Exception ex, int[]? old = null,
    CloudSourceState? previous = null, bool sameScope = true, CancellationToken ct = default) =>
    CloudFetchContracts.FetchAsync(() => Task.FromException<int[]>(ex), old, previous, sameScope, ct);
const string raw = "RAW_BODY_JWT_DO_NOT_EXPORT";
void Safe(CloudSourceState state, string outcome, string message)
{
    Check(state.Outcome == outcome && state.Error == message, "Incorrect safe classification");
    Check(!JsonSerializer.Serialize(state).Contains(raw), "Raw error leaked into metadata");
    Timestamp(state.AttemptedAt);
}

await Case("successful zero and empty are known; first failure is unknown", async () =>
{
    var zero = await CloudFetchContracts.FetchAsync(() => Task.FromResult(new Summary(0)), null, null, false);
    Check(zero.Value?.Total == 0 && zero.State.HasData && zero.State.Outcome == "success", "Summary zero treated as unknown");
    Timestamp(zero.State.LastSuccessAt);
    foreach (var value in new[] { new[] { 0 }, Array.Empty<int>() })
    {
        var result = await CloudFetchContracts.FetchAsync(() => Task.FromResult(value), null, null, false);
        Check(ReferenceEquals(value, result.Value), "Successful response changed");
        Check(result.State.HasData && result.State.Outcome == "success" && result.State.Error == "", "Zero treated as unknown");
        Timestamp(result.State.LastSuccessAt); Timestamp(result.State.AttemptedAt);
    }
    var failed = await Fail(new InvalidOperationException(raw));
    Check(failed.Value == null && !failed.State.HasData && failed.State.LastSuccessAt == "", "First failure fabricated data");
    Safe(failed.State, "error", "Không tải được nguồn");
});

await Case("same-scope last good survives repeated failure without advancing last success", async () =>
{
    var old = new[] { 0 };
    var success = await CloudFetchContracts.FetchAsync(() => Task.FromResult(old), null, null, true);
    var previous = success.State;
    foreach (var ex in new Exception[] { new Exception(raw), new TimeoutException(raw), new TaskCanceledException(raw) })
    {
        var result = await Fail(ex, old, previous);
        Check(ReferenceEquals(old, result.Value) && result.State.HasData, "Last good lost");
        Check(result.State.LastSuccessAt == success.State.LastSuccessAt, "Failure advanced last success");
        Check(previous.LastSuccessAt == success.State.LastSuccessAt, "Previous metadata mutated");
        Safe(result.State, "error", "Không tải được nguồn");
        previous = result.State;
    }
});

await Case("scope mismatch and unverified previous data cannot be retained", async () =>
{
    var previous = new CloudSourceState { HasData = true, LastSuccessAt = "2026-11-28T00:00:00Z" };
    var mismatch = await Fail(new Exception(raw), new[] { 7 }, previous, false);
    Check(mismatch.Value == null && !mismatch.State.HasData && mismatch.State.LastSuccessAt == "", "Cross-scope data leaked");
    Check(previous.HasData && previous.LastSuccessAt == "2026-11-28T00:00:00Z", "Prior scope mutated");
    foreach (var result in new[] {
        await Fail(new Exception(raw), new[] { 7 }, new CloudSourceState()),
        await Fail(new Exception(raw), new[] { 7 }, null),
        await Fail(new Exception(raw), null, previous) })
        Check(result.Value == null && !result.State.HasData && result.State.LastSuccessAt == "", "Unverified old data retained");
});

await Case("HTTP status and legacy API prefixes map 401/403 with fixed safe messages", async () =>
{
    foreach (var code in new[] { 401, 403 })
    foreach (var ex in new Exception[] {
        new HttpRequestException(raw, null, (HttpStatusCode)code),
        new InvalidOperationException($"API {code} ({raw})") })
    {
        var result = await Fail(ex);
        Safe(result.State, code == 401 ? "expired" : "forbidden",
            code == 401 ? "Phiên đăng nhập hết hạn" : "Không có quyền truy cập");
        Check(result.Value == null && !result.State.HasData && result.State.LastSuccessAt == "", "Auth failure invented data");
        var old = Array.Empty<int>();
        var retained = await Fail(ex, old, new CloudSourceState { HasData = true, LastSuccessAt = "2026-11-28T00:00:00Z" });
        Check(ReferenceEquals(old, retained.Value) && retained.State.HasData && retained.State.LastSuccessAt == "2026-11-28T00:00:00Z", "Auth failure lost same-scope last good");
        Safe(retained.State, result.State.Outcome, result.State.Error);
    }
});

await Case("caller cancellation propagates rather than publishing optional error", async () =>
{
    using var cts = new CancellationTokenSource();
    cts.Cancel();
    var previous = new CloudSourceState { HasData = true, LastSuccessAt = "2026-11-28T00:00:00Z" };
    var cancellation = new OperationCanceledException(cts.Token);
    try
    {
        await Fail(cancellation, new[] { 0 }, previous, true, cts.Token);
        throw new Exception("Caller cancellation swallowed");
    }
    catch (OperationCanceledException ex) { Check(ReferenceEquals(ex, cancellation), "Cancellation replaced"); }
    Check(previous.HasData && previous.LastSuccessAt == "2026-11-28T00:00:00Z", "Cancellation mutated previous state");
});

await Case("timeout without caller cancellation and invalid input expose no raw body", async () =>
{
    foreach (var ex in new Exception[] { new TimeoutException(raw), new TaskCanceledException(raw), new ArgumentException(raw) })
    {
        var result = await Fail(ex);
        Safe(result.State, "error", "Không tải được nguồn");
        Check(result.Value == null && !result.State.HasData && result.State.LastSuccessAt == "", "Error fabricated data");
    }
    var missing = await CloudFetchContracts.FetchAsync<int[]>(() => Task.FromResult<int[]>(null!), null, null, true);
    Safe(missing.State, "error", "Không tải được nguồn");
    Check(missing.Value == null && !missing.State.HasData && missing.State.LastSuccessAt == "", "Null response accepted");
    var inputError = await CloudFetchContracts.FetchAsync<int[]>(() => throw new ArgumentException(raw), null, null, true);
    Safe(inputError.State, "error", "Không tải được nguồn");
    Check(inputError.Value == null && !inputError.State.HasData && inputError.State.LastSuccessAt == "", "Synchronous input error fabricated data");
});

return failures == 0 ? 0 : 1;

sealed record Summary(int Total);
