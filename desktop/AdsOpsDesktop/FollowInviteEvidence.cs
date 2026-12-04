namespace AdsOpsDesktop;

public enum FollowInviteEnd { Completed, ClientEvent, Timeout, Exception, Cancelled }

// Pure evidence contract: no provider confirmation is available in layer 1.
public sealed record FollowInviteEvidence
{
    public string Stage { get; private init; } = "opening";
    public string Code { get; private init; } = "FOLLOW_INVITE_OBSERVING";
    public string LastObservationCode { get; private init; } = "FOLLOW_INVITE_OBSERVING";
    public int AttemptedSendActions { get; private init; }
    public int LegacyUnverifiedTotal { get; private init; }
    public int? VerifiedSent => null;
    public int? PendingCount => null;
    public bool Terminal { get; private init; }
    public static FollowInviteEvidence Start(int legacyTotal) => new() { LegacyUnverifiedTotal = legacyTotal };
    public FollowInviteEvidence Observe(string stage)
    {
        if (Terminal) return this;
        var code = stage switch
        {
            "waiting_ui" => "FOLLOW_INVITE_WAITING_UI",
            "waiting_window" => "FOLLOW_INVITE_WAITING_WINDOW",
            "ui_unavailable" => "FOLLOW_INVITE_UI_UNAVAILABLE",
            "invite_section_not_observed" => "FOLLOW_INVITE_SECTION_NOT_OBSERVED",
            "modal_visible" => "FOLLOW_INVITE_MODAL_VISIBLE",
            _ => null
        };
        return code is null ? this : this with { Stage = stage, Code = code, LastObservationCode = code };
    }
    public FollowInviteEvidence AttemptSend() => Terminal ? this : this with
    {
        Stage = "attempted_send",
        AttemptedSendActions = AttemptedSendActions == int.MaxValue ? int.MaxValue : AttemptedSendActions + 1
    };
    public FollowInviteEvidence End(FollowInviteEnd reason) => this with
    {
        Terminal = true,
        Stage = reason switch { FollowInviteEnd.Cancelled => "cancelled",
            FollowInviteEnd.Exception or FollowInviteEnd.Timeout => "failed", _ => "unverified" },
        Code = reason switch { FollowInviteEnd.Cancelled => "FOLLOW_INVITE_CANCELLED",
            FollowInviteEnd.Exception => "FOLLOW_INVITE_UI_ERROR", FollowInviteEnd.Timeout => "FOLLOW_INVITE_TIMEOUT",
            FollowInviteEnd.ClientEvent => "FOLLOW_INVITE_CLIENT_UNVERIFIED", _ => "FOLLOW_INVITE_AWAIT_MANUAL_VERIFICATION" }
    };
}
