"""Spend reader scope regression tests; no database, provider or conftest required."""
from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import Mock
from uuid import uuid4

import pytest

from app.services import spend_service as spend


@pytest.fixture(params=["production", "prod", "staging", "test"])
def settings(request):
    return SimpleNamespace(environment=request.param)


def account(**overrides):
    fields = {
        "archived_at": None,
        "external_account_id": "act_123",
        "business_manager": SimpleNamespace(archived_at=None, external_id="target-bm"),
    }
    fields.update(overrides)
    return SimpleNamespace(**fields)


def reader(business_id, source="server_default"):
    return spend.SpendReader(SimpleNamespace(id=uuid4()), source, business_id)


def resolve(monkeypatch, settings, target, readers=None, gaps=None):
    session = Mock(spec=["execute"])
    workspace_id = uuid4()
    mapping = Mock(return_value=spend.ReaderMap(readers or {}, gaps or {}))
    monkeypatch.setattr(spend, "reader_map", mapping)
    result = spend.resolve_spend_connection(session, workspace_id, target, settings)
    session.execute.assert_not_called()
    return result, mapping, session, workspace_id


def test_target_bm_missing_from_empty_map(monkeypatch, settings):
    result, mapping, session, workspace_id = resolve(monkeypatch, settings, account())
    assert result is None
    mapping.assert_called_once_with(session, workspace_id, settings)


@pytest.mark.parametrize("source", ["server_default", "business_specific", "vault"])
def test_other_bm_reader_never_substitutes(monkeypatch, settings, source):
    result, _, _, _ = resolve(
        monkeypatch, settings, account(), {"other-bm": reader("other-bm", source)}
    )
    assert result is None


def test_reconnect_gap_never_uses_another_bm(monkeypatch, settings):
    result, _, _, _ = resolve(
        monkeypatch, settings, account(),
        {"other-bm": reader("other-bm", "vault")},
        {"target-bm": spend.NOT_OBSERVABLE_READER_RECONNECT_REQUIRED},
    )
    assert result is None


@pytest.mark.parametrize("source", ["server_default", "business_specific", "vault"])
def test_exact_bm_succeeds_among_multiple_maps(monkeypatch, settings, source):
    expected = reader("target-bm", source)
    result, _, _, _ = resolve(
        monkeypatch, settings, account(),
        {
            "other-bm": reader("other-bm", "vault"),
            "target-bm": expected,
            "third-bm": reader("third-bm"),
        },
    )
    assert result is expected


@pytest.mark.parametrize(
    "overrides",
    [
        {"archived_at": datetime(2026, 1, 1, tzinfo=UTC)},
        {"external_account_id": None},
        {"external_account_id": "act_"},
        {"external_account_id": "invalid/id"},
        {"business_manager": None},
        {"business_manager": SimpleNamespace(archived_at=None, external_id=None)},
        {"business_manager": SimpleNamespace(archived_at=None, external_id="  ")},
        {"business_manager": SimpleNamespace(archived_at=True, external_id="target-bm")},
    ],
    ids=["archived", "no-external", "empty-external", "invalid-external",
         "no-bm", "no-bm-id", "blank-bm-id", "archived-bm"],
)
def test_ineligible_account_never_resolves(monkeypatch, settings, overrides):
    result, mapping, _, _ = resolve(
        monkeypatch, settings, account(**overrides), {"target-bm": reader("target-bm")}
    )
    assert result is None
    mapping.assert_not_called()


def test_trimmed_bm_id_matches_exact_entry(monkeypatch, settings):
    expected = reader("target-bm")
    target = account(business_manager=SimpleNamespace(archived_at=None, external_id=" target-bm "))
    result, _, _, _ = resolve(monkeypatch, settings, target, {"target-bm": expected})
    assert result is expected
