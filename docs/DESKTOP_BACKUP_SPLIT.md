# Desktop backup configuration split

Settings → Két khóa & Sao lưu owns the daily local backup toggle. Saving sends
exactly `{"action":"save_backup_config","enabled":true|false,"scope":"local"}`.
The pure System.Text.Json contract rejects unknown/duplicate/missing fields,
wrong types, other actions and scopes, including path/passphrase inputs.
The accepted result changes only AutoDailyVaultBackup and the config revision;
the host persists config and pushes state without starting a backup or runner.

Legacy save_local_guard_config ignores the backup field. Automation shows a
read-only Settings note and no longer includes backup in its mixed payload.
Other automation controls and permissions are unchanged.
Opening the auto-backup folder resolves the existing configured folder and opens
it (creating the directory if needed); it no longer forces a backup and does not
accept a path from the command.

Portable passphrase/folder configuration, manual export, backup and restore keep
their existing commands and permissions. No existing backup data is deleted.
The new save button locks pending host config readback; a missing readback leaves
it pending until remount/reload. No success is claimed before host state arrives.

Validation: portable BackupConfigContracts links the actual validator and checks
32 cases, including enabled=false, rejection without a config transition, and
preservation of unrelated settings. Focused BackupSettings tests check exact
callback/bridge payload, false readback, pending duplicate prevention, busy state
and synchronous send failure. These checks do not exercise Windows folder opening,
real persistence, scheduled execution, encryption, export or restore. Restore has
not been tested. No packaging, ZIP/version change, deployment or live DB access.

Run results: `npm test` passes 22 tests across 3 files (6 focused backup tests).
Portable C# executable passes 32 contract cases. WPF compilation with the existing
SDK, cached packages, cleared package sources and isolated temporary CLI/output
paths succeeds with 0 errors and 4 nullable warnings in unrelated code.
`npm run typecheck` and `git diff --check` also pass.
