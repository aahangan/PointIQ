import base64
import hashlib
import hmac
import time
from datetime import datetime

import pytest

from pointiq_agents import agents, autopilot, hq, voice
from pointiq_agents.routes import import_accounts
from pointiq_agents.store import set_setting
from pointiq_cloud import db as cloud_db
from pointiq_cloud.app import create_app

PHONE = "+15555550100"  # test number, not a real person


@pytest.fixture()
def app(tmp_path, monkeypatch):
    for k in ("ANTHROPIC_API_KEY", "AGENT_MODEL", "SLACK_WEBHOOK_URL"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("POINTIQ_ADMIN_EMAILS", "founder@example.com")
    monkeypatch.setenv("SMTP_HOST", "smtp.test")
    monkeypatch.setenv("MAIL_FOOTER", "PointIQ, 123 Test St, Los Angeles CA")
    monkeypatch.setenv("POINTIQ_BASE_URL", "https://pointiq.test")
    monkeypatch.setenv("TWILIO_ACCOUNT_SID", "AC123")
    monkeypatch.setenv("TWILIO_AUTH_TOKEN", "tok")
    monkeypatch.setenv("TWILIO_NUMBER", "+15555550199")
    monkeypatch.setenv("FOUNDER_PHONE", PHONE)
    return create_app(str(tmp_path / "auto.db"), testing=True)


@pytest.fixture()
def con(app):
    c = cloud_db.connect(app.config["DATABASE"])
    hq.seed(c)
    yield c
    c.close()


@pytest.fixture()
def outbox(monkeypatch):
    sent = []
    monkeypatch.setattr(hq, "send_email", lambda to, subject, body: sent.append((to, subject, body)) or True)
    monkeypatch.setattr(autopilot, "in_window", lambda con, at=None: True)
    return sent


def make_outreach(con, n=1):
    import_accounts(con, "name,segment,contact_email,contact_name\n" + "\n".join(f"School {i},college-d1,coach{i}@school.edu,Kim {i}" for i in range(n)) + "\n")
    agents.run_marketing(con, make_content=False)
    con.execute("UPDATE drafts SET created_at=?", (time.time() - 7200,))  # past the hold window


def test_autopilot_sends_due_outreach_with_footer_and_opt_out(con, outbox):
    make_outreach(con, 3)
    r = autopilot.run_autopilot(con)
    assert r["sent"] == 3 and len(outbox) == 3
    assert all("no thanks" in body for _, _, body in outbox)
    assert con.execute("SELECT COUNT(*) FROM accounts WHERE status='contacted'").fetchone()[0] == 3
    assert autopilot.run_autopilot(con)["sent"] == 0  # nothing sent twice


def test_hold_window_gives_you_time_to_veto(con, outbox):
    make_outreach(con)
    con.execute("UPDATE drafts SET created_at=?", (time.time(),))
    assert autopilot.run_autopilot(con)["sent"] == 0 and not outbox


def test_placeholders_and_replies_are_left_for_you(con, outbox):
    make_outreach(con, 2)
    first, second = [r["id"] for r in con.execute("SELECT id FROM drafts ORDER BY id")]
    con.execute("UPDATE drafts SET body=body||' [your call notes]' WHERE id=?", (first,))
    cid = con.execute("SELECT id FROM contacts WHERE email='coach1@school.edu'").fetchone()[0]
    con.execute("INSERT INTO messages (direction, contact_id, from_addr, body, created_at) VALUES ('in', ?, 'coach1@school.edu', 'Sure, happy to chat', ?)", (cid, time.time()))
    r = autopilot.run_autopilot(con)
    assert r["sent"] == 0 and r["left_for_you"] == 1
    assert con.execute("SELECT status FROM drafts WHERE id=?", (second,)).fetchone()[0] == "rejected"


def test_opted_out_contacts_never_get_mail(con, outbox):
    make_outreach(con)
    con.execute("UPDATE contacts SET opted_out=1")
    assert autopilot.run_autopilot(con)["sent"] == 0 and not outbox


def test_daily_cap_and_window_and_footer(con, outbox, monkeypatch):
    set_setting(con, "daily_send_cap", "2")
    make_outreach(con, 5)
    assert autopilot.run_autopilot(con)["sent"] == 2
    assert "cap" in autopilot.run_autopilot(con)["waiting"]
    monkeypatch.delenv("MAIL_FOOTER")
    assert "MAIL_FOOTER" in autopilot.run_autopilot(con)["blocked"]
    set_setting(con, "autopilot_email", "off")
    assert autopilot.run_autopilot(con)["blocked"] == "autopilot is off"


def test_sending_window_is_weekday_business_hours(con):
    assert autopilot.in_window(con, datetime(2026, 12, 2, 10, 0))      # Wednesday 10:00
    assert not autopilot.in_window(con, datetime(2026, 12, 2, 21, 0))  # Wednesday 21:00
    assert not autopilot.in_window(con, datetime(2026, 12, 5, 10, 0))  # Saturday


def test_inbox_replies_are_never_autosent(app, con, outbox):
    app.test_client().post("/api/leads", json={"email": "jo@state.edu", "org": "State", "level": "NCAA D1"})
    agents.run_inbox(con)
    con.execute("UPDATE drafts SET created_at=?", (time.time() - 7200,))
    autopilot.run_autopilot(con)
    assert all(subj != "Re: Demo request" for _, subj, _ in outbox)
    assert con.execute("SELECT status FROM drafts WHERE kind='email_reply'").fetchone()[0] == "pending"


def test_call_request_requires_consent_and_phone(app):
    c = app.test_client()
    assert c.post("/api/leads", json={"email": "a@b.co", "call_pref": "phone", "phone": "916 555 0100"}).status_code == 400
    assert c.post("/api/leads", json={"email": "a@b.co", "call_pref": "phone", "call_consent": True}).status_code == 400
    assert c.post("/api/leads", json={"email": "a@b.co", "call_pref": "phone", "phone": "(916) 555-0100", "call_consent": True}).status_code == 201


def test_consented_lead_gets_callback_bridged_through_you(app, con, monkeypatch):
    monkeypatch.setattr(voice, "in_window", lambda con: True)
    c = app.test_client()
    c.post("/api/leads", json={"name": "Jo", "email": "jo@state.edu", "org": "State U", "level": "NCAA D1", "call_pref": "phone", "phone": "(916) 555-0100", "call_consent": True})
    c.post("/api/leads", json={"name": "No", "email": "no@x.edu", "org": "X", "level": "NCAA D1"})
    agents.run_inbox(con)
    cbs = con.execute("SELECT * FROM callbacks").fetchall()
    assert len(cbs) == 1 and cbs[0]["phone"] == "+19165550100" and "consent" in cbs[0]["consent_text"].lower()
    calls = []
    r = voice.run_callbacks(con, poster=lambda path, form: calls.append(form) or {"sid": "CA1"})
    assert r["calls"] == 1 and calls[0]["To"] == PHONE and calls[0]["Url"].endswith(f"/api/voice/bridge/{cbs[0]['id']}")
    assert voice.run_callbacks(con, poster=lambda p, f: {"sid": "x"})["calls"] == 0  # no repeat while calling


def sign(url, params):
    data = url + "".join(k + params[k] for k in sorted(params))
    return base64.b64encode(hmac.new(b"tok", data.encode(), hashlib.sha1).digest()).decode()


def test_twilio_webhooks_verify_signatures_and_route_calls(app, con):
    c = app.test_client()
    url = "https://pointiq.test/api/voice/inbound"
    assert c.post("/api/voice/inbound", data={"From": "+1999"}).status_code == 403
    r = c.post("/api/voice/inbound", data={"From": "+1999"}, headers={"X-Twilio-Signature": sign(url, {"From": "+1999"})})
    assert r.status_code == 200 and PHONE in r.get_data(as_text=True) and "<Dial" in r.get_data(as_text=True)
    p = {"DialCallStatus": "no-answer"}
    vm = c.post("/api/voice/inbound/after", data=p, headers={"X-Twilio-Signature": sign("https://pointiq.test/api/voice/inbound/after", p)})
    assert "<Record" in vm.get_data(as_text=True)
    p = {"From": "+1999", "TranscriptionText": "Hi, this is Coach Lee, call me back", "CallSid": "CA9", "RecordingUrl": "https://rec"}
    c.post("/api/voice/voicemail", data=p, headers={"X-Twilio-Signature": sign("https://pointiq.test/api/voice/voicemail", p)})
    assert "Coach Lee" in con.execute("SELECT body FROM messages WHERE from_addr='+1999'").fetchone()[0]
    assert agents.run_inbox(con)["replies_drafted"] >= 1  # voicemail lands in the inbox agent's queue


def test_e164_normalization():
    assert voice.e164("(916) 555-0100") == "+19165550100"
    assert voice.e164("1-916-555-0100") == "+19165550100"
    assert voice.e164("555-0100") is None


def test_inbound_replies_autosend_when_complete_and_not_sensitive(app, con, outbox, monkeypatch):
    monkeypatch.setenv("BOOKING_URL", "https://cal.example/pointiq")
    c = app.test_client()
    c.post("/api/leads", json={"name": "Jo", "email": "jo@state.edu", "org": "State", "level": "NCAA D1", "message": "Interested in a demo"})
    c.post("/api/leads", json={"name": "Al", "email": "al@x.edu", "org": "X", "level": "NCAA D1", "message": "Can we get a refund on the old plan?"})
    agents.run_inbox(con)
    con.execute("UPDATE drafts SET created_at=?", (time.time() - 7200,))
    autopilot.run_autopilot(con)
    sent_to = {to for to, _, _ in outbox}
    assert "jo@state.edu" in sent_to and "al@x.edu" not in sent_to
    assert any("cal.example/pointiq" in body for to, _, body in outbox if to == "jo@state.edu")


def test_weekly_report_emails_the_founder_once(app, con, outbox):
    assert hq.weekly_report(con, force=True)
    to, subject, body = outbox[-1]
    assert to == "founder@example.com" and "PointIQ weekly" in subject and "Open deals" in body


def test_prospect_reply_gets_booking_link_and_a_deal(app, con, outbox, monkeypatch):
    monkeypatch.setenv("BOOKING_URL", "https://cal.example/pointiq")
    make_outreach(con)
    autopilot.run_autopilot(con)  # outreach goes out
    c = app.test_client()
    monkeypatch.setenv("INBOUND_SECRET", "s")
    c.post("/api/agents/inbound", json={"from": "coach0@school.edu", "subject": "Re: Quick question", "text": "Problem #1 is very real for us. What times work?", "message_id": "m1"}, headers={"X-Inbound-Secret": "s"})
    agents.run_inbox(con)
    con.execute("UPDATE drafts SET created_at=?", (time.time() - 7200,))
    autopilot.run_autopilot(con)
    to, subj, body = outbox[-1]
    assert to == "coach0@school.edu" and "cal.example/pointiq" in body
    assert con.execute("SELECT stage FROM deals").fetchone()[0] == "advice_requested"
    assert con.execute("SELECT status FROM accounts").fetchone()[0] == "replied"


def test_failed_sends_are_reported(con, monkeypatch):
    monkeypatch.setattr(hq, "send_email", lambda *a: False)
    monkeypatch.setattr(autopilot, "in_window", lambda con, at=None: True)
    make_outreach(con)
    assert hq.run_autopilot_and_calls(con)["emails_failed"] == 1
