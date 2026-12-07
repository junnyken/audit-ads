using System;
using System.Collections.Generic;
using System.Text.Json.Serialization;
using System.Threading;
using System.Threading.Tasks;

namespace AdsOpsDesktop;

public class RegistryPage<T>
{
    [JsonPropertyName("items")] public List<T> Items { get; set; } = null!;
    [JsonPropertyName("page")] public int Page { get; set; } = -1;
    [JsonPropertyName("page_size")] public int PageSize { get; set; } = -1;
    [JsonPropertyName("total")] public int Total { get; set; } = -1;
    [JsonPropertyName("total_pages")] public int TotalPages { get; set; } = -1;
}

internal static class RegistryPagination
{
    internal static async Task<TPage> CollectAsync<T, TPage>(
        Func<int, CancellationToken, Task<TPage>> fetch, Func<T, string> id,
        Func<bool> contextValid, CancellationToken ct = default) where TPage : RegistryPage<T>, new()
    {
        const int size = 200, cap = 100;
        var items = new List<T>();
        var ids = new HashSet<string>(StringComparer.Ordinal);
        int total = -1, pages = -1;
        void CheckContext()
        {
            ct.ThrowIfCancellationRequested();
            if (!contextValid()) throw new OperationCanceledException("Registry context changed; cycle discarded.");
        }
        for (int page = 1; page <= cap; page++)
        {
            CheckContext();
            var result = await fetch(page, ct).ConfigureAwait(false);
            CheckContext();
            if (result == null || result.Items == null || result.Page != page || result.PageSize != size ||
                result.Total < 0 || result.TotalPages != ((long)result.Total + size - 1) / size ||
                result.TotalPages > cap || (total >= 0 && (result.Total != total || result.TotalPages != pages)))
                throw new InvalidOperationException("Incomplete registry: invalid or changing pagination metadata/cap.");
            total = result.Total; pages = result.TotalPages;
            int expected = Math.Min(size, Math.Max(0, total - items.Count));
            if (result.Items.Count != expected)
                throw new InvalidOperationException("Incomplete registry: unexpected page row count.");
            foreach (var item in result.Items)
                if (item is null || string.IsNullOrWhiteSpace(id(item)) || !ids.Add(id(item)))
                    throw new InvalidOperationException("Incomplete registry: missing or duplicate ID.");
            items.AddRange(result.Items);
            if (page >= pages)
            {
                CheckContext();
                if (items.Count != total) throw new InvalidOperationException("Incomplete registry: terminal count mismatch.");
                // Aggregate, not a server page: zero page/size; TotalPages retains source page count.
                return new TPage { Items = items, Total = total, Page = 0, PageSize = 0, TotalPages = pages };
            }
        }
        throw new InvalidOperationException("Incomplete registry: page cap exceeded.");
    }
}

internal sealed record RegistrySnapshotScope(string Backend, string UserId, string WorkspaceId)
{
    internal bool IsValid => !string.IsNullOrWhiteSpace(Backend) &&
        !string.IsNullOrWhiteSpace(UserId) && !string.IsNullOrWhiteSpace(WorkspaceId);
    internal bool Accepts(int version, string backend, string user, string workspace, string? identityUser, string? identityWorkspace) =>
        IsValid && version == 2 && Backend == backend && UserId == user && WorkspaceId == workspace &&
        UserId == identityUser && WorkspaceId == identityWorkspace;
}
