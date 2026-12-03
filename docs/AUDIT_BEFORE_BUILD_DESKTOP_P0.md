# DESKTOP P0 — audit before build (2026-12-02)
User authorized only WPF/WebView2 session truth and safe auth/422 diagnostics; Group/P1 excluded.
Confirmed HEAD 1c4bb47: WebShell projects token presence as IsLoggedIn; Settings renders green; login changes config before success; ExtractDetail returns raw backend data. Login request fields already match backend, no claim about masked password length.
Backend core/errors.py validation envelope is error.details.errors containing loc/type/msg. Only loc/type allowlists may leave the auth diagnostic boundary.
Choice: small pure C# helpers, verify identity through existing auth/me, fail closed across token/backend/email changes, preserve old session on rejected login using a candidate client. No API/schema/provider/build-artifact changes. Tests: portable C# contract harness when SDK available; UI helper tests and compile/build without packaging. No live verification authorized.
