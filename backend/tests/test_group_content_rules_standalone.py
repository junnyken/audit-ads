"""Offline unit tests; imports only the pure service, never application config."""
import unicodedata

import pytest

from app.services.group_content_rules import Rule, RuleValidationError, check_draft


def rule(rule_id="r1", severity="block", terms=("ưu đãi",), **kwargs):
    return Rule(rule_id, severity, terms, **kwargs)


def test_vietnamese_normalization_and_compatibility():
    expected = check_draft("ƯU ĐÃI", (rule(),), approved=True)
    assert expected.status == "violations"
    assert check_draft(unicodedata.normalize("NFD", "ƯU ĐÃI"), (rule(),), approved=True) == expected
    assert check_draft("ＦＲＥＥ", (rule(terms=("free",)),), approved=True).status == "violations"
    assert check_draft("uu dai", (rule(),), approved=True).status == "no_matches"


@pytest.mark.parametrize("draft", ["xưu đãi", "ưu đãix", "ưu đãi_", "ưu đãi2", "ưu đãi\u0305"])
def test_unicode_boundaries(draft):
    assert check_draft(draft, (rule(),), approved=True).status == "no_matches"
    assert check_draft(draft, (rule(mode="substring"),), approved=True).status == "violations"


def test_phrase_whitespace_and_sentence_boundary():
    assert check_draft("ưu\t  đãi", (rule(),), approved=True).matches[0].count == 1
    assert check_draft("ưu\nđãi", (rule(),), approved=True).status == "no_matches"


def test_exceptions_local_to_rule_and_sentence_other_block_wins():
    exempt = rule(exceptions=("ví dụ",))
    assert check_draft("ưu đãi ví dụ", (exempt,), approved=True).status == "no_matches"
    assert check_draft("ưu đãi. ví dụ", (exempt,), approved=True).status == "violations"
    result = check_draft("ưu đãi ví dụ", (exempt, rule("r2")), approved=True)
    assert [m.rule_id for m in result.matches] == ["r2"]


def test_order_counts_and_precedence():
    rules = (rule("z", "warn"), rule("a"))
    result = check_draft("ưu đãi, ưu đãi", rules, approved=True)
    assert result == check_draft("ưu đãi, ưu đãi", rules[::-1], approved=True)
    assert [(m.rule_id, m.count) for m in result.matches] == [("a", 2), ("z", 2)]
    assert result.status == "violations"
    assert check_draft("ưu đãi", (rules[0],), approved=True).status == "warnings"
    assert result.matcher_version == "groups-text-v1"
    assert "ưu đãi" not in repr(result)


@pytest.mark.parametrize("approved", [None, False, True])
def test_empty_rules_not_checked(approved):
    assert check_draft("draft", (), approved=approved).status == "not_checked"


def test_missing_approval_and_empty_draft():
    assert check_draft("ưu đãi", (rule(),)).status == "not_checked"
    assert check_draft(" ", (rule(),), approved=True).status == "not_checked"
    with pytest.raises(RuleValidationError):
        check_draft("x", (), approved=1)


@pytest.mark.parametrize("hidden", ["\x00", "\x1b", "\u200b", "\u200d", "\u202e", "\u2066", "\ufeff", "\ufe0f", "\u034f"])
def test_hidden_rejected_in_draft_terms_and_ids(hidden):
    with pytest.raises(RuleValidationError):
        check_draft("x" + hidden, ())
    with pytest.raises(RuleValidationError):
        rule(terms=("x" + hidden,))
    with pytest.raises(RuleValidationError):
        rule("x" + hidden)


def test_limits_and_malformed_definitions():
    assert check_draft("a" * 20000, (), approved=True).status == "not_checked"
    assert len(rule(terms=("a" * 120,)).terms[0]) == 120
    rules = tuple(rule(f"r{i}") for i in range(100))
    check_draft("x", rules, approved=True)
    for text, definitions in [("a" * 20001, ()), ("x", rules + (rule("extra"),)), ("x", (rule(), rule()))]:
        with pytest.raises(RuleValidationError):
            check_draft(text, definitions, approved=True)
    for terms in [(), (" ",), ("a" * 121,), tuple(str(i) for i in range(21)), ("A", "a"), (None,), ("a.b",)]:
        with pytest.raises(RuleValidationError):
            rule(terms=terms)
    with pytest.raises(RuleValidationError):
        rule(mode="regex")
    with pytest.raises(RuleValidationError):
        rule(severity="safe")
    with pytest.raises(RuleValidationError):
        rule(terms=["a"])
