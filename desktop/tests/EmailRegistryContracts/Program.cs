using AdsOpsDesktop;
using System.Net;
using System.Text.Json;

var fake = new Fake();
using var http = new HttpClient(fake);
var cloud = new EmailRegistryCloud(http);
var row = new { id = Guid.NewGuid(), address_hint = "ab***@gmail.com", provider = "gmail", account_kind = "personal", state = "unknown", review_due_at = (string?)null, overdue = false, updated_at = "2026-12-04T01:00:00Z", address = "private@example.com", pin = "123456", secret = "DO-NOT-FORWARD" };
fake.Body = JsonSerializer.Serialize(new { items = new[] { row }, page = 1, page_size = 25, total = 1, total_pages = 1 });
var result = await cloud.List("https://trusted.example", "test-token", 1);
var wire = JsonSerializer.Serialize(new EmailRegistryReply("email_registry_reply", Guid.NewGuid().ToString(), result, null));
Check(!wire.Contains("private@example.com") && !wire.Contains("123456") && !wire.Contains("DO-NOT-FORWARD") && !wire.Contains("\"address\":"), "DTO projection");
Check(result.items[0].address_hint == "ab***@gmail.com" && result.items[0].review_due_at == null, "masked/null fields");
fake.Body = fake.Body.Replace("ab***@gmail.com", "private@example.com");
Check((await cloud.List("https://trusted.example", "test-token", 1)).items[0].address_hint == null, "unmasked hint dropped");
foreach (var page in new[] { 0, 1001 }) { try { await cloud.List("https://trusted.example", "test-token", page); throw new Exception("accepted invalid page"); } catch (InvalidOperationException) { } }
Check(fake.Calls == 2, "invalid pages issue no HTTP");
fake.Status = HttpStatusCode.Forbidden; fake.Body = "private@example.com secret";
try { await cloud.List("https://trusted.example", "test-token", 1); throw new Exception("accepted 403"); } catch (InvalidOperationException ex) { Check(ex.Message == "forbidden", "sanitized failure"); }
fake.Status = HttpStatusCode.OK; fake.Body = new string('x', 70000);
try { await cloud.List("https://trusted.example", "test-token", 1); throw new Exception("accepted oversized response"); } catch (InvalidOperationException) { }
Console.WriteLine("PASS: fixed GET, pagination bounds, masked projection, nulls, sanitized 403, response size");
void Check(bool ok, string name) { if (!ok) throw new Exception(name); }
sealed class Fake : HttpMessageHandler
{
    public string Body = ""; public HttpStatusCode Status = HttpStatusCode.OK; public int Calls;
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        Calls++;
        if (request.Method != HttpMethod.Get || request.RequestUri!.AbsoluteUri != "https://trusted.example/api/v1/email-registry?page=1&page_size=25&archived=exclude" || request.Content != null) throw new Exception("unexpected HTTP");
        return Task.FromResult(new HttpResponseMessage(Status) { Content = new StringContent(Body) });
    }
}
