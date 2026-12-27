import json
import sys
import time
import types

import pytest

from pointiq_agents import agents, hq, llm
from pointiq_agents.routes import import_accounts
from pointiq_agents.store import recall
from pointiq_cloud import db as cloud_db
from pointiq_cloud.app import create_app

CSV = "name,segment,region,website,notes\n" + "".join(
    f"Sample Program {i},{seg},Elsewhere,,\n" for i, seg in enumerate(["college-d1"] * 20 + ["college-d2"] * 10 + ["college-d3"] * 8 + ["club"] * 6)) + "UCLA Women's Volleyball,college-d1,Los Angeles,,SoCal pilot: home program; start here\n"


@pytest.fixture()
def app(tmp_path, monkeypatch):
    for k in ("ANTHROPIC_API_KEY", "AGENT_MODEL", "SMTP_HOST", "SLACK_WEBHOOK_URL"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("POINTIQ_ADMIN_EMAILS", "founder@example.com")
    monkeypatch.setenv("INBOUND_SECRET", "s3cret")
    return create_app(str(tmp_path / "a.db"), testing=True)


@pytest.fixture()
def con(app):
    c = cloud_db.connect(app.config["DATABASE"])
    yield c
    c.close()


def signup(client, email, org="Bruins"):
    r = client.post("/api/auth/signup", json={"email": email, "password": "volleyball1", "name": "Pat Coach", "org_name": org})
    return {"Authorization": "Bearer " + r.get_json()["token"]}, r.get_json()


def test_brain_is_seeded_with_playbook(con):
    hq.seed(con)
    kinds = {r["kind"] for r in con.execute("SELECT DISTINCT kind FROM brain")}
    assert {"pain", "painkiller", "faq", "voice_rule", "content_topic", "icp"} <= kinds
    assert con.execute("SELECT COUNT(*) FROM brain WHERE kind='pain'").fetchone()[0] == 50


def test_all_agents_run_on_empty_company(con):
    out = hq.run(con, "all")
    assert set(out) == {"inbox", "delivery", "marketing", "sales", "autopilot"} and not any("error" in v for v in out.values())


def test_website_lead_becomes_crm_deal_and_draft_reply(app, con):
    c = app.test_client()
    c.post("/api/leads", json={"name": "Jo Smith", "email": "jo@state.edu", "org": "State U", "role": "Head coach", "level": "NCAA D1", "teams": 1, "message": "Scouting takes forever this season"})
    r = hq.run(con, "inbox")["inbox"]
    assert r["new_leads"] == 1 and r["replies_drafted"] == 1
    deal = con.execute("SELECT * FROM deals").fetchone()
    assert deal["stage"] == "lead" and deal["score"] >= 70 and deal["plan"] == "program"
    assert hq.run(con, "inbox")["inbox"]["new_leads"] == 0  # idempotent


def test_unsubscribe_is_respected(con):
    hq.seed(con)
    import_accounts(con, "name,segment,contact_email,contact_name\nX U,college-d1,coach@x.edu,Kim\n")
    cid = con.execute("SELECT id FROM contacts").fetchone()["id"]
    con.execute("INSERT INTO messages (direction, contact_id, from_addr, subject, body, created_at) VALUES ('in', ?, 'coach@x.edu', 'Re', 'Please remove me from your list', ?)", (cid, time.time()))
    r = agents.run_inbox(con)
    assert r["opted_out"] == 1 and r["replies_drafted"] == 0
    assert con.execute("SELECT opted_out FROM contacts WHERE id=?", (cid,)).fetchone()[0] == 1


def test_review_queue_learning_loop(con):
    hq.seed(con)
    import_accounts(con, "name,segment,contact_email,contact_name\nX U,college-d1,coach@x.edu,Kim Lee\n")
    agents.run_marketing(con, make_content=False)
    d = con.execute("SELECT * FROM drafts WHERE kind='outreach'").fetchone()
    assert "Kim" in d["body"] and "advice" in d["body"].lower() and "no thanks" in d["body"]
    short = "Hi Kim, quick question: is scouting your biggest time sink? Would love 10 min of advice.\n\nAahan"
    res = hq.decide(con, d["id"], "send", short)
    assert res["status"] == "approved" and not res["sent"]  # no SMTP configured: you send it yourself
    assert any("short" in r.lower() for r in res["learned"])
    assert recall(con, "voice_example", 5)
    assert con.execute("SELECT status FROM accounts").fetchone()[0] == "contacted"
    assert con.execute("SELECT COUNT(*) FROM messages WHERE direction='out'").fetchone()[0] == 1
    with pytest.raises(ValueError):
        hq.decide(con, d["id"], "approve")


def test_followup_after_silence(con):
    hq.seed(con)
    import_accounts(con, "name,segment,contact_email,contact_name\nX U,college-d1,coach@x.edu,Kim\n")
    agents.run_marketing(con, make_content=False)
    d = con.execute("SELECT id FROM drafts WHERE kind='outreach'").fetchone()
    hq.decide(con, d["id"], "approve")
    con.execute("UPDATE messages SET created_at=? WHERE direction='out'", (time.time() - 5 * 86400,))
    assert agents.draft_followups(con) == 1
    assert agents.draft_followups(con) == 0  # one per silence


def test_marketing_picks_ten_and_flags_missing_contacts(con):
    hq.seed(con)
    assert import_accounts(con, CSV) >= 40
    r = agents.run_marketing(con, make_content=True)
    assert r["leads_today"] == 10 and len(r["need_contact_lookup"]) == 10 and r["content_scripts"] == 3
    assert con.execute("SELECT COUNT(*) FROM accounts WHERE status='queued'").fetchone()[0] == 10
    assert "UCLA Women's Volleyball" in r["need_contact_lookup"]  # pilot program ranks first in its segment


def test_segment_weights_learn_from_wins(con):
    hq.seed(con)
    import_accounts(con, "name,segment\nA,hs\nB,hs\nC,club\n")
    before = agents.segment_weights(con)["hs"]
    for acc in con.execute("SELECT id FROM accounts WHERE segment='hs'").fetchall():
        con.execute("INSERT INTO deals (account_id, stage, created_at, updated_at) VALUES (?, 'won', 0, 0)", (acc[0],))
    assert agents.segment_weights(con)["hs"] > before


def test_delivery_onboards_to_first_win_and_asks_for_referral(app, con):
    c = app.test_client()
    h, me = signup(c, "coach@team.com")
    r = hq.run(con, "delivery")["delivery"]
    assert r["welcomes"] == 1
    c.post("/api/onboarding/intake", json={"goal": "scouting", "level": "hs", "next_match": "Friday"}, headers=h)
    status = c.get("/api/onboarding", headers=h).get_json()
    assert status["steps"][0]["done"] and not status["steps"][2]["done"]
    tid = me["orgs"][0]["teams"][0]["id"]
    c.put(f"/api/teams/{tid}", json={"version": 0, "state": {"version": 1, "teams": [{"matches": [{"id": "m1", "result": "W"}], "rallies": [1]}]}}, headers=h)
    r = hq.run(con, "delivery")["delivery"]
    assert r["referral_asks"] == 1
    assert c.get("/api/onboarding", headers=h).get_json()["done"]
    assert con.execute("SELECT stage FROM onboarding").fetchone()[0] == "first_win"


def test_stuck_customer_gets_nudge_and_shows_red(app, con):
    c = app.test_client()
    signup(c, "slow@team.com")
    hq.run(con, "delivery")
    con.execute("UPDATE onboarding SET stage_since=?", (time.time() - 6 * 86400,))
    r = hq.run(con, "delivery")["delivery"]
    assert r["nudges"] == 1 and r["red"] == 1


def test_help_answers_from_faq_and_learns_new_answers(app, con):
    c = app.test_client()
    h, _ = signup(c, "coach@team.com")
    a = c.post("/api/help", json={"question": "Can my players see it?"}, headers=h).get_json()
    assert a["status"] == "answered_auto" and "view-only" in a["answer"]
    q = c.post("/api/help", json={"question": "Does PointIQ work for beach volleyball pairs?"}, headers=h).get_json()
    assert q["status"] == "queued"
    hq.run(con, "delivery")
    d = con.execute("SELECT id FROM drafts WHERE kind='answer'").fetchone()
    hq.decide(con, d["id"], "approve", "Not yet: PointIQ models six-player indoor rotations. Beach is on the roadmap.")
    again = c.post("/api/help", json={"question": "Does it work for beach volleyball pairs?"}, headers=h).get_json()
    assert again["status"] == "answered_auto" and "Beach is on the roadmap" in again["answer"]


def test_call_review_coaches_and_feeds_the_brain(con):
    hq.seed(con)
    t = "\n".join([
        "Me: Thanks for the time. How's the season going? What's the hardest problem for your staff?",
        "Coach: Fine, but scouting is our biggest problem. My GA spends hours every night.",
        "Me: How many hours a week? And what do you use today, Hudl?",
        "Coach: About six. We already have VolleyMetrics. Honestly it's expensive enough.",
        "Me: Let me show you your next opponent. Annual is $1,490. Next step: a trial this week, I'll send you a calendar invite.",
    ])
    a = agents.analyze_call(con, t)
    assert all(s["done"] for s in a["steps"])
    assert {o["objection"] for o in a["objections"]} >= {"price", "have-hudl"}
    assert 0 < a["talk_ratio"] < 1
    assert {r["key"] for r in recall(con, "objection")} >= {"price", "have-hudl"}
    topics_before = con.execute("SELECT COUNT(*) FROM brain WHERE kind='content_topic'").fetchone()[0]
    assert agents.friday_handoff(con)["topics_from_objections"] >= 2
    assert con.execute("SELECT COUNT(*) FROM brain WHERE kind='content_topic'").fetchone()[0] > topics_before


def test_mock_buyer_without_model_walks_objections(con):
    first = agents.mock_buyer_turn(con, "D1 head coach", [])
    second = agents.mock_buyer_turn(con, "D1 head coach", [{"role": "buyer", "text": first}, {"role": "me", "text": "Hi!"}])
    assert first != second and "VolleyMetrics" in second


def test_hq_is_founder_only_and_inbound_needs_secret(app):
    c = app.test_client()
    coach, _ = signup(c, "coach@team.com")
    assert c.get("/api/hq/dashboard", headers=coach).status_code == 403
    founder, _ = signup(c, "founder@example.com", "PointIQ")
    d = c.get("/api/hq/dashboard", headers=founder).get_json()
    assert d["model"] is False and "inbox" in d["schedule"]
    assert c.post("/api/hq/accounts/import", json={"csv": CSV}, headers=founder).get_json()["imported"] >= 40
    assert c.post("/api/hq/run", json={"agent": "all"}, headers=founder).status_code == 200
    assert c.post("/api/agents/inbound", json={"from": "a@b.co", "text": "hi"}).status_code == 403
    ok = c.post("/api/agents/inbound", json={"from": "a@b.co", "subject": "Pricing?", "text": "What does a club plan cost?", "message_id": "x1"}, headers={"X-Inbound-Secret": "s3cret"})
    assert ok.status_code == 201
    dup = c.post("/api/agents/inbound", json={"from": "a@b.co", "text": "again", "message_id": "x1"}, headers={"X-Inbound-Secret": "s3cret"})
    assert dup.get_json()["duplicate"]
    drafts = c.post("/api/hq/run", json={"agent": "inbox"}, headers=founder).get_json()
    assert drafts["inbox"]["replies_drafted"] == 1


def test_llm_uses_configured_model_with_fallbacks_and_handles_refusal(monkeypatch):
    calls = {}

    class Block:
        type, text = "text", "Model draft"

    class FakeMessages:
        def __init__(self, stop):
            self.stop = stop

        def create(self, **kw):
            calls.update(kw)
            return types.SimpleNamespace(stop_reason=self.stop, content=[Block()])

    def install(stop):
        fake = types.ModuleType("anthropic")
        fake.Anthropic = lambda: types.SimpleNamespace(beta=types.SimpleNamespace(messages=FakeMessages(stop)))
        for name in ("RateLimitError", "APIStatusError", "APIConnectionError"):
            setattr(fake, name, type(name, (Exception,), {}))
        monkeypatch.setitem(sys.modules, "anthropic", fake)

    assert llm.write("s", "p", "fallback") == ("fallback", "template")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
    monkeypatch.setenv("AGENT_MODEL", "model-under-test")
    install("end_turn")
    assert llm.write("sys", "prompt", "fallback") == ("Model draft", "model")
    assert calls["model"] == "model-under-test" and calls["fallbacks"] == "default" and calls["betas"] == ["server-side-fallback-2026-07-01"]
    install("refusal")
    assert llm.write("sys", "prompt", "fallback") == ("fallback", "template")


def test_playbook_document_renders():
    from pointiq_agents.docs import playbook_markdown
    md = playbook_markdown()
    assert md.count("\n1. ") >= 1 and "Ask for advice" in md and "50 observable problems" in md


def test_cron_trigger_requires_secret(app, monkeypatch):
    c = app.test_client()
    assert c.post("/api/agents/cron/inbox").status_code == 403
    monkeypatch.setenv("CRON_SECRET", "tick")
    assert c.post("/api/agents/cron/inbox", headers={"X-Cron-Secret": "nope"}).status_code == 403
    r = c.post("/api/agents/cron/marketing", headers={"X-Cron-Secret": "tick"})
    assert r.status_code == 200 and "marketing" in r.get_json()
    assert c.post("/api/agents/cron/bogus", headers={"X-Cron-Secret": "tick"}).status_code == 400


def test_call_review_credits_only_the_seller(con):
    a = agents.analyze_call(con, "Me: Hi there.\nCoach: We use VolleyMetrics today and it's expensive.\nMe: Got it.")
    assert not next(s for s in a["steps"] if s["step"] == "current")["done"]  # the buyer said it, not you
    assert {o["objection"] for o in a["objections"]} >= {"price", "have-hudl"}


def test_founder_account_is_not_onboarded(app, con):
    signup(app.test_client(), "founder@example.com", "PointIQ")
    assert hq.run(con, "delivery")["delivery"].get("welcomes", 0) == 0


def test_sales_notes_follow_the_customer_into_onboarding(app, con):
    c = app.test_client()
    c.post("/api/leads", json={"name": "Jo", "email": "jo@state.edu", "org": "State U", "role": "Head coach", "level": "NCAA D1"})
    hq.run(con, "inbox")
    deal = con.execute("SELECT id FROM deals").fetchone()["id"]
    h, _ = signup(c, "jo@state.edu", "State U Volleyball")
    c.post("/api/onboarding/intake", json={"goal": "scouting"}, headers=h)  # onboarding row exists before the agent runs
    founder, _ = signup(c, "founder@example.com", "PointIQ")
    c.patch(f"/api/hq/deals/{deal}", json={"pains": ["Scouting takes all night"], "commitments": ["Load their next opponent"]}, headers=founder)
    hq.run(con, "delivery")
    board = hq.dashboard(con)["onboarding"]
    assert [b["name"] for b in board] == ["State U Volleyball"]  # the founder's own org is hidden
    assert board[0]["notes"] == ["Pain: Scouting takes all night", "Promised: Load their next opponent"]
    assert con.execute("SELECT stage FROM deals WHERE id=?", (deal,)).fetchone()[0] == "trial"
