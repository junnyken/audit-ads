"""Direct downgrade contracts: no database, migration execution or app startup."""

import importlib.util
from pathlib import Path
from unittest.mock import Mock

import pytest

from alembic.config import Config
from alembic.script import ScriptDirectory

BACKEND = Path(__file__).resolve().parents[1]


@pytest.mark.parametrize("revision,prefix", [
    ("0027_p1_email_registry", "P1 schema"),
    ("0028_email_registry_reminders", "Reminder schema"),
    ("0029_group_registry_rules", "Group history"),
])
def test_downgrade_refuses_exactly_without_operations(revision, prefix, monkeypatch):
    spec = importlib.util.spec_from_file_location(
        f"downgrade_contract_{revision}", BACKEND / "alembic/versions" / f"{revision}.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    operations = Mock()
    monkeypatch.setattr(module, "op", operations)

    with pytest.raises(RuntimeError) as error:
        module.downgrade()

    assert str(error.value) == f"{prefix} is retained; use reviewed operational recovery."
    assert operations.mock_calls == []


def test_current_head_reaches_group_rejection_before_reminders():
    config = Config()
    config.set_main_option("script_location", str(BACKEND / "alembic"))
    scripts = ScriptDirectory.from_config(config)

    assert scripts.get_current_head() == "0029_group_registry_rules"
    assert [
        script.revision
        for script in scripts.iterate_revisions(scripts.get_current_head(), "0027_p1_email_registry")
    ] == ["0029_group_registry_rules", "0028_email_registry_reminders"]
