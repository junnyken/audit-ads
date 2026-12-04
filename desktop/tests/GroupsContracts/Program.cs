using System.Net;
using System.Text;
using System.Text.Json;
using AdsOpsDesktop;

var handler = new Fake();
using var http = new HttpClient(handler);
var client = new GroupsCloud(http);
const string id = "12345678-1234-1234-1234-123456789012";
handler.Reply = "{\"items\":[],\"total\":0}";
var page = await client.Send<CloudGroupPage>("https://cloud.invalid/", "test-only", "list", "", 2, "");
Assert(page.total == 0 && handler.Path == "/api/v1/groups?page=2&page_size=25&archived=exclude", "list contract");
handler.Reply = "{\"id\":\"" + id + "\",\"display_name\":\"Cloud\",\"version\":4}";
var group = await client.Send<CloudGroup>("https://cloud.invalid", "test-only", "detail", id, 1, "");
Assert(group.version == 4 && group.display_name == "Cloud", "detail DTO");
handler.Reply = "[{\"id\":\"r\",\"revision\":2,\"version\":9,\"state\":\"approved\",\"rules_json\":[]}]";
var rules = await client.Send<List<CloudGroupRevision>>("https://cloud.invalid", "test-only", "rules", id, 1, "");
Assert(rules[0].version == 9 && handler.Path.EndsWith("/rules"), "revision DTO");
handler.Reply = "{\"status\":\"not_checked\",\"reason\":\"no_approved_rules\",\"matcher_version\":\"v1\",\"group_version\":4,\"matches\":[]}";
var check = await client.Send<CloudGroupCheck>("https://cloud.invalid", "test-only", "check", id, 1, "bản nháp");
Assert(check.status == "not_checked" && check.revision_id == null, "no evidence");
Assert(handler.Method == "POST" && handler.Body.Contains("text") && !handler.Body.Contains("workspace"), "draft body");
var sent = handler.Calls;
foreach (var op in new[] { "archive", "approve", "../users" })
    await Reject(() => client.Send<CloudGroup>("https://cloud.invalid", "test-only", op, id, 1, ""));
await Reject(() => client.Send<CloudGroup>("https://cloud.invalid", "test-only", "detail", "../../users", 1, ""));
await Reject(() => client.Send<CloudGroupCheck>("https://cloud.invalid", "test-only", "check", id, 1, new string('x', 20001)));
Assert(handler.Calls == sent, "bounds before HTTP");
handler.Status = HttpStatusCode.Conflict; handler.Reply = "DRAFT-ECHO-MUST-NOT-LEAK";
try { await client.Send<CloudGroupCheck>("https://cloud.invalid", "test-only", "check", id, 1, "private"); throw new Exception("accepted conflict"); }
catch (InvalidOperationException e) { Assert(e.Message.Contains("409") && !e.Message.Contains("ECHO"), "safe conflict"); }
handler.Status = HttpStatusCode.OK;
var metadata = JsonSerializer.SerializeToElement(new { display_name = "Manual Group", ownership_type = "other_joined",
    responsible_member_id = (string?)null, declared_role = "member", membership = "joined", source = "manual_attestation", observed_at = (string?)null });
var create = JsonSerializer.SerializeToElement(new { display_name = "Manual Group", ownership_type = "unknown",
    responsible_member_id = (string?)null, declared_role = "unknown", membership = "unknown", source = "unknown", observed_at = (string?)null,
    external_group_id = "12345", canonical_url = "https://www.facebook.com/groups/12345/" });
var empty = JsonSerializer.SerializeToElement(new { });
var draft = JsonSerializer.SerializeToElement(new { source = "manual", source_url = "https://www.facebook.com/groups/12345/",
    rules = new[] { new { rule_id = "r1", severity = "warn", mode = "whole_word", terms = new[] { "bounded term" }, exceptions = new[] { "exception" } } } });
