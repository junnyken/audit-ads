"""Private SQLite only. Run --noconftest; no app lifespan or live DB."""

from types import SimpleNamespace
from unittest.mock import patch

import pytest
import sqlalchemy as sa
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api.deps import ApiContext, get_email_registry_context
from app.api.v1.routers.groups import router
from app.core.enums import WorkspaceRole
from app.models.entities import AuditLog, User, Workspace, WorkspaceMember
from app.models.group_registry import GroupRegistryEntry, GroupRuleRevision
from app.models.team import DeviceSession
from app.services.audit import AuditLogService


@pytest.fixture
def t():
    engine = sa.create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)

    @sa.event.listens_for(engine, "connect")
    def fk(conn, _):
        conn.execute("PRAGMA foreign_keys=ON")

    tables = [
        User.__table__,
        Workspace.__table__,
        WorkspaceMember.__table__,
        DeviceSession.__table__,
        GroupRegistryEntry.__table__,
        GroupRuleRevision.__table__,
        AuditLog.__table__,
    ]
    for table in tables:
        table.create(engine)
    session = Session(engine, expire_on_commit=False)
    ws = Workspace(name="groups", slug="groups")
    user = User(email="groups@example.invalid", password_hash="unused")
    session.add_all([ws, user])
    session.flush()
    member = WorkspaceMember(workspace_id=ws.id, user_id=user.id, role=WorkspaceRole.OWNER)
    session.add(member)
    session.commit()
    ctx = ApiContext(session, user, member, ws, AuditLogService(session, ws.id, user.id))
    app = FastAPI()
    app.include_router(router, prefix="/api/v1")

    def context():
        try:
            yield ctx
        finally:
            session.rollback()

    app.dependency_overrides[get_email_registry_context] = context
    with TestClient(app) as client:
        yield SimpleNamespace(client=client, session=session, ctx=ctx, member=member, ws=ws, user=user)
    session.close()
    engine.dispose()


def create(t, **kwargs):
    data = {
        "external_group_id": "123",
        "canonical_url": "https://www.facebook.com/groups/123/",
        "display_name": "Local group",
        **kwargs,
    }
    return t.client.post("/api/v1/groups", json=data)


def path(row, suffix=""):
    return "/api/v1/groups/" + row["id"] + suffix


def headers(version):
    return {"If-Match": f'"{version}"'}


RULES = {"rules": [{"rule_id": "sale", "severity": "block", "terms": ["sale"], "exceptions": ["no sale"]}]}


@pytest.mark.parametrize("kind", ["own_admin", "other_joined", "unknown"])
def test_lifecycle(t, kind):
    r = create(t, ownership_type=kind, responsible_member_id=str(t.member.id))
    assert r.status_code == 201, r.text
    row = r.json()
    assert r.headers["cache-control"] == "no-store"
    assert t.client.get(path(row)).json()["ownership_type"] == kind
    assert t.client.get("/api/v1/groups").json()["total"] == 1
    assert t.client.patch(path(row), json={"display_name": "Updated"}).status_code == 428
    r = t.client.patch(
        path(row), json={"display_name": "Updated", "ownership_type": kind}, headers=headers(1)
    )
    assert r.status_code == 200, r.text
    assert t.client.patch(path(row), json={"display_name": "Stale"}, headers=headers(1)).status_code == 409
    assert t.client.post(path(row, "/archive"), json={}, headers=headers(2)).status_code == 200
    assert t.client.get("/api/v1/groups").json()["total"] == 0
    assert t.client.get("/api/v1/groups?archived=only").json()["total"] == 1
    assert t.client.patch(path(row), json={"display_name": "Closed"}, headers=headers(3)).status_code == 409
    assert create(t).status_code == 409


