"""Small local registry using existing ordered authorization locks and audit writer."""

import hashlib
import json
from dataclasses import asdict
from datetime import UTC, datetime

import sqlalchemy as sa
from sqlalchemy.exc import IntegrityError

from app.core.errors import ConflictError, NotFoundError
from app.models.group_registry import GroupRegistryEntry as Entry
from app.models.group_registry import GroupRuleRevision as Revision
from app.schemas.common import page_response
from app.schemas.group_registry import Metadata
from app.services.email_registry import AuditUnavailable, EmailRegistryService, PreconditionRequired, wire
from app.services.group_content_rules import MATCHER_VERSION, Rule, check_draft


class GroupRegistryService:
    def __init__(self, ctx):
        self.ctx, self.session = ctx, ctx.session
        self.guard = EmailRegistryService(ctx, None)

    def lock(self, write=False, target=None):
        # OWNER/ADMIN only: unsupported buyer/viewer scope is explicitly denied.
        self.guard.lock(write=write, admin=True, target=target)
        self.guard.require_target()

    def group(self, gid, expected=None, write=False):
        row = self.session.scalar(
            sa.select(Entry)
            .where(Entry.id == gid, Entry.workspace_id == self.ctx.workspace_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if row is None:
            raise NotFoundError("Group not found.")
        if write:
            self.version(row, expected)
            if row.archived_at:
                raise ConflictError("Group is archived.")
        return row

    @staticmethod
    def version(row, expected):
        if expected is None:
            raise PreconditionRequired("If-Match is required.")
        if row.version != expected:
            raise ConflictError("Version changed.")

    @staticmethod
    def dto(row):
        keys = (
            "id",
            "external_group_id",
            "canonical_url",
            "display_name",
            "ownership_type",
            "responsible_member_id",
            "declared_role",
            "membership",
            "source",
            "observed_at",
            "version",
            "active_rules_id",
            "archived_at",
        )
        return {k: wire(getattr(row, k)) for k in keys}

    @staticmethod
    def rule_dto(row):
        return {
            k: wire(getattr(row, k))
            for k in (
                "id",
                "revision",
                "version",
                "state",
                "rules_json",
                "content_hash",
                "source",
                "source_url",
                "approved_by",
                "approved_at",
            )
        }

    def finish(self, action, row, revision=None):
        try:
            self.session.flush()
            self.ctx.audit.record(
                action="groups." + action,
                entity_type="group_registry_entry",
                entity_id=row.id,
                metadata={"version": row.version, "revision_id": str(revision.id) if revision else None},
            )
            self.ctx.commit()
        except IntegrityError:
            self.session.rollback()
            raise ConflictError("Registry constraint conflict.") from None
        except Exception:
            self.session.rollback()
            raise AuditUnavailable("Registry transaction could not be persisted.") from None

    def create(self, payload):
        self.lock(True, payload.responsible_member_id)
        row = Entry(workspace_id=self.ctx.workspace_id, **payload.model_dump())
        self.session.add(row)
        self.finish("created", row)
        return self.dto(row)

    def detail(self, gid):
        self.lock()
        return self.dto(self.group(gid))

    def listing(self, page, page_size, archived):
        self.lock()
        q = sa.select(Entry).where(Entry.workspace_id == self.ctx.workspace_id)
        if archived != "all":
            q = q.where(Entry.archived_at.is_not(None) if archived == "only" else Entry.archived_at.is_(None))
        total = self.session.scalar(sa.select(sa.func.count()).select_from(q.subquery()))
        rows = self.session.scalars(q.order_by(Entry.id).offset((page - 1) * page_size).limit(page_size))
        return page_response([self.dto(r) for r in rows], page=page, page_size=page_size, total=total)

    def mutate(self, gid, payload, expected, archive=False):
        self.lock(True, payload.responsible_member_id if payload else None)
        row = self.group(gid, expected, True)
        if archive:
            row.archived_at = datetime.now(UTC)
        else:
            changes = payload.model_dump(exclude_unset=True)
            merged = {key: getattr(row, key) for key in Metadata.model_fields}
            # SQLite returns timezone-naive stored timestamps; declarations remain UTC.
            if merged["observed_at"] is not None and merged["observed_at"].tzinfo is None:
                merged["observed_at"] = merged["observed_at"].replace(tzinfo=UTC)
            merged.update(changes)
            try:
                Metadata.model_validate(merged)
            except ValueError:
                from app.core.errors import ValidationError

                raise ValidationError("Invalid group metadata.") from None
            for key, value in changes.items():
                setattr(row, key, value)
        row.version += 1
        self.finish("archived" if archive else "updated", row)
        return self.dto(row)

    def rules(self, gid):
        self.lock()
        self.group(gid)
        return [
            self.rule_dto(r)
            for r in self.session.scalars(
                sa.select(Revision)
                .where(Revision.workspace_id == self.ctx.workspace_id, Revision.group_id == gid)
                .order_by(Revision.revision)
            )
        ]

    def revision(self, gid, payload, expected, rid=None, approve=False):
        self.lock(True)
        group = self.group(gid, expected, True)
        if rid:
            row = self.session.scalar(
                sa.select(Revision)
                .where(
                    Revision.id == rid,
                    Revision.group_id == gid,
                    Revision.workspace_id == self.ctx.workspace_id,
                )
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            if row is None:
                raise NotFoundError("Revision not found.")
            if row.state != "draft":
                raise ConflictError("Approved revisions are immutable; create a new revision.")
        else:
            number = (
                self.session.scalar(sa.select(sa.func.max(Revision.revision)).where(Revision.group_id == gid))
                or 0
            )
            row = Revision(workspace_id=self.ctx.workspace_id, group_id=gid, revision=number + 1)
            self.session.add(row)
        if approve:
            row.state, row.approved_by, row.approved_at = "approved", self.ctx.actor_id, datetime.now(UTC)
            row.version += 1
            group.active_rules_id = row.id
        else:
            if payload.source_url is not None and payload.source_url != group.canonical_url:
                from app.core.errors import ValidationError

                raise ValidationError("Rule provenance URL must match this group.")
            row.source, row.source_url = payload.source, payload.source_url
            row.rules_json = [r.model_dump() for r in payload.rules]
            raw = json.dumps(row.rules_json, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
            row.content_hash = hashlib.sha256(raw.encode()).hexdigest()
            if rid:
                row.version += 1
        group.version += 1
        self.finish("rules_approved" if approve else "rules_drafted", group, row)
        return {"group_version": group.version, "revision": self.rule_dto(row)}

    def precheck(self, gid, text):
        self.lock()
        group = self.group(gid)
        row = (
            self.session.scalar(
                sa.select(Revision).where(
                    Revision.id == group.active_rules_id,
                    Revision.group_id == gid,
                    Revision.workspace_id == self.ctx.workspace_id,
                    Revision.state == "approved",
                )
            )
            if group.active_rules_id
            else None
        )
        reason = "archived" if group.archived_at else ("no_approved_rules" if row is None else None)
        if reason:
            return {
                "status": "not_checked",
                "reason": reason,
                "group_version": group.version,
                "matcher_version": MATCHER_VERSION,
                "matches": [],
            }
        rules = tuple(
            Rule(r["rule_id"], r["severity"], tuple(r["terms"]), r["mode"], tuple(r["exceptions"]))
            for r in row.rules_json
        )
        result = asdict(check_draft(text, rules, approved=True))
        return {
            **result,
            "group_version": group.version,
            "revision": row.revision,
            "revision_id": str(row.id),
            "content_hash": row.content_hash,
        }
