using System;
using AdsOpsDesktop;

static void Check(bool ok) { if (!ok) throw new Exception("FOLLOW_INVITE_CONTRACT_FAILED"); }
var initial = FollowInviteEvidence.Start(73);
Check(initial.Stage == "opening" && !initial.Terminal);
Check(initial.Observe("waiting_ui").Stage == "waiting_ui");
Check(initial.Observe("modal_visible").Stage == "modal_visible");
Check(initial.Observe("sent").Stage == "opening");
var attempt = initial.AttemptSend().AttemptSend();
Check(attempt.Stage == "attempted_send" && attempt.AttemptedSendActions == 2);
foreach (var end in Enum.GetValues<FollowInviteEnd>())
{
    foreach (var evidence in new[] { initial, attempt })
    {
        var result = evidence.End(end);
        Check(result.Terminal && result.VerifiedSent is null && result.PendingCount is null);
        Check(result.LegacyUnverifiedTotal == 73);
        Check(result.AttemptedSendActions == evidence.AttemptedSendActions);
        Check(result.AttemptSend() == result && result.Observe("waiting_ui") == result);
        Check(result.Stage == (end == FollowInviteEnd.Cancelled ? "cancelled" :
            end is FollowInviteEnd.Exception or FollowInviteEnd.Timeout ? "failed" : "unverified"));
        Check(result.Code.StartsWith("FOLLOW_INVITE_", StringComparison.Ordinal));
    }
}
// Counts/actions and client event labels can never supply provider confirmation.
Check(attempt.End(FollowInviteEnd.Completed).VerifiedSent is null);
Check(initial.End(FollowInviteEnd.ClientEvent).AttemptedSendActions == 0);
foreach (var total in new[] { 0, -1, int.MaxValue })
{
    var result = FollowInviteEvidence.Start(total).End(FollowInviteEnd.Completed);
    Check(result.LegacyUnverifiedTotal == total && result.VerifiedSent is null);
    Check(result.PendingCount is null && result.AttemptedSendActions == 0);
}
Console.WriteLine("FollowInviteContracts passed");
