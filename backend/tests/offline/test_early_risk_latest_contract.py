"""Offline PostgreSQL compilation/session contracts; no DB execution or root conftest."""
import uuid
from types import SimpleNamespace
from unittest.mock import Mock

from sqlalchemy.dialects import postgresql

from app.core.enums import SpendObservationStatus
from app.services.early_risk_detector import _latest_succeeded_observations


def test_latest_query_filters_before_ranking_and_bounds_returned_rows():
    workspace = uuid.uuid4()
    accounts = [uuid.uuid4(), uuid.uuid4()]
    rows = [SimpleNamespace(ad_account_id=account) for account in accounts]
    session = Mock()
    session.scalars.return_value.all.return_value = rows

    assert _latest_succeeded_observations(session, workspace, accounts) == dict(zip(accounts, rows, strict=True))
    statement = session.scalars.call_args.args[0]
    compiled = statement.compile(dialect=postgresql.dialect())
    sql = str(compiled)
    # Rank within an account, resolving equal observed_at by descending unique id.
    assert "row_number() OVER (PARTITION BY ad_account_spend_observations.ad_account_id ORDER BY ad_account_spend_observations.observed_at DESC, ad_account_spend_observations.id DESC)" in sql
    inner = sql.split("FROM ad_account_spend_observations \nWHERE", 1)[1].split(") AS anon_1", 1)[0]
    for condition in ("workspace_id =", "ad_account_id IN", "status =", "archived_at IS NULL"):
        assert condition in inner
    assert "anon_1.observation_id = ad_account_spend_observations.id" in sql
    assert "WHERE anon_1.latest_rank =" in sql
    assert compiled.params["latest_rank_1"] == 1
    assert compiled.params["workspace_id_1"] == workspace
    assert compiled.params["ad_account_id_1"] == accounts
    assert compiled.params["status_1"] == SpendObservationStatus.SUCCEEDED
    session.scalars.assert_called_once()
    session.execute.assert_not_called()


def test_no_accounts_never_queries():
    session = Mock()
    assert _latest_succeeded_observations(session, uuid.uuid4(), []) == {}
    session.scalars.assert_not_called()
