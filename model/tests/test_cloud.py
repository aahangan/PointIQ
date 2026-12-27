import hashlib
import importlib.util
import hmac
import json
import re
import time
from pathlib import Path

import pytest

from pointiq_cloud import billing
from pointiq_cloud.app import create_app
from pointiq_cloud.plans import PLANS

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("POINTIQ_ADMIN_EMAILS", "founder@example.com")
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", "whsec_test")
    app = create_app(str(tmp_path / "t.db"), testing=True)
    return app.test_client()


def signup(c, email="coach@example.com", **extra):
    r = c.post("/api/auth/signup", json={"email": email, "password": "volleyball1", "name": "Coach", "org_name": "Bruins", **extra})
    assert r.status_code == 201, r.get_json()
    d = r.get_json()
    return d["token"], d


def auth(t):
    return {"Authorization": f"Bearer {t}"}


def signed(payload: dict, secret="whsec_test", ts=None):
    raw = json.dumps(payload).encode()
    ts = ts or int(time.time())
    sig = hmac.new(secret.encode(), f"{ts}.".encode() + raw, hashlib.sha256).hexdigest()
    return raw, {"Stripe-Signature": f"t={ts},v1={sig}", "Content-Type": "application/json"}


def test_signup_starts_a_trial_with_a_team(client):
    token, d = signup(client)
    org = d["orgs"][0]
    assert org["role"] == "owner" and org["plan"] == "program" and org["status"] == "trialing"
    assert len(org["teams"]) == 1 and "model-lab" in org["features"]
    assert client.get("/api/me", headers=auth(token)).status_code == 200
    assert client.get("/api/me").status_code == 401


def test_signup_validation_and_duplicates(client):
    assert client.post("/api/auth/signup", json={"email": "bad", "password": "volleyball1"}).status_code == 400
    assert client.post("/api/auth/signup", json={"email": "a@b.co", "password": "short"}).status_code == 400
    signup(client)
    assert client.post("/api/auth/signup", json={"email": "coach@example.com", "password": "volleyball1"}).status_code == 409


def test_login_logout(client):
    signup(client)
    assert client.post("/api/auth/login", json={"email": "coach@example.com", "password": "wrong-pass"}).status_code == 401
    r = client.post("/api/auth/login", json={"email": "COACH@example.com", "password": "volleyball1"})
    token = r.get_json()["token"]
    assert client.post("/api/auth/logout", headers=auth(token)).status_code == 200
    assert client.get("/api/me", headers=auth(token)).status_code == 401


def test_login_rate_limited(client):
    signup(client)
    codes = [client.post("/api/auth/login", json={"email": "coach@example.com", "password": "nope-nope"}).status_code for _ in range(12)]
    assert 429 in codes


def test_team_state_sync_with_conflicts(client):
    token, d = signup(client)
    tid = d["orgs"][0]["teams"][0]["id"]
    r = client.put(f"/api/teams/{tid}", json={"state": {"a": 1}, "version": 0}, headers=auth(token))
    assert r.get_json()["version"] == 1
    stale = client.put(f"/api/teams/{tid}", json={"state": {"a": 2}, "version": 0}, headers=auth(token))
    assert stale.status_code == 409 and stale.get_json()["state"] == {"a": 1} and stale.get_json()["version"] == 1
    got = client.get(f"/api/teams/{tid}", headers=auth(token)).get_json()
    assert got["state"] == {"a": 1} and got["version"] == 1


def test_other_orgs_data_is_private(client):
    t1, d1 = signup(client, "one@example.com")
    t2, _ = signup(client, "two@example.com")
    tid = d1["orgs"][0]["teams"][0]["id"]
    assert client.get(f"/api/teams/{tid}", headers=auth(t2)).status_code == 404
    assert client.put(f"/api/teams/{tid}", json={"state": {}, "version": 0}, headers=auth(t2)).status_code == 404


