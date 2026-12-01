"""Allowlisted bounded declarations; no fetched provenance or freeform metadata."""

import re
import uuid
from datetime import UTC, datetime
from typing import Literal

from pydantic import AwareDatetime, Field, StrictStr, field_validator, model_validator

from app.schemas.common import StrictPayload, reject_credential_like
from app.services.group_content_rules import Rule, _text


class Metadata(StrictPayload):
    display_name: StrictStr = Field(min_length=1, max_length=160)
    ownership_type: Literal["own_admin", "other_joined", "unknown"] = "unknown"
    responsible_member_id: uuid.UUID | None = None
    declared_role: Literal["owner", "admin", "moderator", "member", "unknown"] = "unknown"
    membership: Literal["joined", "not_joined", "unknown"] = "unknown"
    source: Literal["manual_attestation", "unknown"] = "unknown"
    observed_at: AwareDatetime | None = None

    @field_validator("display_name")
    @classmethod
    def label(cls, v):
        _text(v, 160)
        if re.search(r"(?i)(password|cookie|token|secret)\s*[:=]", v):
            raise ValueError("Invalid metadata")
        return reject_credential_like(v, field="display_name")

    @model_validator(mode="after")
    def evidence(self):
        if self.observed_at and self.observed_at > datetime.now(UTC):
            raise ValueError("Future observation")
        if self.source == "unknown" and (
            self.observed_at or self.declared_role != "unknown" or self.membership != "unknown"
        ):
            raise ValueError("Declaration requires manual source")
        return self


class Patch(StrictPayload):
    display_name: StrictStr | None = Field(default=None, min_length=1, max_length=160)
    ownership_type: Literal["own_admin", "other_joined", "unknown"] | None = None
    responsible_member_id: uuid.UUID | None = None
    declared_role: Literal["owner", "admin", "moderator", "member", "unknown"] | None = None
    membership: Literal["joined", "not_joined", "unknown"] | None = None
    source: Literal["manual_attestation", "unknown"] | None = None
    observed_at: AwareDatetime | None = None


class Create(Metadata):
    external_group_id: StrictStr = Field(pattern=r"^[1-9][0-9]{0,39}$")
    canonical_url: StrictStr

    @model_validator(mode="after")
    def url(self):
        if self.canonical_url != f"https://www.facebook.com/groups/{self.external_group_id}/":
            raise ValueError("Exact canonical numeric group URL required")
        return self


class RuleInput(StrictPayload):
    rule_id: StrictStr = Field(max_length=120)
    severity: Literal["block", "warn"]
    terms: list[StrictStr] = Field(min_length=1, max_length=20)
    mode: Literal["whole_word", "substring"] = "whole_word"
    exceptions: list[StrictStr] = Field(default_factory=list, max_length=19)

    @model_validator(mode="after")
    def valid(self):
        Rule(self.rule_id, self.severity, tuple(self.terms), self.mode, tuple(self.exceptions))
        for value in [self.rule_id] + self.terms + self.exceptions:
            reject_credential_like(value, field="rule_text")
            if re.search(r"(?i)(password|cookie|token|secret)\s*[:=]", value):
                raise ValueError("Invalid rule text")
        return self


class Rules(StrictPayload):
    source: Literal["manual"] = "manual"
    source_url: StrictStr | None = Field(default=None, max_length=100)

    @field_validator("source_url")
    @classmethod
    def provenance(cls, v):
        if v is not None and not re.fullmatch(r"https://www\.facebook\.com/groups/[1-9][0-9]{0,39}/", v):
            raise ValueError("Exact numeric Group URL required")
        return v

    rules: list[RuleInput] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def bounded(self):
        if (
            len({r.rule_id for r in self.rules}) != len(self.rules)
            or len(self.model_dump_json().encode()) > 65536
        ):
            raise ValueError("Duplicate rules or rule size limit")
        return self


class Draft(StrictPayload):
    text: StrictStr = Field(max_length=20000)

    @field_validator("text")
    @classmethod
    def valid(cls, v):
        _text(v, 20000)
        return v
