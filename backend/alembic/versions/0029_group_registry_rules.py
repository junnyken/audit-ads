"""Add local group registry and immutable approved-rule revisions."""

import sqlalchemy as sa

from alembic import op

revision = "0029_group_registry_rules"
down_revision = "0028_email_registry_reminders"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "group_registry_entries",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("archived_at", sa.DateTime(timezone=True)),
        sa.Column("workspace_id", sa.Uuid(), sa.ForeignKey("workspaces.id"), nullable=False),
        sa.Column("external_group_id", sa.String(40), nullable=False),
        sa.Column("canonical_url", sa.String(100), nullable=False),
        sa.Column("display_name", sa.String(160), nullable=False),
        sa.Column("ownership_type", sa.String(20), nullable=False),
        sa.Column("responsible_member_id", sa.Uuid(), sa.ForeignKey("workspace_members.id")),
        sa.Column("declared_role", sa.String(20), nullable=False),
        sa.Column("membership", sa.String(20), nullable=False),
        sa.Column("source", sa.String(24), nullable=False),
        sa.Column("observed_at", sa.DateTime(timezone=True)),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("active_rules_id", sa.Uuid()),
        sa.UniqueConstraint("workspace_id", "external_group_id"),
        sa.UniqueConstraint("workspace_id", "id"),
        sa.CheckConstraint("version > 0", name="group_positive_version"),
        sa.CheckConstraint(
            "ownership_type IN ('own_admin','other_joined','unknown')", name="group_ownership"
        ),
        sa.ForeignKeyConstraint(
            ["workspace_id", "id", "active_rules_id"],
            ["group_rule_revisions.workspace_id", "group_rule_revisions.group_id", "group_rule_revisions.id"],
            name="fk_group_active_rules",
            use_alter=True,
        ),
    )
    op.create_table(
        "group_rule_revisions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("group_id", sa.Uuid(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("rules_json", sa.JSON(), nullable=False),
        sa.Column("source", sa.String(16), nullable=False),
        sa.Column("source_url", sa.String(100)),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("approved_by", sa.Uuid(), sa.ForeignKey("users.id")),
        sa.Column("approved_at", sa.DateTime(timezone=True)),
        sa.ForeignKeyConstraint(
            ["workspace_id", "group_id"], ["group_registry_entries.workspace_id", "group_registry_entries.id"]
        ),
        sa.UniqueConstraint("workspace_id", "group_id", "id"),
        sa.UniqueConstraint("group_id", "revision"),
        sa.CheckConstraint("state IN ('draft','approved')", name="group_rules_state"),
        sa.CheckConstraint("version > 0 AND revision > 0", name="group_rules_versions"),
    )
    # PostgreSQL needs the cycle installed after both tables exist; SQLite creates
    # this FK inline and cannot ALTER TABLE ADD CONSTRAINT.
    if op.get_bind().dialect.name != "sqlite":
        op.create_foreign_key(
            "fk_group_active_rules",
            "group_registry_entries",
            "group_rule_revisions",
            ["workspace_id", "id", "active_rules_id"],
            ["workspace_id", "group_id", "id"],
        )


def downgrade():
    raise RuntimeError("Group history is retained; use reviewed operational recovery.")
