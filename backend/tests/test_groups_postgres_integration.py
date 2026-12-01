"""Real migrated PostgreSQL + dashboard login; run only in the existing dedicated CI DB.

Outside CI the skip marker is evaluated before autouse database fixture setup.
CI misconfiguration fails collection rather than silently skipping coverage.
"""
from __future__ import annotations

import os
import uuid

import pytest
import sqlalchemy as sa
from sqlalchemy.exc import DBAPIError, IntegrityError

from app.core.enums import WorkspaceRole
from app.db.session import engine
from app.models.entities import WorkspaceMember
from app.models.group_registry import GroupRegistryEntry, GroupRuleRevision
from app.services.audit import AuditLogService
from tests.conftest import _create_workspace, login
from tests.schema_reset_guard import require_test_schema_reset

IN_CI = os.environ.get("CI") == "true"
pytestmark = pytest.mark.skipif(not IN_CI, reason="Requires existing dedicated PostgreSQL CI DB")
if IN_CI:
    require_test_schema_reset(engine.url.render_as_string(hide_password=False), os.environ)
    if (engine.url.host, engine.url.port, engine.url.database, engine.url.username) != (
        "localhost", 5434, "adsops_test", "adsops",
    ):
        raise RuntimeError("Groups integration tests require the existing dedicated CI PostgreSQL target")

BASE = "/api/v1/groups"
RULES = {"rules": [{"rule_id": "sales", "severity": "block", "terms": ["sale"]}]}


@pytest.fixture()
def owner(owner, db_session):
    # Match the team tests' current login email policy; never bootstrap an account.
    owner["user"].email = "groups-owner@adsops-fixture.vn"
    db_session.commit()
    return owner


@pytest.fixture()
def other_owner(other_owner, db_session):
    other_owner["user"].email = "groups-other@adsops-fixture.vn"
    db_session.commit()
    return other_owner


def create(client, auth, external="123456"):
    response = client.post(BASE, headers=auth, json={
        "external_group_id": external,
        "canonical_url": f"https://www.facebook.com/groups/{external}/",
        "display_name": "Integration group",
    })
    assert response.status_code == 201, response.text
    assert response.headers["etag"] == '"1"'
    assert response.headers["cache-control"] == "no-store"
    return response.json()


def match(auth, version):
    return {**auth, "If-Match": f'"{version}"'}


def audit_actions(db_session, gid):
    return db_session.execute(sa.text(
        "SELECT action FROM audit_logs WHERE entity_id = :gid AND action LIKE 'groups.%' "
        "ORDER BY created_at, id"
    ), {"gid": str(gid)}).scalars().all()


def test_migrated_head_and_postgres_composite_foreign_keys(
    migrated_database, db_session, client, auth, other_owner,
):
    assert db_session.bind.dialect.name == "postgresql"
    assert db_session.scalar(sa.text("SELECT version_num FROM alembic_version")) == (
        "0029_group_registry_rules"
    )
    assert {"group_registry_entries", "group_rule_revisions"} <= set(
        sa.inspect(db_session.connection()).get_table_names()
    )
    first = create(client, auth)
    second = create(client, auth, "123457")
    drafted = client.post(f"{BASE}/{second['id']}/rules", headers=match(auth, 1), json=RULES)
    assert drafted.status_code == 201, drafted.text
    rid = uuid.UUID(drafted.json()["revision"]["id"])
    # A real UPDATE reaches PostgreSQL: a revision of a different group cannot be active.
    with pytest.raises(IntegrityError) as rejected, db_session.begin_nested():
        db_session.execute(sa.update(GroupRegistryEntry).where(
            GroupRegistryEntry.id == uuid.UUID(first["id"])
        ).values(active_rules_id=rid))
    assert rejected.value.orig.sqlstate == "23503"
    assert rejected.value.orig.diag.constraint_name == "fk_group_active_rules"
    # The reverse composite FK also rejects a real cross-workspace revision INSERT.
    with pytest.raises(IntegrityError) as rejected, db_session.begin_nested():
        db_session.add(GroupRuleRevision(
            workspace_id=other_owner["workspace"].id,
            group_id=uuid.UUID(first["id"]), revision=1,
            rules_json=[], content_hash="0" * 64,
        ))
        db_session.flush()
    assert rejected.value.orig.sqlstate == "23503"


