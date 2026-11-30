"""Offline transaction/transport contracts; run with --noconftest, never PG fixtures."""
from contextlib import contextmanager
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace as NS
from unittest.mock import Mock

import pytest

from app.commands import run_dispatcher as runner
from app.core.config import Settings
from app.core.enums import DeliveryStatus, OperationalRunStatus
from app.services import notification_service as notifications
from app.services.notification_transport import FakeNotificationTransport


@pytest.mark.parametrize('failed', range(6))
def test_each_job_failure_does_not_starve_later_jobs(monkeypatch, caplog, failed):
    calls = []

    def job(index):
        def run(**kwargs):
            calls.append((index, kwargs))
            if index == failed:
                raise RuntimeError('offline failure')
            return {}
        return run

    monkeypatch.setattr(runner, '_stop', False)
    monkeypatch.setattr(runner, 'get_settings', lambda: NS(notification_transport='fake'))
    monkeypatch.setattr(runner, 'one_pass', lambda **kw: job(int(kw['recovery']))(**kw))
    for index, name in enumerate(('health_sweep_pass', 'spend_sweep_pass',
                                  'discovery_sweep_pass', 'credential_check_pass'), 2):
        monkeypatch.setattr(runner, name, job(index))
    monkeypatch.setattr(runner.time, 'sleep', lambda _: setattr(runner, '_stop', True))
    assert runner.run_loop(batch=3, interval=1, recovery_every=1, health_every=1,
                           spend_every=1, discovery_every=1, credential_every=1) == 0
    assert [i for i, _ in calls] == list(range(6))
    assert calls[0][1] == {'batch': 3, 'recovery': False}
    assert len([r for r in caplog.records if 'job failed' in r.message]) == 1


def test_cadence_off_and_shutdown(monkeypatch):
    calls = []
    monkeypatch.setattr(runner, '_stop', False)
    monkeypatch.setattr(runner, 'get_settings', lambda: NS(notification_transport='fake'))
    monkeypatch.setattr(runner, 'one_pass', lambda **kw: calls.append(kw) or {})
    for name in ('health_sweep_pass', 'spend_sweep_pass', 'discovery_sweep_pass',
                 'credential_check_pass'):
        monkeypatch.setattr(runner, name, Mock(side_effect=AssertionError('disabled')))
    ticks = []

    def sleep(_):
        ticks.append(1)
        if len(ticks) == 3:
            runner._stop = True

    monkeypatch.setattr(runner.time, 'sleep', sleep)
    runner.run_loop(batch=2, interval=1, recovery_every=2)
    assert [kw['recovery'] for kw in calls] == [False, False, True, False]
    runner.run_loop(batch=2, interval=1, recovery_every=2)
    assert len(calls) == 4  # already stopped: no job or sleep


class SessionContract:
    def __init__(self, fail_commit=False):
        self.pending = []
        self.durable = []
        self.events = []
        self.fail_commit = fail_commit
        self.queries = 0

    def execute(self, stmt):
        self.queries += 1
        return NS(scalars=lambda: NS(all=lambda: [NS(id=i) for i in (1, 2, 3)],
                                     first=lambda: None))

    def add(self, row):
        self.pending.append(('attempt', row.status))

    def flush(self):
        self.events.append('flush')

    def commit(self):
        self.events.append('commit')
        if self.fail_commit and any(row[0] == 'attempt' for row in self.pending):
            self.fail_commit = False
            raise RuntimeError('commit unavailable after send')
        self.durable.extend(deepcopy(self.pending))
        self.pending.clear()

    def rollback(self):
        self.events.append('rollback')
        self.pending.clear()


