using AdsOpsDesktop;
using System.Text.Json;

int cases = 0;
async Task Check(string name, Func<Task> body) { await body(); cases++; Console.WriteLine(name); }
void Assert(bool value) { if (!value) throw new Exception("Contract failed"); }
RegistryPage<Row> Page(int page, int total) => new() {
    Page = page, PageSize = 200, Total = total, TotalPages = (total + 199) / 200,
    Items = Enumerable.Range((page - 1) * 200, Math.Min(200, Math.Max(0, total - (page - 1) * 200)))
        .Select(i => new Row(i.ToString())).ToList()
};
Task<RegistryPage<Row>> Collect(int total, Action<int, RegistryPage<Row>>? mutate = null,
    Func<bool>? context = null, CancellationToken ct = default) =>
    RegistryPagination.CollectAsync<Row, RegistryPage<Row>>((page, token) => {
        token.ThrowIfCancellationRequested(); var result = Page(page, total); mutate?.Invoke(page, result);
        return Task.FromResult(result);
    }, row => row.Id, context ?? (() => true), ct);
async Task Reject(Func<Task> action) {
    try { await action(); } catch (Exception ex) when (ex is InvalidOperationException or OperationCanceledException) { return; }
    throw new Exception("Incomplete collection was published");
}
foreach (var total in new[] { 0, 200, 201, 401, 20000 })
    await Check($"complete {total}", async () => {
        int calls = 0; var result = await Collect(total, (_, _) => calls++);
        Assert(result.Items.Count == total && result.Total == total && result.Page == 0 && result.PageSize == 0);
        Assert(calls == Math.Max(1, (total + 199) / 200));
    });
await Check("cap exceeded", () => Reject(() => Collect(20001)));
var failures = new (string, Action<int, RegistryPage<Row>>)[] {
    ("page echo", (_, r) => r.Page = 1),
    ("page size", (_, r) => r.PageSize = 100),
    ("negative total", (_, r) => r.Total = -1),
    ("total pages", (_, r) => r.TotalPages++),
    ("total drift", (_, r) => r.Total++),
    ("duplicate page", (_, r) => r.Items[0] = new Row("0")),
    ("missing ID", (_, r) => r.Items[0] = new Row("")),
    ("null row", (_, r) => r.Items[0] = null!),
    ("null items", (_, r) => r.Items = null!),
    ("early empty", (_, r) => r.Items.Clear()),
    ("terminal shortage", (_, r) => r.Items.RemoveAt(0)),
    ("page failure", (_, _) => throw new InvalidOperationException("page failed")),
};
foreach (var (name, mutate) in failures)
    await Check(name, () => Reject(() => Collect(201, (p, r) => { if (p == 2) mutate(p, r); })));
await Check("duplicate within page", () => Reject(() => Collect(200, (_, r) => r.Items[1] = r.Items[0])));
await Check("missing metadata fails closed", async () => {
    var missing = JsonSerializer.Deserialize<RegistryPage<Row>>("{\"items\":[],\"total\":0}")!;
    await Reject(() => RegistryPagination.CollectAsync<Row, RegistryPage<Row>>((_, _) => Task.FromResult(missing), r => r.Id, () => true));
});
await Check("token context changes after response", async () => {
    bool valid = true; await Reject(() => Collect(201, (p, _) => { if (p == 2) valid = false; }, () => valid));
});
await Check("context invalid before request", () => Reject(() => Collect(201, (_, _) => throw new Exception("must not fetch"), () => false)));
await Check("caller cancellation before request", async () => {
    using var cancel = new CancellationTokenSource(); cancel.Cancel(); await Reject(() => Collect(201, ct: cancel.Token));
});
await Check("caller cancellation publishes nothing", async () => {
    using var cancel = new CancellationTokenSource(); var old = Page(1, 1); var published = old;
    await Reject(async () => published = await Collect(401, (p, _) => { if (p == 2) cancel.Cancel(); }, ct: cancel.Token));
    Assert(ReferenceEquals(old, published));
});
var scope = new RegistrySnapshotScope("https://backend.invalid", "user", "workspace");
foreach (var (name, version, backend, user, workspace, identityUser, identityWorkspace, expected) in new[] {
    ("same scope", 2, scope.Backend, "user", "workspace", "user", "workspace", true),
    ("legacy", 0, scope.Backend, "user", "workspace", "user", "workspace", false),
    ("foreign backend", 2, "https://other.invalid", "user", "workspace", "user", "workspace", false),
    ("foreign user", 2, scope.Backend, "other", "workspace", "other", "workspace", false),
    ("foreign workspace", 2, scope.Backend, "user", "other", "user", "other", false),
    ("identity mismatch", 2, scope.Backend, "user", "workspace", "other", "workspace", false),
    ("missing scope", 2, "", "", "", "", "", false)
}) await Check(name, () => { Assert(scope.Accepts(version, backend, user, workspace, identityUser, identityWorkspace) == expected); return Task.CompletedTask; });
Console.WriteLine($"{cases} contracts passed");
record Row(string Id);