def test_owner_lifecycle_persists_rules_and_audits(client, auth, db_session, owner):
    group = create(client, auth)
    path = f"{BASE}/{group['id']}"
    assert client.post(path + "/draft-check", headers=auth, json={"text": "sale"}).json()[
        "reason"
    ] == "no_approved_rules"
    draft = client.post(path + "/rules", headers=match(auth, 1), json=RULES)
    assert draft.status_code == 201, draft.text
    assert draft.json()["group_version"] == 2
    assert draft.json()["revision"]["state"] == "draft"
    rid = draft.json()["revision"]["id"]
    approved = client.post(path + f"/rules/{rid}/approve", headers=match(auth, 2), json={})
    assert approved.status_code == 200, approved.text
    assert approved.json()["group_version"] == 3
    assert approved.json()["revision"]["approved_by"] == str(owner["user"].id)
    checked = client.post(path + "/draft-check", headers=auth, json={"text": "sale"})
    assert checked.status_code == 200, checked.text
    assert checked.json()["status"] == "violations"
    assert checked.json()["revision_id"] == rid
    assert checked.json()["matches"] == [{"rule_id": "sales", "severity": "block", "count": 1}]
    archived = client.post(path + "/archive", headers=match(auth, 3), json={})
    assert archived.status_code == 200, archived.text
    assert archived.json()["version"] == 4
    assert archived.json()["archived_at"] is not None
    assert client.post(path + "/draft-check", headers=auth, json={"text": "sale"}).json()[
        "reason"
    ] == "archived"
    persisted = db_session.get(GroupRegistryEntry, uuid.UUID(group["id"]))
    assert persisted.active_rules_id == uuid.UUID(rid)
    assert persisted.archived_at is not None
    assert sorted(audit_actions(db_session, group["id"])) == sorted([
        "groups.created", "groups.rules_drafted", "groups.rules_approved", "groups.archived",
    ])


def test_real_buyer_and_foreign_workspace_authorization(
    client, auth, other_auth, db_session, owner,
):
    group = create(client, auth)
    workspace, user, password = _create_workspace(
        db_session, name="Buyer", email="groups-buyer@adsops-fixture.vn",
    )
    member = db_session.scalar(sa.select(WorkspaceMember).where(
        WorkspaceMember.workspace_id == workspace.id, WorkspaceMember.user_id == user.id,
    ))
    member.workspace_id = owner["workspace"].id
    member.role = WorkspaceRole.BUYER
    db_session.commit()
    buyer_auth = login(client, user.email, password)
    assert client.get(BASE, headers=buyer_auth).status_code == 403
    assert client.post(BASE, headers=buyer_auth, json={
        "external_group_id": "999", "canonical_url": "https://www.facebook.com/groups/999/",
        "display_name": "Denied",
    }).status_code == 403
    path = f"{BASE}/{group['id']}"
    for method, suffix, kwargs in [
        ("get", "", {}), ("get", "/rules", {}),
        ("post", "/archive", {"json": {}}),
        ("post", "/draft-check", {"json": {"text": "sale"}}),
    ]:
        response = getattr(client, method)(path + suffix, headers=match(other_auth, 1), **kwargs)
        assert response.status_code == 404, response.text
    assert audit_actions(db_session, group["id"]) == ["groups.created"]


def test_stale_if_match_does_not_overwrite_or_audit(client, auth, db_session):
    group = create(client, auth)
    path = f"{BASE}/{group['id']}"
    updated = client.patch(path, headers=match(auth, 1), json={"display_name": "Winner"})
    assert updated.status_code == 200, updated.text
    assert updated.headers["etag"] == '"2"'
    stale = client.patch(path, headers=match(auth, 1), json={"display_name": "Stale"})
    assert stale.status_code == 409, stale.text
    current = client.get(path, headers=auth).json()
    assert (current["display_name"], current["version"]) == ("Winner", 2)
    assert sorted(audit_actions(db_session, group["id"])) == ["groups.created", "groups.updated"]


def test_audit_failure_rolls_back_flushed_mutation(client, auth, db_session, monkeypatch):
    group = create(client, auth)
    original = AuditLogService.record

    def fail_groups_audit(self, *args, **kwargs):
        if kwargs.get("action") == "groups.updated":
            raise RuntimeError("Injected audit persistence failure")
        return original(self, *args, **kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(AuditLogService, "record", fail_groups_audit)
        response = client.patch(f"{BASE}/{group['id']}", headers=match(auth, 1), json={
            "display_name": "Must roll back",
        })
    assert response.status_code == 503, response.text
    # Independent request/session observes committed state after the service flushed then failed.
    current = client.get(f"{BASE}/{group['id']}", headers=auth).json()
    assert (current["display_name"], current["version"]) == ("Integration group", 1)
    assert audit_actions(db_session, group["id"]) == ["groups.created"]


def test_postgres_row_lock_blocks_independent_transaction(client, auth, db_session):
    group = create(client, auth)
    # Two independent connections, explicit transactions; no sleeps or unbounded threads.
    with engine.connect() as holder, engine.connect() as contender:
        with holder.begin(), contender.begin():
            holder.execute(sa.text("SET LOCAL statement_timeout = '1500ms'"))
            contender.execute(sa.text("SET LOCAL statement_timeout = '750ms'"))
            holder.execute(sa.text(
                "SELECT id FROM group_registry_entries WHERE id = :gid FOR UPDATE"
            ), {"gid": group["id"]})
            with pytest.raises(DBAPIError) as blocked, contender.begin_nested():
                contender.execute(sa.text(
                    "SELECT id FROM group_registry_entries WHERE id = :gid FOR UPDATE"
                ), {"gid": group["id"]})
            assert blocked.value.orig.sqlstate == "57014"
        # Holder committed: the previously blocked connection can acquire the same lock.
        with contender.begin():
            contender.execute(sa.text("SET LOCAL statement_timeout = '750ms'"))
            assert str(contender.scalar(sa.text(
                "SELECT id FROM group_registry_entries WHERE id = :gid FOR UPDATE"
            ), {"gid": group["id"]})) == group["id"]
