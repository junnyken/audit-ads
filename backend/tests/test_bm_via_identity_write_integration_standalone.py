"""Identity error boundaries; source added for CI, not executed during review."""
from contextlib import nullcontext
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
import sqlalchemy as sa
from sqlalchemy.exc import IntegrityError

from app.core.errors import ConflictError
from app.services.references import identity_write


def model_with_constraint(name):
    table = sa.Table(
        "identity_review", sa.MetaData(),
        sa.Column("workspace_id", sa.String), sa.Column("external_id", sa.String),
        sa.UniqueConstraint("workspace_id", "external_id", name=name),
    )
    return SimpleNamespace(__table__=table)


def integrity(name):
    original = Exception("database integrity failure")
    original.diag = SimpleNamespace(constraint_name=name)
    return IntegrityError("INSERT", {}, original)


@pytest.mark.parametrize("reported", [None, "another_constraint"])
def test_missing_or_foreign_constraint_is_not_identity_conflict(reported):
    model = model_with_constraint(None if reported is None else "uq_identity")
    session = Mock(begin_nested=Mock(return_value=nullcontext()))
    failure = integrity(reported)
    with pytest.raises(IntegrityError) as caught, identity_write(session, model):
        raise failure
    assert caught.value is failure


def test_named_identity_conflict_is_translated_after_savepoint_exit():
    savepoint = Mock(__enter__=Mock(), __exit__=Mock(return_value=False))
    session = Mock(begin_nested=Mock(return_value=savepoint))
    with pytest.raises(ConflictError) as caught, identity_write(session, model_with_constraint("uq_identity")):
        raise integrity("uq_identity")
    assert caught.value.details == {"fields": ["external_id"]}
    savepoint.__exit__.assert_called_once()


def test_autoflush_before_savepoint_is_not_translated():
    failure = integrity("uq_identity")
    session = Mock(begin_nested=Mock(side_effect=failure))
    with pytest.raises(IntegrityError) as caught, identity_write(session, model_with_constraint("uq_identity")):
        pytest.fail("identity body must not run after failed pre-savepoint autoflush")
    assert caught.value is failure