def test_invites_roles_and_seat_limits(client):
    owner, d = signup(client)
    org_id, tid = d["orgs"][0]["id"], d["orgs"][0]["teams"][0]["id"]
    inv = client.post(f"/api/orgs/{org_id}/invites", json={"role": "athlete"}, headers=auth(owner)).get_json()
    athlete, d2 = signup(client, "player@example.com", invite=inv["token"])
    assert d2["orgs"][0]["role"] == "athlete"
    assert client.get(f"/api/teams/{tid}", headers=auth(athlete)).status_code == 200
    assert client.put(f"/api/teams/{tid}", json={"state": {}, "version": 0}, headers=auth(athlete)).status_code == 403  # read-only
    assert client.post(f"/api/orgs/{org_id}/invites", json={}, headers=auth(athlete)).status_code == 403
    # reused invite link fails
    assert client.post("/api/invites/accept", json={"token": inv["token"]}, headers=auth(athlete)).status_code == 404
    members = client.get(f"/api/orgs/{org_id}/members", headers=auth(owner)).get_json()["members"]
    assert {m["role"] for m in members} == {"owner", "athlete"}


def test_team_limits_follow_plan(client):
    token, d = signup(client)
    org_id = d["orgs"][0]["id"]
    for _ in range(2):  # trial = Program = 3 teams
        assert client.post(f"/api/orgs/{org_id}/teams", json={"name": "JV"}, headers=auth(token)).status_code == 201
    r = client.post(f"/api/orgs/{org_id}/teams", json={"name": "Freshman"}, headers=auth(token))
    assert r.status_code == 402 and r.get_json()["upgrade"]


def test_expired_trial_falls_back_to_starter(client):
    token, d = signup(client)
    org_id = d["orgs"][0]["id"]
    from pointiq_cloud import db
    con = db.connect(client.application.config["DATABASE"])
    con.execute("UPDATE subscriptions SET current_period_end=? WHERE org_id=?", (time.time() - 10, org_id))
    con.close()
    org = client.get("/api/me", headers=auth(token)).get_json()["orgs"][0]
    assert org["plan"] == "starter" and "lineup-lab" not in org["features"]


def test_webhook_rejects_forged_and_stale_signatures(client):
    raw, headers = signed({"type": "checkout.session.completed"}, secret="wrong")
    assert client.post("/api/billing/webhook", data=raw, headers=headers).status_code == 400
    raw, headers = signed({"type": "x"}, ts=int(time.time()) - 3600)
    assert client.post("/api/billing/webhook", data=raw, headers=headers).status_code == 400


def test_webhook_activates_and_cancels_subscription(client):
    token, d = signup(client)
    org_id = d["orgs"][0]["id"]
    evt = {"type": "checkout.session.completed", "data": {"object": {"client_reference_id": str(org_id), "customer": "cus_1", "subscription": "sub_1",
           "metadata": {"org_id": str(org_id), "plan": "recruit", "interval": "annual"}}}}
    raw, headers = signed(evt)
    assert client.post("/api/billing/webhook", data=raw, headers=headers).status_code == 200
    org = client.get("/api/me", headers=auth(token)).get_json()["orgs"][0]
    assert org["plan"] == "recruit" and org["status"] == "active" and org["has_billing"] and "recruiting" in org["features"]
    raw, headers = signed({"type": "customer.subscription.deleted", "data": {"object": {"id": "sub_1", "status": "canceled"}}})
    client.post("/api/billing/webhook", data=raw, headers=headers)
    assert client.get("/api/me", headers=auth(token)).get_json()["orgs"][0]["plan"] == "starter"


def test_season_pass_expires(client):
    token, d = signup(client)
    org_id = d["orgs"][0]["id"]
    evt = {"type": "checkout.session.completed", "data": {"object": {"customer": "cus_2", "metadata": {"org_id": str(org_id), "plan": "coach", "interval": "season"}}}}
    raw, headers = signed(evt)
    client.post("/api/billing/webhook", data=raw, headers=headers)
    org = client.get("/api/me", headers=auth(token)).get_json()["orgs"][0]
    assert org["plan"] == "coach" and org["period_end"] > time.time() + 100 * 86400


