"""Offline PostgreSQL DDL contract only: no engine, connection or app lifespan.

Run from backend with --noconftest -o addopts= and dummy DATABASE_URL.
This does not establish that PostgreSQL executed the migration successfully.
"""
import importlib.util
from io import StringIO
from pathlib import Path
from unittest.mock import patch

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy.dialects import postgresql

from app.models.group_registry import GroupRegistryEntry, GroupRuleRevision


@pytest.fixture(scope="module")
def emitted():
    path = Path(__file__).resolve().parents[1] / "alembic/versions/0029_group_registry_rules.py"
    spec = importlib.util.spec_from_file_location("groups_pg_contract_migration", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    output, tables = StringIO(), {}
    context = MigrationContext.configure(
        dialect_name="postgresql", opts={"as_sql": True, "output_buffer": output}
    )
    with Operations.context(context) as operations:
        original = operations.create_table

        def capture(*args, **kwargs):
            table = original(*args, **kwargs)
            tables[table.name] = table
            return table

        with patch.object(operations, "create_table", side_effect=capture):
            module.upgrade()
    return output.getvalue(), tables


def test_cycle_fk_is_emitted_once_after_both_tables(emitted):
    sql, _ = emitted
    entry = sql.index("CREATE TABLE group_registry_entries")
    revision = sql.index("CREATE TABLE group_rule_revisions")
    alter = "ALTER TABLE group_registry_entries ADD CONSTRAINT fk_group_active_rules"
    assert entry < revision < sql.index(alter)
    assert sql.count(alter) == 1
    assert sql.count("CONSTRAINT fk_group_active_rules") == 1
    assert (
        "FOREIGN KEY(workspace_id, id, active_rules_id) "
        "REFERENCES group_rule_revisions (workspace_id, group_id, id)"
    ) in sql
    assert (
        "FOREIGN KEY(workspace_id, group_id) "
        "REFERENCES group_registry_entries (workspace_id, id)"
    ) in sql


def signature(table):
    constraints = set()
    for constraint in table.constraints:
        if isinstance(constraint, sa.ForeignKeyConstraint):
            constraints.add(("fk", tuple(constraint.column_keys),
                             tuple(e.target_fullname for e in constraint.elements),
                             constraint.ondelete, constraint.onupdate))
        elif isinstance(constraint, sa.CheckConstraint):
            constraints.add(("check", str(constraint.sqltext)))
        elif isinstance(constraint, (sa.UniqueConstraint, sa.PrimaryKeyConstraint)):
            constraints.add((type(constraint).__name__, tuple(c.name for c in constraint.columns)))
    columns = {
        c.name: (str(c.type.compile(dialect=postgresql.dialect())), c.nullable)
        for c in table.columns
    }
    return columns, constraints


@pytest.mark.parametrize("model", [GroupRegistryEntry, GroupRuleRevision])
def test_upgrade_columns_and_constraints_match_models(emitted, model):
    _, tables = emitted
    assert signature(tables[model.__tablename__]) == signature(model.__table__)
