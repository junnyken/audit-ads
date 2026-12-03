using AdsOpsDesktop;

static void Check(bool condition, string label)
{
    if (!condition) throw new Exception(label);
}
var session = new AuthSessionState();
session.Bind("stored", "backend", "identity");
Check(session.Status("stored", "backend", "identity") == "stored_unverified", "startup JWT is not evidence");
Check(session.LastVerifiedAt == "", "no invented timestamp");
session.Authenticating = true;
Check(session.Status("stored", "backend", "identity") == "authenticating", "pending login");
session.Authenticating = false;
Check(session.Verify("stored", "backend", "identity", "user", "identity", "workspace"), "successful me");
var verifiedAt = session.LastVerifiedAt;
Check(session.Status("stored", "backend", "identity") == "verified", "verified session");
session.Authenticating = true;
session.Authenticating = false; // Rejected candidate login never changes existing session evidence.
Check(session.Status("stored", "backend", "identity") == "verified", "failed login preserves valid session");
foreach (var context in new[] { ("other", "backend", "identity"), ("stored", "other", "identity"), ("stored", "backend", "other") })
    Check(session.Status(context.Item1, context.Item2, context.Item3) == "stored_unverified", "context mismatch");
session.Fail("offline");
Check(session.Status("stored", "backend", "identity") == "offline", "network cannot be live");
Check(session.LastVerifiedAt == verifiedAt, "offline cannot update timestamp");
session.Fail("expired"); session.Fail("offline");
Check(session.Status("stored", "backend", "identity") == "expired", "401 remains expired");
Check(!session.Verify("stored", "backend", "identity", "user", "identity", "other-workspace"), "workspace substitution refused");
Check(!session.Verify("stored", "backend", "identity", "user", "wrong-identity", "workspace"), "identity substitution refused");
session.Reset();
Check(session.LastVerifiedAt == "" && session.Status("", "backend", "identity") != "verified", "logout resets evidence");

var malicious = """
{"error":{"message":"SECRET_EMAIL SECRET_PASSWORD SECRET_TOKEN","request_id":"SECRET_ID","details":{"errors":[
{"loc":["body","password"],"type":"string_too_short","msg":"SECRET_PASSWORD","input":"SECRET_PASSWORD","ctx":{"secret":"SECRET_TOKEN"}},
{"loc":["body","SECRET_FIELD"],"type":"missing"},
{"loc":["body","email"],"type":"SECRET_TYPE"},
{"loc":["body","email","SECRET_PATH"],"type":"missing"}]}}}
""";
var diagnostic = SafeApiError.Format(422, "/api/v1/auth/login", malicious);
Check(!diagnostic.Contains("SECRET"), "malicious response never echoed");
Check(diagnostic.Contains("body.password:string_too_short"), "allowlisted field/type retained");
Check(diagnostic.Contains("HTTP 422") && diagnostic.Contains("/api/v1/auth/login"), "fixed diagnostics");
foreach (var raw in new[] { "SECRET_RAW", "{}", "null", "[]", "{\"error\":{\"details\":{\"errors\":\"SECRET\"}}}" })
{
    var error = SafeApiError.Format(422, "/SECRET_ROUTE?token=SECRET_TOKEN", raw);
    Check(!error.Contains("SECRET") && !error.Contains("body.password"), "malformed/missing details never guessed");
}
var correlated = SafeApiError.Format(401, "/api/v1/auth/me", "{\"error\":{\"request_id\":\"12345678-1234-1234-1234-123456789abc\"}}");
Check(correlated.Contains("request_id="), "canonical request id allowed");
Console.WriteLine("Auth state and safe error contracts passed.");
