# Native navigation fallback removal

Source baseline: `3300c31`. The existing `TryInvokeFacebookSectionNav` attempt is
unchanged. False now raises `NATIVE_NAVIGATION_STOPPED` instead of launching Chrome
with profile/URL. The runner propagates this before its generic catch, preventing
`KEEPALIVE_OK` after failure. MainWindow stops the current queue, leaves the runner
incomplete, and displays/logs the fixed code without URL, username or DOM content.
No other native runner is cancelled and no Chrome window is closed by this path.
Existing cancellation handling and successful-attempt behavior are retained.

No recovery, destination verification, action/selectors/timing or follower-count
changes. No claim that automation is stable or verified live.
Portable tests cover true, false and separate cancellation; a supplementary source
check rejects Process.Start in navigation. Windows CI runs these without automation.
Tests/build/automation: **NOT RUN** locally as requested; main must run CI.
Only static diff checks; no live provider, DB, browser, deployment or artifact.
