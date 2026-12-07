using System;
using System.Threading;
namespace AdsOpsDesktop;
public sealed class NativeNavigationStoppedException : Exception
{
    public const string DiagnosticCode = "NATIVE_NAVIGATION_STOPPED";
    public NativeNavigationStoppedException() : base(DiagnosticCode) { }
}
public static class NativeNavigationPolicy
{
    public static bool RequireSuccessfulAttempt(bool succeeded, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if (!succeeded) throw new NativeNavigationStoppedException();
        return true;
    }
}