const string rid = "22345678-1234-1234-1234-123456789012";
foreach (var (op, revisionId, body, method, path) in new[] {
    ("create", "", create, "POST", "/api/v1/groups"),
    ("edit", "", metadata, "PATCH", "/api/v1/groups/" + id),
    ("saveRules", "", draft, "POST", "/api/v1/groups/" + id + "/rules"),
    ("saveRules", rid, draft, "PATCH", "/api/v1/groups/" + id + "/rules/" + rid),
    ("approve", rid, empty, "POST", "/api/v1/groups/" + id + "/rules/" + rid + "/approve"),
    ("archive", "", empty, "POST", "/api/v1/groups/" + id + "/archive"),
}) {
    handler.Reply = "{}";
    var before = handler.Calls;
    await client.Mutate("https://cloud.invalid", "test-only", op, id, 4, revisionId, body);
    Assert(handler.Calls == before + 1 && handler.Path == path && handler.Method == method, "exact mutation route, once");
    Assert(handler.Match == (op == "create" ? "" : "\"4\""), "quoted GROUP version, not revision 9");
    Assert(System.Text.Json.Nodes.JsonNode.DeepEquals(System.Text.Json.Nodes.JsonNode.Parse(handler.Body), System.Text.Json.Nodes.JsonNode.Parse(body.GetRawText())), "exact strict payload");
}
sent = handler.Calls;
await Reject(() => client.Mutate("https://cloud.invalid", "test-only", "delete", id, 4, "", empty));
await Reject(() => client.Mutate("https://cloud.invalid", "test-only", "edit", "../users", 4, "", metadata));
await Reject(() => client.Mutate("https://cloud.invalid", "test-only", "edit", id, 0, "", metadata));
await Reject(() => client.Mutate("https://cloud.invalid", "test-only", "approve", id, 4, "../users", empty));
await Reject(() => client.Mutate("https://cloud.invalid", "test-only", "approve", id, 4, rid, JsonSerializer.SerializeToElement(new { workspace_id = id })));
await Reject(() => client.Mutate("https://cloud.invalid", "test-only", "create", id, 0, "", JsonSerializer.SerializeToElement(new { display_name = new string('x', 161) })));
await Reject(() => client.Mutate("https://cloud.invalid", "test-only", "saveRules", id, 4, "", JsonSerializer.SerializeToElement(new { source = "manual", rules = Array.Empty<object>() })));
Assert(handler.Calls == sent, "write bounds/allowlist before HTTP; no fallback");
foreach (var status in new[] { HttpStatusCode.Conflict, HttpStatusCode.BadRequest, HttpStatusCode.InternalServerError }) {
    handler.Status = status; handler.Reply = "SECRET-DRAFT-ECHO";
    try { await client.Mutate("https://cloud.invalid", "test-only", "approve", id, 4, rid, empty); throw new Exception("accepted failure"); }
    catch (InvalidOperationException e) { Assert(!e.Message.Contains("ECHO") && e.Message.Contains(((int)status).ToString()), "safe mutation error"); }
    Assert(handler.Calls == ++sent, "failed mutation not retried");
}
Console.WriteLine("PASS GroupsCloud mutations and reads: DTOs, exact paths, transient draft, allowlist/bounds, safe 409; no network.");
static void Assert(bool value, string name) { if (!value) throw new Exception(name); }
static async Task Reject(Func<Task> task) { try { await task(); } catch (InvalidOperationException) { return; } throw new Exception("expected rejection"); }
sealed class Fake : HttpMessageHandler
{
    public string Reply = "", Path = "", Method = "", Body = "", Match = "";
    public int Calls;
    public HttpStatusCode Status = HttpStatusCode.OK;
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        Match = request.Headers.TryGetValues("If-Match", out var matches) ? string.Join("", matches) : "";
        Calls++; Path = request.RequestUri!.PathAndQuery; Method = request.Method.Method;
        if (request.Headers.Authorization?.Parameter != "test-only" || request.Headers.CacheControl?.NoStore != true)
            throw new Exception("headers");
        Body = request.Content == null ? "" : await request.Content.ReadAsStringAsync(ct);
        return new HttpResponseMessage(Status) { Content = new StringContent(Reply, Encoding.UTF8, "application/json") };
    }
}