@pytest.mark.parametrize('recovery,commit_failure', [(False, False), (False, True), (True, False)])
def test_workspace_commit_isolation_with_real_delivery_transition(monkeypatch, recovery, commit_failure):
    session = SessionContract(commit_failure)
    transport = FakeNotificationTransport()
    records = []

    @contextmanager
    def scope():
        try:
            yield session
            session.commit()
        except Exception:
            session.rollback()
            raise

    class Audit:
        def __init__(self, *args):
            pass

        def record(self, **kw):
            session.pending.append(('audit', kw['action']))

    class Service(notifications.NotificationDispatcherService):
        def __init__(self, db, workspace, audit):
            self.session, self.workspace_id, self.audit = db, workspace, audit
            self.settings = Settings(_env_file=None)
            self.transport = transport

        def dispatch_due(self, **kwargs):
            if self.workspace_id == 2:
                session.pending.append(('uncommitted', 2))
                raise RuntimeError('later workspace failed')
            result = notifications.DispatchResult(claimed=1)
            delivery = NS(id=self.workspace_id, attempt_count=0, recipient_reference='fake-chat')
            alert = NS(id=self.workspace_id)
            self._deliver(delivery, alert, 'offline message', result)
            session.pending.append(('delivery', delivery.status))
            return result

        def recovery_sweep(self):
            if self.workspace_id == 2:
                raise RuntimeError('recovery failure')
            session.pending.append(('recovered', self.workspace_id))
            return {'recovered': 1}

        def due_count(self):
            return 0

    monkeypatch.setattr(runner, 'session_scope', scope)
    monkeypatch.setattr(runner, 'AuditLogService', Audit)
    monkeypatch.setattr(runner, 'NotificationDispatcherService', Service)
    monkeypatch.setattr(notifications, 'orm_snapshot', lambda row: {'status': row.status})
    monkeypatch.setattr(runner, 'OperationalRunService', lambda db: NS(record=lambda **kw: records.append(kw)))
    totals = runner.one_pass(batch=3, recovery=recovery)
    expected = 1 if commit_failure else 2
    assert totals['workspaces'] == expected
    assert totals['workspace_failures'] == 3 - expected
    assert records[0]['status'] == OperationalRunStatus.PARTIAL
    assert 'rollback' in session.events
    assert ('uncommitted', 2) not in session.durable
    if recovery:
        assert totals['recovered'] == 2
        assert session.durable == [('recovered', 1), ('recovered', 3)]
        assert not transport.sent
    else:
        assert len(transport.sent) == 2  # commit failure cannot undo external acceptance
        assert totals['sent'] == expected  # count committed outcomes only
        assert session.durable.count(('delivery', DeliveryStatus.SENT)) == expected
        assert session.durable.count(('attempt', DeliveryStatus.SENT)) == expected
        assert session.durable.count(('audit', 'notification.sent')) == expected


def test_dispatcher_compose_existing_settings_contract():
    text = (Path(__file__).resolve().parents[2] / 'docker-compose.production.yml').read_text()
    dispatcher = text.split('\n  dispatcher:', 1)[1].split('\n  web:', 1)[0]
    defaults = Settings(_env_file=None)
    names = ('health_sweep_every_n_passes', 'spend_sweep_every_n_passes',
             'discovery_sweep_every_n_passes', 'credential_check_every_n_passes',
             'health_sweep_batch', 'spend_sweep_batch', 'discovery_sweep_batch',
             'credential_check_batch', 'meta_business_id', 'meta_access_token', 'meta_access_tokens_by_business',
             'meta_graph_api_base_url', 'meta_graph_api_version', 'meta_timeout_seconds')
    for name in names:
        value = getattr(defaults, name)
        assert '${' + name.upper() + ':-' + str(value) + '}' in dispatcher
    for name in names[:4]:
        assert getattr(defaults, name) == 0


def test_claim_keeps_lock_and_does_not_commit_before_send():
    """Exercise the existing claim SQL; transaction commits belong to the runner."""
    from datetime import UTC, datetime

    from sqlalchemy.dialects import postgresql

    service = object.__new__(notifications.NotificationDispatcherService)
    service.workspace_id = 1
    service.settings = Settings(_env_file=None)
    row = NS(queued_at=None)
    statements = []
    session = Mock()
    session.execute.side_effect = lambda stmt: (
        statements.append(stmt) or NS(scalars=lambda: NS(all=lambda: [row]))
    )
    service.session = session
    now = datetime.now(UTC)
    assert service._claim(3, now) == [row]
    sql = str(statements[0].compile(dialect=postgresql.dialect()))
    assert 'FOR UPDATE SKIP LOCKED' in sql
    assert 'workspace_id =' in sql and 'LIMIT' in sql
    assert row.status == DeliveryStatus.SENDING
    assert row.lease_expires_at > now
    session.flush.assert_called_once()
    session.commit.assert_not_called()


def test_all_workspace_failures_record_failed(monkeypatch):
    session = SessionContract()

    @contextmanager
    def scope():
        yield session
        session.commit()

    records = []
    monkeypatch.setattr(runner, 'session_scope', scope)
    monkeypatch.setattr(runner, 'AuditLogService', Mock())
    monkeypatch.setattr(runner, 'NotificationDispatcherService',
                        Mock(side_effect=RuntimeError('workspace setup failed')))
    monkeypatch.setattr(runner, 'OperationalRunService',
                        lambda db: NS(record=lambda **kw: records.append(kw)))
    totals = runner.one_pass(batch=3, recovery=False)
    assert totals['workspaces'] == totals['sent'] == 0
    assert totals['workspace_failures'] == 3
    assert session.events.count('rollback') == 3
    assert records[0]['status'] == OperationalRunStatus.FAILED


def test_failure_counters_survive_operational_redaction():
    from app.services.operations import sanitise_summary

    assert sanitise_summary({'workspace_failures': 2, 'delivery_errors': 1,
                             'unapproved_field': 'dropped'}) == {
        'workspace_failures': 2, 'delivery_errors': 1,
    }
