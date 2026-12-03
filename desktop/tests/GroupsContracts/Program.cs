using System.Net;
using System.Text;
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
Console.WriteLine("PASS GroupsCloud: DTOs, exact paths, transient draft, allowlist/bounds, safe 409; no network.");
static void Assert(bool value, string name) { if (!value) throw new Exception(name); }
static async Task Reject(Func<Task> task) { try { await task(); } catch (InvalidOperationException) { return; } throw new Exception("expected rejection"); }
sealed class Fake : HttpMessageHandler
{
    public string Reply = "", Path = "", Method = "", Body = "";
    public int Calls;
    public HttpStatusCode Status = HttpStatusCode.OK;
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        Calls++; Path = request.RequestUri!.PathAndQuery; Method = request.Method.Method;
        if (request.Headers.Authorization?.Parameter != "test-only" || request.Headers.CacheControl?.NoStore != true)
            throw new Exception("headers");
        Body = request.Content == null ? "" : await request.Content.ReadAsStringAsync(ct);
        return new HttpResponseMessage(Status) { Content = new StringContent(Reply, Encoding.UTF8, "application/json") };
    }
}