def test_rules_and_draft_privacy(t):
    row = create(t).json()
    check = path(row, "/draft-check")
    assert t.client.post(check, json={"text": "sale"}).json()["status"] == "not_checked"
    r = t.client.post(path(row, "/rules"), json=RULES, headers=headers(1))
    assert r.status_code == 201, r.text
    rid = r.json()["revision"]["id"]
    r = t.client.post(path(row, f"/rules/{rid}/approve"), json={}, headers=headers(2))
    assert r.status_code == 200, r.text
    assert r.json()["revision"]["state"] == "approved"
    assert t.client.patch(path(row, f"/rules/{rid}"), json=RULES, headers=headers(3)).status_code == 409
    text = "sale confidential-draft-marker"
    result = t.client.post(check, json={"text": text})
    assert result.json()["status"] == "violations", result.text
    assert "confidential-draft-marker" not in result.text
    assert t.client.post(check, json={"text": "no sale"}).json()["status"] == "no_matches"
    assert t.client.post(check, json={"text": "no sale. sale"}).json()["status"] == "violations"
    r = t.client.post(path(row, "/rules"), json=RULES, headers=headers(3))
    assert r.status_code == 201 and r.json()["revision"]["revision"] == 2
    assert t.client.post(check, json={"text": "sale"}).json()["revision"] == 1
    for table in (GroupRegistryEntry.__table__, GroupRuleRevision.__table__, AuditLog.__table__):
        raw = str(t.session.execute(sa.select(table)).all())
        assert "confidential-draft-marker" not in raw


@pytest.mark.parametrize(
    "url",
    [
        "https://facebook.com/groups/123/",
        "https://www.facebook.com/groups/alias/",
        "https://www.facebook.com/groups/123/?token=x",
        "https://www.facebook.com/groups/456/",
        "https://user@www.facebook.com/groups/123/",
        "https://www.facebook.com:443/groups/123/",
        "https://www.facebook.com/groups/%31%32%33/",
    ],
)
def test_bad_url(t, url):
    assert create(t, canonical_url=url).status_code == 422


def test_payloads(t):
    assert create(t, external_group_id=123).status_code == 422
    assert create(t, password="dont-echo-this").status_code in (400, 422)
    assert create(t, display_name="token=private").status_code in (400, 422)
    row = create(t).json()
    assert t.client.post(
        path(row, "/rules"), json={"rules": [{**RULES["rules"][0], "raw_secret": "x"}]}, headers=headers(1)
    ).status_code in (400, 422)
    assert t.client.get("/api/v1/groups?workspace_id=x").status_code == 422
    assert t.client.post(path(row, "/draft-check"), json={"text": "x" * 20001}).status_code == 422

    assert t.client.post(
        path(row, "/rules"),
        json={"rules": [{**RULES["rules"][0], "rule_id": "token=private"}]},
        headers=headers(1),
    ).status_code in (400, 422)


@pytest.mark.parametrize("role", list(WorkspaceRole))
def test_roles(t, role):
    row = create(t).json()
    t.member.role = role
    t.session.commit()
    expected = 200 if role in (WorkspaceRole.OWNER, WorkspaceRole.ADMIN) else 403
    assert t.client.get(path(row)).status_code == expected
    assert t.client.post(path(row, "/draft-check"), json={"text": "sale"}).status_code == expected


def test_foreign_workspace(t):
    row = create(t).json()
    foreign = Workspace(name="foreign", slug="foreign")
    t.session.add(foreign)
    t.session.flush()
    other = WorkspaceMember(workspace_id=foreign.id, user_id=t.user.id, role=WorkspaceRole.OWNER)
    t.session.add(other)
    t.session.commit()
    assert (
        t.client.patch(
            path(row), json={"display_name": "X", "responsible_member_id": str(other.id)}, headers=headers(1)
        ).status_code
        == 422
    )
    t.ctx.workspace = foreign
    t.ctx.membership = other
    assert t.client.get(path(row)).status_code == 404
    assert t.client.get(path(row, "/rules")).status_code == 404


