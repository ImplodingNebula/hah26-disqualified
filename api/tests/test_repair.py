"""One focused test per repair rule. Each fails if the matching guard in app/validate.py is removed."""
from app.validate import check_record, repair_record

from .conftest import fx, good_effects, record


def repaired(ctx, effects, **kw):
    rec, _ = repair_record(record(effects, **kw), ctx)
    return rec


def by_node(rec):
    return {e["node"]: e for e in rec["effects"]}


def test_good_record_passes_strict_check(ctx):
    assert check_record(record(good_effects()), ctx) == []


def test_unknown_node_is_dropped(ctx):
    rec, notes = repair_record(record(good_effects() + [fx(5, "ghost", "core", 1)]), ctx)
    assert "ghost" not in by_node(rec)
    assert any("unknown node 'ghost'" in n for n in notes)
    assert check_record(rec, ctx) == []


def test_non_neighbour_via_is_reassigned_to_a_neighbour_with_a_lower_hop(ctx):
    # mobile's only neighbour is eng, which sits at hop 1; 'support' is not a neighbour of mobile.
    effects = good_effects() + [fx(5, "mobile", "support", 3)]
    rec = repaired(ctx, effects)
    assert by_node(rec)["mobile"]["via"] == "eng"
    assert by_node(rec)["mobile"]["hop"] == 2
    assert check_record(rec, ctx) == []


def test_effect_with_no_reachable_neighbour_is_dropped(ctx):
    rec = repaired(ctx, good_effects() + [fx(5, "x3", "core", 1)])  # x3 is not connected to the epicentre
    assert "x3" not in by_node(rec)


def test_hop_is_recomputed_from_the_chain(ctx):
    effects = good_effects()
    effects[1]["hop"] = 3  # qa claims hop 3 but its via (core) is at hop 0
    rec = repaired(ctx, effects)
    assert by_node(rec)["qa"]["hop"] == 1


def test_hop_above_four_is_dropped(ctx):
    chain = [fx(1, "x1", None, 0)] + [fx(i + 1, f"x{i + 1}", f"x{i}", i) for i in range(1, 6)]
    rec = repaired(ctx, chain, epicentres=("x1",))
    assert "x6" not in by_node(rec) and "x5" in by_node(rec)


def test_only_three_strongest_effects_per_node_survive(ctx):
    extra = [fx(5 + i, "qa", "core", 1, strength=s) for i, s in enumerate([0.2, 0.9, 0.7])]
    rec = repaired(ctx, good_effects() + extra)
    strengths = sorted(e["strength"] for e in rec["effects"] if e["node"] == "qa")
    assert strengths == [0.5, 0.7, 0.9]  # the 0.2 effect is the weakest of four


def test_unknown_evidence_ids_are_dropped(ctx):
    ev = [{"type": "policy", "id": "pol-ghost", "quote": ""}, {"type": "event", "id": "evt-ghost", "quote": "x"},
          {"type": "event", "id": "evt-1", "quote": "before"}]
    effects = good_effects()
    effects[0]["evidence"] = ev
    kept = by_node(repaired(ctx, effects))["core"]["evidence"]
    assert [e["id"] for e in kept] == ["evt-1"]


def test_policy_quote_that_is_not_exact_is_blanked_but_citation_kept(ctx):
    effects = good_effects()
    effects[0]["evidence"] = [{"type": "policy", "id": "pol-notice", "quote": "twelve weeks of paid notice"}]
    ev = by_node(repaired(ctx, effects))["core"]["evidence"]
    assert ev == [{"type": "policy", "id": "pol-notice", "quote": ""}]


def test_exact_policy_quote_is_kept(ctx):
    effects = good_effects()
    effects[0]["evidence"] = [{"type": "policy", "id": "pol-notice", "quote": "twelve weeks of notice"}]
    assert by_node(repaired(ctx, effects))["core"]["evidence"][0]["quote"] == "twelve weeks of notice"


def test_strength_is_clamped(ctx):
    effects = good_effects()
    effects[0]["strength"] = 7
    effects[1]["strength"] = -3
    rec = by_node(repaired(ctx, effects))
    assert rec["core"]["strength"] == 1.0 and rec["qa"]["strength"] == 0.05


def test_strict_check_reports_each_rule(ctx):
    bad = good_effects()
    bad[1]["via"] = "mobile"          # not a neighbour of qa
    bad[2]["hop"] = 4                 # no effect at hop 3
    bad[3]["node"] = "ghost"          # unknown node
    problems = " | ".join(check_record(record(bad), ctx))
    assert "not a neighbour" in problems and "hop 3" in problems and "not a known node" in problems
