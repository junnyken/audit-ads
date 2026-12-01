"""Local metadata only; group declarations are not Facebook verification."""

import uuid
from datetime import datetime

import sqlalchemy as sa
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Archivable, Base, Timestamped, UUIDPrimaryKey


class GroupRegistryEntry(UUIDPrimaryKey, Timestamped, Archivable, Base):
    __tablename__ = "group_registry_entries"
    __table_args__ = (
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
    workspace_id: Mapped[uuid.UUID] = mapped_column(sa.ForeignKey("workspaces.id"))
    external_group_id: Mapped[str] = mapped_column(sa.String(40))
    canonical_url: Mapped[str] = mapped_column(sa.String(100))
    display_name: Mapped[str] = mapped_column(sa.String(160))
    ownership_type: Mapped[str] = mapped_column(sa.String(20))
    responsible_member_id: Mapped[uuid.UUID | None] = mapped_column(sa.ForeignKey("workspace_members.id"))
    declared_role: Mapped[str] = mapped_column(sa.String(20), default="unknown")
    membership: Mapped[str] = mapped_column(sa.String(20), default="unknown")
    source: Mapped[str] = mapped_column(sa.String(24), default="unknown")
    observed_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    version: Mapped[int] = mapped_column(default=1)
    active_rules_id: Mapped[uuid.UUID | None] = mapped_column(sa.Uuid())


class GroupRuleRevision(UUIDPrimaryKey, Timestamped, Base):
    __tablename__ = "group_rule_revisions"
    __table_args__ = (
        sa.ForeignKeyConstraint(
            ["workspace_id", "group_id"], ["group_registry_entries.workspace_id", "group_registry_entries.id"]
        ),
        sa.UniqueConstraint("workspace_id", "group_id", "id"),
        sa.UniqueConstraint("group_id", "revision"),
        sa.CheckConstraint("state IN ('draft','approved')", name="group_rules_state"),
        sa.CheckConstraint("version > 0 AND revision > 0", name="group_rules_versions"),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(sa.Uuid())
    group_id: Mapped[uuid.UUID] = mapped_column(sa.Uuid())
    revision: Mapped[int] = mapped_column()
    version: Mapped[int] = mapped_column(default=1)
    state: Mapped[str] = mapped_column(sa.String(16), default="draft")
    rules_json: Mapped[list] = mapped_column(sa.JSON())
    source: Mapped[str] = mapped_column(sa.String(16), default="manual")
    source_url: Mapped[str | None] = mapped_column(sa.String(100))
    content_hash: Mapped[str] = mapped_column(sa.String(64))
    approved_by: Mapped[uuid.UUID | None] = mapped_column(sa.ForeignKey("users.id"))
    approved_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
