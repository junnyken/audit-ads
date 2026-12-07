"""P4: private in-memory SQLite only; run with --noconftest in compliant CI."""
import ast
import uuid
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace as NS
from unittest.mock import Mock, patch

import pytest
import sqlalchemy as sa
from sqlalchemy.orm import Session

from app.core.errors import ArchivedEntityError, ConflictError, NotFoundError
from app.models import entities as e
from app.services.audit import AuditLogService
from app.services.base import snapshot
from app.services.discovery_sweep import ConnectionSweepOutcome, DiscoverySweepService
from app.services.meta_discovery import MetaDiscoveryService
from app.services.references import ReferenceService, ReferenceSpec

# Read the actual seven mounted contracts, including composite keys, without starting the app.
TREE = ast.parse((Path(__file__).parents[1] / 'app/api/v1/routers/references.py').read_text())
SPECS = []
for node in ast.walk(TREE):
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == 'ReferenceSpec':
        kw = {k.arg: k.value for k in node.keywords}
        SPECS.append(ReferenceSpec(getattr(e, kw['model'].id), ast.literal_eval(kw['entity_type']),
                                   ast.literal_eval(kw['label']), (), ast.literal_eval(kw['unique_fields'])))
assert len(SPECS) == 7


@pytest.fixture
def ctx():
    engine = sa.create_engine('sqlite://')  # No configured application DB, no FK enforcement.
    for model in [s.model for s in SPECS] + [e.AuditLog, e.AdAccount]:
        model.__table__.create(engine)
    with Session(engine, expire_on_commit=False) as session:
        ws = uuid.uuid4()
        yield NS(session=session, ws=ws, audit=AuditLogService(session, ws, None))
    engine.dispose()


def history(c):
    return [snapshot(x) for x in c.session.scalars(sa.select(e.AuditLog)).all()]


@pytest.mark.parametrize('spec', SPECS, ids=lambda s: s.entity_type)
def test_archived_exact_collision_preserves_row_and_history(ctx, spec):
    svc = ReferenceService(ctx.session, ctx.ws, ctx.audit, spec)
    payload = {f: 'Exact' for combo in spec.unique_fields for f in combo}
    label = 'name' if hasattr(spec.model, 'name') else 'label'
    payload[label] = 'Original'
    old = svc.archive(svc.create(payload))
    current = svc.create({**payload, spec.unique_fields[0][-1]: 'Other'})
    ctx.session.commit()
    before, audits = snapshot(old), history(ctx)
    for mutate in [lambda: svc.create(payload), lambda: svc.update(current, payload)]:
        with pytest.raises(ConflictError) as err:
            mutate()
        assert err.value.status_code == 409
        assert err.value.details == {'fields': list(spec.unique_fields[0])}
        assert snapshot(old) == before and history(ctx) == audits
    svc.update(current, {label: 'Updated', spec.unique_fields[0][-1]: 'Available'})
    assert getattr(current, label) == 'Updated' and snapshot(old) == before
    foreign = ReferenceService(ctx.session, uuid.uuid4(), ctx.audit, spec)
    foreign._assert_unique(payload)  # Foreign identity never produces a conflict or a disclosed row.
    with pytest.raises(NotFoundError):
        foreign.get(old.id)


def discovery(c, reference='100'):
    service = MetaDiscoveryService(c.session, c.ws, c.audit, provider=Mock(), business_id=reference)
    run = NS(id=uuid.uuid4(), workspace_id=c.ws, configured_business_manager_reference=reference,
             configured_business_manager_name='Observed')
    return service, run


def test_archived_bm_preserves_identity_mapping_metadata_and_history(ctx):
    svc, run = discovery(ctx)
    bm = e.BusinessManager(workspace_id=ctx.ws, external_id='100', name='100',
                           archived_at=datetime.now(UTC), currency=None)
    ctx.session.add(bm)
    ctx.session.flush()
    account = e.AdAccount(workspace_id=ctx.ws, external_account_id='200', display_name='Client',
                          business_manager_id=bm.id)
    ctx.session.add(account)
    ctx.audit.record(action='fixture.history', entity_type='business_manager', entity_id=bm.id)
    ctx.session.commit()
    before, mapping, audits = snapshot(bm), snapshot(account), history(ctx)
    with pytest.raises(ArchivedEntityError):
        svc._registry_business_manager(run)
    execute = ctx.session.execute
    for call in [lambda: svc.import_ad_account(run, '200'), lambda: svc.confirm_business_user_link(
            run, external_user_id='300', personal_account_reference_id=uuid.uuid4())]:
        first = Mock(scalar_one_or_none=Mock(return_value=NS(safe_metadata_json={})))
        results = iter([first])
        with patch.object(ctx.session, 'execute', side_effect=lambda *a, results=results, **k: next(results, None) or execute(*a, **k)), \
             patch('app.services.meta_discovery.get_or_404', return_value=NS(archived_at=None)), \
             pytest.raises(ArchivedEntityError):
            call()
    assert snapshot(bm) == before and snapshot(account) == mapping and history(ctx) == audits
    run.workspace_id = uuid.uuid4()
    with pytest.raises(NotFoundError):
        svc.import_ad_account(run, '200')
    with pytest.raises(NotFoundError):
        svc.confirm_business_user_link(run, external_user_id='300', personal_account_reference_id=uuid.uuid4())
    run.workspace_id = ctx.ws
    bm.archived_at = None
    ctx.session.flush()
    assert svc._registry_business_manager(run).id == bm.id
    assert bm.name == 'Observed' and account.business_manager_id == bm.id
    assert history(ctx)[-1]['action'] == 'business_manager.updated'
    audits = history(ctx)
    svc._registry_business_manager(run)
    assert history(ctx) == audits  # No success audit for a no-op.


def test_autoimport_mixed_items_keep_valid_count_and_audit(ctx):
    service, run = discovery(ctx)
    connection = NS(auto_import_enabled=True)
    outcome = ConnectionSweepOutcome(connection=connection)
    sweep = DiscoverySweepService(ctx.session, ctx.ws, ctx.audit, settings=NS())
    archived = e.BusinessManager(workspace_id=ctx.ws, external_id='100', name='Archived',
                                 archived_at=datetime.now(UTC))
    ctx.session.add(archived)
    ctx.session.commit()
    before = snapshot(archived)
    def import_item(run, external_id, **kwargs):
        if external_id == 'bad':
            service._registry_business_manager(run)
        row = e.BusinessManager(workspace_id=ctx.ws, external_id=external_id, name='Valid')
        ctx.session.add(row)
        ctx.session.flush()
        ctx.audit.record(action='fixture.imported', entity_type='business_manager', entity_id=row.id)
        return row
    with patch.object(sweep, '_owner_reference', return_value='client-owner'), \
         patch.object(service, 'registry_account_any_state', return_value=None), \
         patch.object(service, 'import_ad_account', side_effect=import_item):
        for external_id in ['valid', 'bad', 'valid2']:
            sweep._decide(service, run, external_id, connection, outcome)
    ctx.session.commit()
    assert outcome.counters()['imported'] == 2 and outcome.counters()['conflicts'] == 1
    assert outcome.skip_reasons == {'bad': 'business_manager_archived'}
    assert [x[2] for x in outcome.imported] == ['client-owner', 'client-owner']
    assert snapshot(archived) == before and len(history(ctx)) == 2
    service.provider.assert_not_called()
