using System;
using System.IO;
using System.Threading;
using AdsOpsDesktop;
if (!NativeNavigationPolicy.RequireSuccessfulAttempt(true, CancellationToken.None))
    throw new Exception("Successful attempt must remain successful");
try
{
    NativeNavigationPolicy.RequireSuccessfulAttempt(false, CancellationToken.None);
    throw new Exception("Failed attempt must stop");
}
catch (NativeNavigationStoppedException ex)
{
    if (ex.Message != "NATIVE_NAVIGATION_STOPPED") throw;
}
var cancelled = new CancellationToken(true);
foreach (var succeeded in new[] { true, false })
{
    try
    {
        NativeNavigationPolicy.RequireSuccessfulAttempt(succeeded, cancelled);
        throw new Exception("Cancellation must remain separate");
    }
    catch (OperationCanceledException ex) when (ex.CancellationToken == cancelled) { }
}
// Supplementary source contract; never load or invoke Windows automation.
var source = File.ReadAllText("desktop/AdsOpsDesktop/NativeChromeActionRunner.cs");
var start = source.IndexOf("private static void NavigateNativeProfileStep(", StringComparison.Ordinal);
var end = source.IndexOf("/// <summary>", start, StringComparison.Ordinal);
var navigation = source.Substring(start, end - start);
if (navigation.Contains("Process.Start") || !navigation.Contains("NativeNavigationPolicy.RequireSuccessfulAttempt"))
    throw new Exception("Navigation must use the stop policy without a process fallback");
Console.WriteLine("Native navigation decision contracts passed; Windows automation not executed.");
