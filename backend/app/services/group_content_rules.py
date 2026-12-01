"""Bounded, deterministic local text checks. No persistence or provider dependencies."""
import unicodedata as ud
from dataclasses import dataclass

MATCHER_VERSION = "groups-text-v1"


class RuleValidationError(ValueError):
    """Invalid text or rule definition (never includes submitted content)."""


def _text(value: str, limit: int, *, term: bool = False) -> str:
    if not isinstance(value, str) or len(value) > limit:
        raise RuleValidationError("text must be a string within the length limit")
    for char in value:
        category = ud.category(char)
        if category in {"Cf", "Cs", "Co", "Cn"} or ord(char) in {0x034F, 0x115F, 0x1160, 0x3164, 0xFFA0} or 0x180B <= ord(char) <= 0x180F or (
            category == "Cc" and char not in "\t\n\r"
        ) or 0xFE00 <= ord(char) <= 0xFE0F or 0xE0100 <= ord(char) <= 0xE01EF:
            raise RuleValidationError("control, hidden or unsupported character")
    value = ud.normalize("NFC", ud.normalize("NFKC", value).casefold())
    if len(value) > limit:
        raise RuleValidationError("normalized text exceeds length limit")
    if term:
        value = " ".join(value.split())
        if not value or any(c in value for c in ".!?。！？"):
            raise RuleValidationError("term must be nonblank and within one sentence")
    return value


@dataclass(frozen=True)
class Rule:
    rule_id: str
    severity: str
    terms: tuple[str, ...]
    mode: str = "whole_word"
    exceptions: tuple[str, ...] = ()

    def __post_init__(self):
        if not isinstance(self.rule_id, str) or not self.rule_id or len(self.rule_id) > 120:
            raise RuleValidationError("rule_id must be nonblank and at most 120 characters")
        if _text(self.rule_id, 120, term=True) != self.rule_id or " " in self.rule_id:
            raise RuleValidationError("rule_id must be canonical and contain no whitespace")
        if self.severity not in ("block", "warn") or self.mode not in ("whole_word", "substring"):
            raise RuleValidationError("invalid severity or match mode")
        if type(self.terms) is not tuple or type(self.exceptions) is not tuple:
            raise RuleValidationError("terms and exceptions must be tuples")
        if not self.terms or len(self.terms) + len(self.exceptions) > 20:
            raise RuleValidationError("require 1..20 total terms including exceptions")
        for name in ("terms", "exceptions"):
            normalized = tuple(_text(t, 120, term=True) for t in getattr(self, name))
            if len(set(normalized)) != len(normalized):
                raise RuleValidationError("duplicate normalized terms")
            object.__setattr__(self, name, normalized)


@dataclass(frozen=True)
class Match:
    rule_id: str
    severity: str
    count: int


@dataclass(frozen=True)
class CheckResult:
    status: str
    matches: tuple[Match, ...] = ()
    matcher_version: str = MATCHER_VERSION


def _word(char: str) -> bool:
    return char == "_" or ud.category(char)[0] in "LMN"


def _count(text: str, term: str, mode: str) -> int:
    count, start = 0, 0
    while (pos := text.find(term, start)) >= 0:
        end = pos + len(term)
        if mode == "substring" or (
            (pos == 0 or not _word(text[pos - 1]))
            and (end == len(text) or not _word(text[end]))
        ):
            count += 1
        start = pos + 1  # overlapping literal matches count; no regex patterns
    return count


def check_draft(text: str, rules: tuple[Rule, ...], *, approved: bool | None = None) -> CheckResult:
    """Caller supplies approval evidence; missing/false approval yields not_checked.

    Sentence boundaries: . ! ? 。 ！ ？ and CR/LF. Exceptions suppress only
    their own rule within that sentence. Counts sum overlapping term occurrences.
    Blank drafts are not_checked. This result makes no platform safety claim.
    """
    normalized = _text(text, 20000)
    if type(rules) is not tuple or len(rules) > 100 or any(type(r) is not Rule for r in rules):
        raise RuleValidationError("rules must be a tuple of at most 100 Rule objects")
    if approved is not None and type(approved) is not bool:
        raise RuleValidationError("approved must be an explicit boolean or None")
    if len({r.rule_id for r in rules}) != len(rules):
        raise RuleValidationError("duplicate rule IDs")
    if approved is not True or not rules or not normalized.strip():
        return CheckResult("not_checked")
    sentences, buffer = [], []
    for char in normalized:
        if char in ".!?。！？\r\n":
            sentences.append(" ".join("".join(buffer).split()))
            buffer = []
        else:
            buffer.append(char)
    sentences.append(" ".join("".join(buffer).split()))
    matches = []
    for rule in sorted(rules, key=lambda item: item.rule_id):
        count = sum(
            sum(_count(sentence, term, rule.mode) for term in rule.terms)
            for sentence in sentences
            if not any(_count(sentence, exception, rule.mode) for exception in rule.exceptions)
        )
        if count:
            matches.append(Match(rule.rule_id, rule.severity, count))
    status = "violations" if any(m.severity == "block" for m in matches) else (
        "warnings" if matches else "no_matches"
    )
    return CheckResult(status, tuple(matches))