def test_audit_failure_rollback(t):
    row = create(t).json()
    with patch.object(t.ctx.audit, "record", side_effect=RuntimeError("sensitive-error")):
        r = t.client.patch(path(row), json={"display_name": "Must rollback"}, headers=headers(1))
    assert r.status_code == 503 and "sensitive-error" not in r.text
    assert t.client.get(path(row)).json()["version"] == 1
    assert t.client.get(path(row)).json()["display_name"] == "Local group"


def test_private_migration_and_metadata(t):
    """Only run the additive revision on a second, privately owned SQLite DB."""
    import importlib.util
    from pathlib import Path

    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from alembic.script import ScriptDirectory

    script = ScriptDirectory("alembic")
    assert script.get_heads() == ["0029_group_registry_rules"]
    assert script.get_revision("0029_group_registry_rules").down_revision == "0028_email_registry_reminders"
    spec = importlib.util.spec_from_file_location(
        "groups_migration", Path("alembic/versions/0029_group_registry_rules.py")
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    engine = sa.create_engine("sqlite://", poolclass=StaticPool)
    with engine.begin() as conn:
        conn.exec_driver_sql("PRAGMA foreign_keys=ON")
        for table in [User.__table__, Workspace.__table__, WorkspaceMember.__table__]:
            table.create(conn)
        with Operations.context(MigrationContext.configure(conn)):
            module.upgrade()
        inspector = sa.inspect(conn)
        for model in (GroupRegistryEntry, GroupRuleRevision):
            expected = model.__table__
            actual = {c["name"]: c for c in inspector.get_columns(expected.name)}
            assert set(actual) == set(expected.c.keys())
            for column in expected.c:
                assert actual[column.name]["nullable"] == column.nullable
                assert (
                    str(actual[column.name]["type"]).upper()
                    == str(column.type.compile(dialect=conn.dialect)).upper()
                )
            actual_checks = {c["sqltext"] for c in inspector.get_check_constraints(expected.name)}
            assert actual_checks == {
                str(c.sqltext) for c in expected.constraints if isinstance(c, sa.CheckConstraint)
            }
            actual_uniques = {
                tuple(c["column_names"]) for c in inspector.get_unique_constraints(expected.name)
            }
            assert actual_uniques == {
                tuple(c.columns.keys()) for c in expected.constraints if isinstance(c, sa.UniqueConstraint)
            }
        assert any(
            f["name"] == "fk_group_active_rules" for f in inspector.get_foreign_keys("group_registry_entries")
        )
    engine.dispose()


def test_revision_foreign_and_stale(t):
    import uuid

    row = create(t).json()
    r = t.client.post(path(row, "/rules"), json=RULES, headers=headers(1))
    rid = r.json()["revision"]["id"]
    assert t.client.post(path(row, f"/rules/{rid}/approve"), json={}, headers=headers(1)).status_code == 409
    assert (
        t.client.post(path(row, f"/rules/{uuid.uuid4()}/approve"), json={}, headers=headers(2)).status_code
        == 404
    )
    other = create(t, external_group_id="456", canonical_url="https://www.facebook.com/groups/456/").json()
    assert t.client.post(path(other, f"/rules/{rid}/approve"), json={}, headers=headers(1)).status_code == 404
    assert t.client.patch(path(row, f"/rules/{rid}"), json=RULES, headers=headers(2)).status_code == 200
    assert t.client.post(path(row, f"/rules/{rid}/approve"), json={}, headers=headers(2)).status_code == 409
    assert t.client.post(path(row, f"/rules/{rid}/approve"), json={}, headers=headers(3)).status_code == 200


def test_metadata_unknown_and_partial_edit(t):
    from datetime import UTC, datetime, timedelta

    stamp = (datetime.now(UTC) - timedelta(minutes=1)).isoformat()
    row = create(
        t,
        ownership_type="other_joined",
        declared_role="member",
        membership="joined",
        source="manual_attestation",
        observed_at=stamp,
    ).json()
    r = t.client.patch(path(row), json={"display_name": "Label only"}, headers=headers(1))
    assert r.status_code == 200, r.text
    assert r.json()["membership"] == "joined"
    assert r.json()["ownership_type"] == "other_joined"
    assert t.client.patch(path(row), json={"ownership_type": None}, headers=headers(2)).status_code == 422
    assert (
        t.client.patch(
            path(row),
            json={"observed_at": (datetime.now(UTC) + timedelta(days=1)).isoformat()},
            headers=headers(2),
        ).status_code
        == 422
    )


def test_rule_limits_and_warn(t):
    row = create(t).json()
    payload = {"rules": [{"rule_id": "warning", "severity": "warn", "terms": ["notice"]}]}
    r = t.client.post(path(row, "/rules"), json=payload, headers=headers(1))
    rid = r.json()["revision"]["id"]
    assert t.client.post(path(row, f"/rules/{rid}/approve"), json={}, headers=headers(2)).status_code == 200
    assert t.client.post(path(row, "/draft-check"), json={"text": "notice"}).json()["status"] == "warnings"
    for rules in (
        [RULES["rules"][0]] * 101,
        [RULES["rules"][0]] * 2,
        [{**RULES["rules"][0], "terms": ["x" * 121]}],
    ):
        assert (
            t.client.post(path(row, "/rules"), json={"rules": rules}, headers=headers(3)).status_code == 422
        )
    r = t.client.post(path(row, "/draft-check"), json={"text": "hidden\u200btext"})
    assert r.status_code == 422 and "hidden" not in r.text


def test_write_role_denied_and_rules_audit_rollback(t):
    row = create(t).json()
    with patch.object(t.ctx.audit, "record", side_effect=RuntimeError("private")):
        assert t.client.post(path(row, "/rules"), json=RULES, headers=headers(1)).status_code == 503
    assert t.client.get(path(row, "/rules")).json() == []
    assert t.client.get(path(row)).json()["version"] == 1
    t.member.role = WorkspaceRole.BUYER
    t.session.commit()
    assert t.client.patch(path(row), json={"display_name": "Denied"}, headers=headers(1)).status_code == 403
    assert t.client.post(path(row, "/rules"), json=RULES, headers=headers(1)).status_code == 403


def test_provenance_url_and_approval_audit_insert_failure(t):
    row = create(t).json()
    for value in ("https://www.facebook.com/groups/456/", "https://www.facebook.com/groups/123/?token=x"):
        r = t.client.post(path(row, "/rules"), json={**RULES, "source_url": value}, headers=headers(1))
        assert r.status_code == 422
    r = t.client.post(
        path(row, "/rules"), json={**RULES, "source_url": row["canonical_url"]}, headers=headers(1)
    )
    assert r.status_code == 201, r.text
    revision = r.json()["revision"]
    assert revision["source"] == "manual" and revision["source_url"] == row["canonical_url"]

    def fail_insert(*args):
        raise RuntimeError("private insertion failure")

    sa.event.listen(AuditLog, "before_insert", fail_insert)
    try:
        r = t.client.post(path(row, f'/rules/{revision["id"]}/approve'), json={}, headers=headers(2))
        assert r.status_code == 503 and "private insertion" not in r.text
    finally:
        sa.event.remove(AuditLog, "before_insert", fail_insert)
    actual = t.client.get(path(row)).json()
    assert actual["version"] == 2 and actual["active_rules_id"] is None
    assert t.client.get(path(row, "/rules")).json()[0]["state"] == "draft"


def test_composite_active_revision_constraint(t):
    import uuid

    row = create(t).json()
    other = create(t, external_group_id="789", canonical_url="https://www.facebook.com/groups/789/").json()
    r = t.client.post(path(other, "/rules"), json=RULES, headers=headers(1))
    gid = uuid.UUID(row["id"])
    entry = t.session.get(GroupRegistryEntry, gid)
    entry.active_rules_id = uuid.UUID(r.json()["revision"]["id"])
    with pytest.raises(sa.exc.IntegrityError):
        t.session.commit()
    t.session.rollback()
    assert t.client.get(path(row)).json()["active_rules_id"] is None
