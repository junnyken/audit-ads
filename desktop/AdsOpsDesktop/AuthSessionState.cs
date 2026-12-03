using System;

namespace AdsOpsDesktop;

// Process-local evidence only: never hydrate verification from disk or token claims.
internal sealed class AuthSessionState
{
    private string _token = "", _backend = "", _email = "", _user = "", _workspace = "";
    private string _status = "stored_unverified";
    public bool Authenticating { get; set; }
    public string LastVerifiedAt { get; private set; } = "";
    public string Status(string token, string backend, string email)
    {
        if (Authenticating) return "authenticating";
        if (string.IsNullOrWhiteSpace(token)) return "stored_unverified";
        return token == _token && backend == _backend &&
            string.Equals(email, _email, StringComparison.OrdinalIgnoreCase) ? _status : "stored_unverified";
    }
    public void Bind(string token, string backend, string email)
    {
        if (_token == token && _backend == backend && string.Equals(_email, email, StringComparison.OrdinalIgnoreCase)) return;
        var authenticating = Authenticating;
        Reset(); Authenticating = authenticating;
        _token = token; _backend = backend; _email = email;
    }
    public bool Verify(string token, string backend, string email, string user, string identityEmail, string workspace)
    {
        if (string.IsNullOrWhiteSpace(token) || string.IsNullOrWhiteSpace(user) ||
            string.IsNullOrWhiteSpace(workspace) || !string.Equals(email, identityEmail, StringComparison.OrdinalIgnoreCase) ||
            (token == _token && backend == _backend && _user != "" && (_user != user || _workspace != workspace)))
        { Fail("expired"); return false; }
        _token = token; _backend = backend; _email = email; _user = user; _workspace = workspace;
        _status = "verified";
        LastVerifiedAt = DateTime.UtcNow.ToString("O");
        return true;
    }
    public void Fail(string status) { if (_status != "expired" || status != "offline") _status = status; }
    public void Reset()
    {
        _token = _backend = _email = _user = _workspace = LastVerifiedAt = "";
        _status = "stored_unverified"; Authenticating = false;
    }
}
