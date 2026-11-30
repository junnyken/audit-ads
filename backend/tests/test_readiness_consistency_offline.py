"""Offline only: private in-memory SQLite; never uses root database fixtures."""
import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
import sqlalchemy as sa
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.api.deps import get_context
from app.api.v1.routers.readiness import readiness_board, router
from app.core.enums import AccountStatus, AssetType, EvidenceStatus, ReadinessStatus
from app.models.entities import (
    AccountAssetLink,
    AccountEvent,
    AdAccount,
    BusinessManager,
    PersonalAccountReference,
    ReadinessChecklistItem,
    ReadinessEvidence,
)
from app.services.rollup import ReadinessRollupService
from tests.test_readiness_engine import make_account, make_items


@pytest.fixture
def local():
    engine = sa.create_engine('sqlite://')
    for model in (BusinessManager, PersonalAccountReference, AdAccount,
                  ReadinessChecklistItem, ReadinessEvidence, AccountEvent, AccountAssetLink):
        model.__table__.create(engine)
    with Session(engine) as session:
        ws = uuid.uuid4()
        audit = Mock()
        svc = ReadinessRollupService(session, ws, audit)
        yield session, ws, audit, svc
    engine.dispose()


def account(session, ws, number, **kw):
    kw.setdefault("last_manual_review_at", datetime.now(UTC))
    row = make_account(id=uuid.UUID(int=number), workspace_id=ws,
                       external_account_id=str(number), business_manager_id=None,
                       readiness_status=ReadinessStatus.OPERATIONALLY_READY, **kw)
    session.add(row)
    return row


def ctx(session, ws, audit, visible=None):
    return SimpleNamespace(session=session, workspace_id=ws, audit=audit,
                           visible_ad_account_ids=lambda: visible)


def test_summary_board_computed_filter_scope_and_no_writes(local):
    session, ws, audit, svc = local
    a = account(session, ws, 1)
    b = account(session, ws, 2, status=AccountStatus.RESTRICTED)
    account(session, ws, 3, archived_at=datetime.now(UTC))
    account(session, uuid.uuid4(), 4, status=AccountStatus.DISABLED)
    session.commit()
    sql = []
    sa.event.listen(session.bind, 'before_cursor_execute', lambda c, u, statement, p, x, m: sql.append(statement))
    counts = svc.summary()
    board = readiness_board(ctx(session, ws, audit), page_size=500)
    assert counts['total_active'] == 2 and counts['archived'] == 1
    for status in ReadinessStatus:
        filtered = readiness_board(ctx(session, ws, audit), readiness_status=status, page_size=500)
        assert counts[status.value] == len(filtered['rows'])
        assert all(r['readiness_status'] == status.value for r in filtered['rows'])
    assert len(board['rows']) == 2
    # Earlier UUID is unknown; current not_ready must be found after filtering.
    filtered = readiness_board(ctx(session, ws, audit), readiness_status=ReadinessStatus.NOT_READY, page_size=1)
    assert [r['ad_account_id'] for r in filtered['rows']] == [str(b.id)]
    assert svc.summary(visible_ids={a.id})['total_active'] == 1
    assert svc.summary(visible_ids=set())['total_active'] == 0
    assert readiness_board(ctx(session, ws, audit, set()), page_size=1)['rows'] == []
    assert svc.evaluate(b, persist=False).readiness_status == 'not_ready'
    session.flush()
    assert not session.dirty and not session.new
    assert a.readiness_status == b.readiness_status == ReadinessStatus.OPERATIONALLY_READY
    audit.record.assert_not_called()
    assert all(s.lstrip().upper().startswith('SELECT') for s in sql)


def test_summary_all_batches_and_bounded_queries(local):
    session, ws, audit, svc = local
    for n in range(1, 402):
        account(session, ws, n)
    session.commit()
    sql = []
    sa.event.listen(session.bind, 'before_cursor_execute', lambda c, u, s, p, x, m: sql.append(s))
    assert svc.summary()['unknown'] == 401
    # Three batches: account + checklist + events + links, then terminal + archive count.
    assert len(sql) == 14
    rows = readiness_board(ctx(session, ws, audit), page_size=500)['rows']
    assert len(rows) == 401
    assert [r['ad_account_id'] for r in rows] == [str(uuid.UUID(int=n)) for n in range(1, 402)]


def test_evidence_and_review_age_without_persistence(local):
    session, ws, audit, svc = local
    now = datetime.now(UTC)
    a = account(session, ws, 1, last_manual_review_at=now)
    # BM mapping is a recorded fact; no external DB is consulted.
    a.business_manager_id = uuid.uuid4()
    items = make_items()
    for item in items:
        item.workspace_id = ws
        item.ad_account_id = a.id
        session.add(item)
        if item.evidence_status == EvidenceStatus.VERIFIED:
            session.add(ReadinessEvidence(workspace_id=ws, checklist_item_id=item.id,
                        evidence_type='document', provided_at=now, status=EvidenceStatus.VERIFIED,
                        expires_at=now + timedelta(days=1)))
    session.add(AccountAssetLink(workspace_id=ws, ad_account_id=a.id,
                asset_type=AssetType.BROWSER_PROFILE, asset_id=uuid.uuid4(), linked_at=now))
    session.commit()
    assert svc.evaluate_many([a], now=now)[str(a.id)].readiness_status == 'operationally_ready'
    assert svc.evaluate_many([a], now=now + timedelta(days=90))[str(a.id)].readiness_status == 'not_ready'
    assert svc.evaluate(a, persist=False).readiness_status == 'operationally_ready'
    assert not session.dirty
    assert all(i.evidence_status != EvidenceStatus.EXPIRED for i in items)
    audit.record.assert_not_called()


@pytest.mark.parametrize('bad', ['bogus', '', 'READY'])
def test_bad_filter_http_422_without_db(bad):
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_context] = lambda: SimpleNamespace()
    with TestClient(app) as client:
        assert client.get('/ad-accounts/readiness/board', params={'readiness_status': bad}).status_code == 422


def test_foreign_and_archived_events_excluded(local):
    from app.core.enums import EventSeverity

    session, ws, audit, svc = local
    a = account(session, ws, 1)
    for event_ws, archived in [(uuid.uuid4(), None), (ws, datetime.now(UTC))]:
        session.add(AccountEvent(workspace_id=event_ws, ad_account_id=a.id,
                    event_type='test', severity=EventSeverity.CRITICAL,
                    occurred_at=datetime.now(UTC), archived_at=archived))
    session.commit()
    assert svc.evaluate(a, persist=False).readiness_status == 'unknown'


def test_http_unauthorized_no_context():
    from fastapi import HTTPException

    app = FastAPI()
    app.include_router(router)

    def deny():
        raise HTTPException(status_code=401)

    app.dependency_overrides[get_context] = deny
    with TestClient(app) as client:
        for path in ['summary', 'board']:
            assert client.get('/ad-accounts/readiness/' + path).status_code == 401


def test_filter_searches_later_batch(local):
    session, ws, audit, svc = local
    for n in range(1, 202):
        account(session, ws, n, status=AccountStatus.RESTRICTED if n == 201 else AccountStatus.ACTIVE)
    session.commit()
    rows = readiness_board(ctx(session, ws, audit), readiness_status=ReadinessStatus.NOT_READY, page_size=1)['rows']
    assert [r['ad_account_id'] for r in rows] == [str(uuid.UUID(int=201))]