def test_checkout_needs_stripe_config(client, monkeypatch):
    monkeypatch.delenv("STRIPE_SECRET_KEY", raising=False)
    token, d = signup(client)
    r = client.post("/api/billing/checkout", json={"org_id": d["orgs"][0]["id"], "plan": "program", "interval": "annual"}, headers=auth(token))
    assert r.status_code == 503


def test_checkout_builds_stripe_session(client, monkeypatch):
    calls = {}

    class FakeSession:
        @staticmethod
        def create(**kw):
            calls.update(kw)
            return type("S", (), {"url": "https://checkout.stripe.test/s"})()

    import types
    fake = types.SimpleNamespace(api_key=None, checkout=types.SimpleNamespace(Session=FakeSession))
    monkeypatch.setattr(billing, "_stripe", lambda: fake)
    monkeypatch.setenv("STRIPE_PRICE_PROGRAM_ANNUAL", "price_123")
    token, d = signup(client)
    org_id = d["orgs"][0]["id"]
    r = client.post("/api/billing/checkout", json={"org_id": org_id, "plan": "program", "interval": "annual"}, headers=auth(token))
    assert r.get_json()["url"].startswith("https://checkout.stripe.test")
    assert calls["mode"] == "subscription" and calls["line_items"][0]["price"] == "price_123" and calls["metadata"]["org_id"] == str(org_id)


def test_share_links(client):
    token, d = signup(client)
    tid = d["orgs"][0]["teams"][0]["id"]
    r = client.post("/api/shares", json={"team_id": tid, "kind": "match", "title": "vs State", "payload": {"sets": [[25, 20]]}}, headers=auth(token))
    tok = r.get_json()["token"]
    pub = client.get(f"/api/shares/{tok}").get_json()
    assert pub["title"] == "vs State" and pub["payload"]["sets"] == [[25, 20]] and pub["org"] == "Bruins"
    assert client.post("/api/shares", json={"team_id": tid, "kind": "html", "payload": {}}, headers=auth(token)).status_code == 400
    client.delete(f"/api/shares/{tok}", headers=auth(token))
    assert client.get(f"/api/shares/{tok}").status_code == 404


def test_leads_and_founder_metrics(client):
    assert client.post("/api/leads", json={"email": "ad@school.edu", "org": "State U", "level": "D1"}).status_code == 201
    assert client.post("/api/leads", json={"email": "nope"}).status_code == 400
    coach, _ = signup(client)
    assert client.get("/api/admin/metrics", headers=auth(coach)).status_code == 403
    founder, _ = signup(client, "founder@example.com")
    m = client.get("/api/admin/metrics", headers=auth(founder)).get_json()
    assert m["orgs"] == 2 and m["active_trials"] == 2 and m["leads"][0]["org"] == "State U"


def test_static_allowlist(client):
    assert client.get("/").status_code == 200
    assert client.get("/app").status_code == 200
    assert client.get("/src/app/main.js").status_code == 200
    for path in ("/model/pointiq.db", "/model/pointiq_cloud/app.py", "/README.md", "/.git/config", "/src/../model/requirements.txt"):
        assert client.get(path).status_code == 404, path


def test_plans_match_front_end():
    js = (ROOT / "src/engine/plans.js").read_text()
    for key, plan in PLANS.items():
        block = re.search(r"key: '%s'.*?features: \[(.*?)\]" % key, js, re.S)
        assert block, key
        js_features = re.findall(r"'([a-z-]+)'", block.group(1))
        assert sorted(js_features) == sorted(plan["features"]), key
        for interval, price in plan["price"].items():
            assert re.search(r"key: '%s'[^\n]*%s: %d" % (key, interval, price), js), (key, interval)


def test_runs_with_or_without_the_addon(client):
    installed = importlib.util.find_spec("pointiq_agents") is not None
    assert client.get("/api/cloud").get_json()["addon"] is installed
    user, _ = signup(client, "coach@example.com")
    assert client.get("/api/onboarding", headers=auth(user)).status_code == (200 if installed else 404)
