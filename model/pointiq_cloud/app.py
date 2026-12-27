"""PointIQ Cloud: the hosted product.

One Flask process serves the marketing site (/), the app (/app), shared reports (/r/<token>),
the model API (/api/fit, /api/predict, ... from pointiq_model) and the account API below.

Auth is a bearer token (random, stored hashed, 30-day expiry) kept by the browser, so there is
no cookie to forge cross-site. Every team-data write checks the caller's role and uses
optimistic concurrency (version numbers) so two coaches editing at once can't silently
overwrite each other.
"""
from __future__ import annotations

import importlib
import importlib.util
import hashlib
import json
import os
import re
import secrets
import time
from collections import defaultdict, deque
from pathlib import Path

from flask import Flask, abort, g, jsonify, request, send_from_directory
from werkzeug.security import check_password_hash, generate_password_hash

from pointiq_model.server import create_app as create_model_app

from . import billing, db
from .plans import ADMIN_ROLES, PLANS, ROLES, TRIAL_DAYS, TRIAL_PLAN, WRITE_ROLES, effective_plan, limits, mrr

ROOT = Path(__file__).resolve().parents[2]  # repository root: index.html, landing.html, src/
STATIC_FILES = {"index.html", "landing.html", "share.html", "styles.css", "landing.css", "favicon.svg", "model/reports/demo/calibration.png"}
ADDON = importlib.util.find_spec("pointiq_agents") is not None
SESSION_DAYS = 30
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PW_METHOD = "pbkdf2:sha256:600000"  # OWASP-recommended; works on every Python build


class ApiError(Exception):
    def __init__(self, status, message, **extra):
        super().__init__(message)
        self.status, self.message, self.extra = status, message, extra


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class RateLimiter:
    """Small in-memory sliding window (per process) for login, signup and lead forms."""

    def __init__(self, limit, seconds):
        self.limit, self.seconds, self.hits = limit, seconds, defaultdict(deque)

    def check(self, key):
        q, now = self.hits[key], time.time()
        while q and now - q[0] > self.seconds:
            q.popleft()
        if len(q) >= self.limit:
            raise ApiError(429, "Too many attempts. Wait a minute and try again.")
        q.append(now)


def create_app(database: str | None = None, testing: bool = False) -> Flask:
    app = create_model_app()
    app.config.update(DATABASE=database or os.environ.get("POINTIQ_DB", str(ROOT / "model" / "pointiq.db")), TESTING=testing,
                      MAX_CONTENT_LENGTH=8 * 1024 * 1024)
    admins = {e.strip().lower() for e in os.environ.get("POINTIQ_ADMIN_EMAILS", "").split(",") if e.strip()}
    login_limit, form_limit = RateLimiter(10, 60), RateLimiter(5, 60)

    setup = db.connect(app.config["DATABASE"])
    db.init(setup)
    setup.close()

    # ---------------------------------------------------------------- plumbing
    def con():
        if "con" not in g:
            g.con = db.connect(app.config["DATABASE"])
        return g.con

    @app.teardown_appcontext
    def close(_exc):
        c = g.pop("con", None)
        if c is not None:
            c.close()

    @app.errorhandler(ApiError)
    def api_error(e):
        return jsonify({"error": e.message, **e.extra}), e.status

    def body():
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            raise ApiError(400, "Send a JSON object.")
        return data

    def ip():
        return request.headers.get("X-Forwarded-For", request.remote_addr or "?").split(",")[0].strip()

    def base_url():
        return os.environ.get("POINTIQ_BASE_URL", request.host_url.rstrip("/"))

    def current_user(required=True):
        auth = request.headers.get("Authorization", "")
        token = auth[7:] if auth.startswith("Bearer ") else None
        row = None
        if token:
            row = con().execute("SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash=? AND s.expires_at>?",
                                (_hash(token), time.time())).fetchone()
        if row is None and required:
            raise ApiError(401, "Sign in to continue.")
        return row

    def membership(user, org_id, roles=ROLES):
        m = con().execute("SELECT role FROM memberships WHERE user_id=? AND org_id=?", (user["id"], org_id)).fetchone()
        if m is None:
            raise ApiError(404, "Organization not found.")
        if m["role"] not in roles:
            raise ApiError(403, "Your role on this staff can't do that.")
        return m["role"]

    def org_plan(org_id):
        sub = con().execute("SELECT * FROM subscriptions WHERE org_id=?", (org_id,)).fetchone()
        key = effective_plan(sub)
        return key, sub

    def new_session(user_id):
        token = secrets.token_urlsafe(32)
        con().execute("INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
                      (_hash(token), user_id, db.now(), db.now() + SESSION_DAYS * 86400))
        return token

    def me_payload(user):
        orgs = []
        for m in con().execute("SELECT o.*, m.role FROM memberships m JOIN orgs o ON o.id=m.org_id WHERE m.user_id=? ORDER BY o.id", (user["id"],)):
            key, sub = org_plan(m["id"])
            teams = [dict(t) for t in con().execute("SELECT id, name, version, updated_at FROM teams WHERE org_id=? ORDER BY id", (m["id"],))]
            seats = con().execute("SELECT COUNT(*) FROM memberships WHERE org_id=?", (m["id"],)).fetchone()[0]
            orgs.append({
                "id": m["id"], "name": m["name"], "kind": m["kind"], "role": m["role"], "plan": key, "plan_name": PLANS[key]["name"],
                "status": sub["status"] if sub else "none", "subscribed_plan": sub["plan"] if sub else None,
                "interval": sub["interval"] if sub else None, "period_end": sub["current_period_end"] if sub else None,
                "has_billing": bool(sub and sub["stripe_customer"]), "features": PLANS[key]["features"],
                "limits": limits(key, sub["extra_teams"] if sub else 0), "seats_used": seats, "teams": teams,
            })
        return {"user": {"id": user["id"], "email": user["email"], "name": user["name"], "admin": user["email"] in admins}, "orgs": orgs}

    def create_org(user_id, name, kind):
        cur = con().execute("INSERT INTO orgs (name, kind, created_at) VALUES (?, ?, ?)", (name, kind, db.now()))
        org_id = cur.lastrowid
        con().execute("INSERT INTO memberships (user_id, org_id, role, created_at) VALUES (?, ?, 'owner', ?)", (user_id, org_id, db.now()))
        con().execute("INSERT INTO teams (org_id, name, state, version, updated_at) VALUES (?, ?, NULL, 0, ?)", (org_id, name, db.now()))
        con().execute("INSERT INTO subscriptions (org_id, plan, status, interval, current_period_end, updated_at) VALUES (?, ?, 'trialing', NULL, ?, ?)",
                      (org_id, TRIAL_PLAN, db.now() + TRIAL_DAYS * 86400, db.now()))
        return org_id

    def accept_invite(user, token):
        inv = con().execute("SELECT * FROM invites WHERE token_hash=? AND accepted_at IS NULL", (_hash(token),)).fetchone()
        if inv is None:
            raise ApiError(404, "This invite link is invalid or was already used.")
        key, sub = org_plan(inv["org_id"])
        seats = con().execute("SELECT COUNT(*) FROM memberships WHERE org_id=?", (inv["org_id"],)).fetchone()[0]
        already = con().execute("SELECT 1 FROM memberships WHERE org_id=? AND user_id=?", (inv["org_id"], user["id"])).fetchone()
        if not already:
            if seats >= limits(key)["seats"]:
                raise ApiError(402, f"This staff has used all {limits(key)['seats']} seats on its plan.")
            con().execute("INSERT INTO memberships (user_id, org_id, role, created_at) VALUES (?, ?, ?, ?)", (user["id"], inv["org_id"], inv["role"], db.now()))
        con().execute("UPDATE invites SET accepted_at=? WHERE token_hash=?", (db.now(), _hash(token)))
        db.log_event(con(), "invite_accepted", inv["org_id"], user["id"])

    # ---------------------------------------------------------------- auth
    @app.post("/api/auth/signup")
    def signup():
        login_limit.check("signup:" + ip())
        d = body()
        email, pw = str(d.get("email", "")).strip().lower(), str(d.get("password", ""))
        name, org_name = str(d.get("name", "")).strip()[:80], str(d.get("org_name", "")).strip()[:80]
        if not EMAIL_RE.match(email):
            raise ApiError(400, "Enter a valid email address.")
        if len(pw) < 8:
            raise ApiError(400, "Use a password of at least 8 characters.")
        if con().execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
            raise ApiError(409, "An account with this email already exists. Sign in instead.")
        con().execute("BEGIN")
        try:
            uid = con().execute("INSERT INTO users (email, name, pw_hash, created_at) VALUES (?, ?, ?, ?)",
                                (email, name, generate_password_hash(pw, method=PW_METHOD), db.now())).lastrowid
            if d.get("invite"):
                accept_invite({"id": uid}, str(d["invite"]))
            else:
                kind = d.get("kind") if d.get("kind") in ("team", "college", "club") else "team"
                org_id = create_org(uid, org_name or (name + "'s team" if name else "My team"), kind)
                db.log_event(con(), "signup", org_id, uid)
            token = new_session(uid)
            con().execute("COMMIT")
        except Exception:
            con().execute("ROLLBACK")
            raise
        user = con().execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        return jsonify({"token": token, **me_payload(user)}), 201

    @app.post("/api/auth/login")
    def login():
        d = body()
        email = str(d.get("email", "")).strip().lower()
        login_limit.check("login:" + ip() + ":" + email)
        user = con().execute("SELECT * FROM users WHERE email=?", (email,)).fetchone()
        if user is None or not check_password_hash(user["pw_hash"], str(d.get("password", ""))):
            raise ApiError(401, "Email or password is incorrect.")
        db.log_event(con(), "login", None, user["id"])
        return jsonify({"token": new_session(user["id"]), **me_payload(user)})

    @app.post("/api/auth/logout")
    def logout():
        auth = request.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            con().execute("DELETE FROM sessions WHERE token_hash=?", (_hash(auth[7:]),))
        return jsonify({"ok": True})

    @app.get("/api/me")
    def me():
        return jsonify(me_payload(current_user()))

    # ---------------------------------------------------------------- orgs, teams, staff
    @app.post("/api/orgs/<int:org_id>/teams")
    def add_team(org_id):
        user = current_user()
        membership(user, org_id, ADMIN_ROLES + ("coach",))
        key, sub = org_plan(org_id)
        count = con().execute("SELECT COUNT(*) FROM teams WHERE org_id=?", (org_id,)).fetchone()[0]
        cap = limits(key, sub["extra_teams"] if sub else 0)["teams"]
        if count >= cap:
            raise ApiError(402, f"Your plan includes {cap} team{'s' if cap != 1 else ''}. Upgrade to add more.", upgrade=True)
        name = str(body().get("name", "")).strip()[:80] or f"Team {count + 1}"
        tid = con().execute("INSERT INTO teams (org_id, name, state, version, updated_at) VALUES (?, ?, NULL, 0, ?)", (org_id, name, db.now())).lastrowid
        return jsonify({"id": tid, "name": name, "version": 0}), 201

    def team_for(user, team_id, roles=ROLES):
        t = con().execute("SELECT * FROM teams WHERE id=?", (team_id,)).fetchone()
        if t is None:
            raise ApiError(404, "Team not found.")
        role = membership(user, t["org_id"], roles)
        return t, role

    @app.get("/api/teams/<int:team_id>")
    def get_team(team_id):
        t, role = team_for(current_user(), team_id)
        return jsonify({"id": t["id"], "name": t["name"], "version": t["version"], "role": role, "state": json.loads(t["state"]) if t["state"] else None})

    @app.put("/api/teams/<int:team_id>")
    def put_team(team_id):
        user = current_user()
        t, _ = team_for(user, team_id, WRITE_ROLES)
        d = body()
        if not isinstance(d.get("state"), dict):
            raise ApiError(400, "state must be an object.")
        cur = con().execute("UPDATE teams SET state=?, version=version+1, updated_at=? WHERE id=? AND version=?",
                            (json.dumps(d["state"], separators=(",", ":")), db.now(), team_id, int(d.get("version", -1))))
        if cur.rowcount == 0:
            latest = con().execute("SELECT version, state FROM teams WHERE id=?", (team_id,)).fetchone()
            raise ApiError(409, "Someone on your staff saved newer changes.", version=latest["version"], state=json.loads(latest["state"]) if latest["state"] else None)
        return jsonify({"version": int(d["version"]) + 1})

    @app.get("/api/orgs/<int:org_id>/members")
    def members(org_id):
        user = current_user()
        membership(user, org_id)
        rows = con().execute("SELECT u.id, u.email, u.name, m.role FROM memberships m JOIN users u ON u.id=m.user_id WHERE m.org_id=? ORDER BY m.created_at", (org_id,))
        pending = con().execute("SELECT email, role, created_at FROM invites WHERE org_id=? AND accepted_at IS NULL ORDER BY created_at DESC LIMIT 20", (org_id,))
        return jsonify({"members": [dict(r) for r in rows], "pending": [dict(r) for r in pending]})

    @app.post("/api/orgs/<int:org_id>/invites")
    def invite(org_id):
        user = current_user()
        membership(user, org_id, ADMIN_ROLES + ("coach",))
        d = body()
        role = d.get("role") if d.get("role") in ("coach", "analyst", "athlete") else "coach"
        email = str(d.get("email", "")).strip().lower() or None
        token = secrets.token_urlsafe(24)
        con().execute("INSERT INTO invites (token_hash, org_id, email, role, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                      (_hash(token), org_id, email, role, user["id"], db.now()))
        db.log_event(con(), "invite_sent", org_id, user["id"])
        return jsonify({"link": f"{base_url()}/app#join-{token}", "token": token, "role": role}), 201

    @app.post("/api/invites/accept")
    def invites_accept():
        user = current_user()
        accept_invite(user, str(body().get("token", "")))
        return jsonify(me_payload(user))

    @app.patch("/api/orgs/<int:org_id>/members/<int:user_id>")
    def change_role(org_id, user_id):
        user = current_user()
        membership(user, org_id, ADMIN_ROLES)
        role = body().get("role")
        if role not in ("coach", "analyst", "athlete", "owner"):
            raise ApiError(400, "Unknown role.")
        if user_id == user["id"] and role != "owner":
            raise ApiError(400, "Transfer ownership before changing your own role.")
        con().execute("UPDATE memberships SET role=? WHERE org_id=? AND user_id=?", (role, org_id, user_id))
        return jsonify({"ok": True})

    @app.delete("/api/orgs/<int:org_id>/members/<int:user_id>")
    def remove_member(org_id, user_id):
        user = current_user()
        membership(user, org_id, ADMIN_ROLES)
        if user_id == user["id"]:
            raise ApiError(400, "Owners can't remove themselves.")
        con().execute("DELETE FROM memberships WHERE org_id=? AND user_id=?", (org_id, user_id))
        return jsonify({"ok": True})

    @app.patch("/api/orgs/<int:org_id>")
    def rename_org(org_id):
        user = current_user()
        membership(user, org_id, ADMIN_ROLES)
        name = str(body().get("name", "")).strip()[:80]
        if not name:
            raise ApiError(400, "Name can't be empty.")
        con().execute("UPDATE orgs SET name=? WHERE id=?", (name, org_id))
        return jsonify({"ok": True})

    # ---------------------------------------------------------------- club director view
    @app.get("/api/orgs/<int:org_id>/overview")
    def org_overview(org_id):
        user = current_user()
        membership(user, org_id, ADMIN_ROLES + ("coach",))
        key, _ = org_plan(org_id)
        if "org-admin" not in PLANS[key]["features"]:
            raise ApiError(402, "The director dashboard is part of the Club plan.", upgrade=True)
        out = []
        for t in con().execute("SELECT id, name, state, updated_at FROM teams WHERE org_id=? ORDER BY name", (org_id,)):
            st = json.loads(t["state"]) if t["state"] else {}
            team = (st.get("teams") or [{}])[0]
            matches = team.get("matches") or []
            wins = sum(1 for m in matches if m.get("result") == "W")
            out.append({"id": t["id"], "name": t["name"], "updated_at": t["updated_at"], "matches": len(matches), "wins": wins,
                        "rallies": len(team.get("rallies") or []), "players": len(team.get("players") or [])})
        return jsonify({"teams": out})

    # ---------------------------------------------------------------- billing
    @app.post("/api/billing/checkout")
    def checkout():
        user = current_user()
        d = body()
        org_id = int(d.get("org_id", 0))
        membership(user, org_id, ADMIN_ROLES)
        _, sub = org_plan(org_id)
        try:
            url = billing.create_checkout(org_id, str(d.get("plan")), str(d.get("interval", "annual")), user["email"],
                                          sub["stripe_customer"] if sub else None, base_url(), int(d.get("extra_teams", 0) or 0))
        except billing.BillingNotConfigured as e:
            raise ApiError(503, str(e))
        except ValueError as e:
            raise ApiError(400, str(e))
        db.log_event(con(), "checkout_started", org_id, user["id"])
        return jsonify({"url": url})

    @app.post("/api/billing/portal")
    def portal():
        user = current_user()
        org_id = int(body().get("org_id", 0))
        membership(user, org_id, ADMIN_ROLES)
        _, sub = org_plan(org_id)
        if not sub or not sub["stripe_customer"]:
            raise ApiError(400, "No billing account yet. Choose a plan first.")
        try:
            return jsonify({"url": billing.create_portal(sub["stripe_customer"], base_url())})
        except billing.BillingNotConfigured as e:
            raise ApiError(503, str(e))

    @app.post("/api/billing/webhook")
    def webhook():
        try:
            event = billing.verify_webhook(request.get_data(), request.headers.get("Stripe-Signature", ""))
        except billing.BillingNotConfigured as e:
            raise ApiError(503, str(e))
        except billing.BadSignature as e:
            raise ApiError(400, str(e))
        result = billing.apply_event(con(), event)
        if event.get("type") == "checkout.session.completed":
            db.log_event(con(), "subscribed", int((event["data"]["object"].get("metadata") or {}).get("org_id", 0)) or None)
        return jsonify({"ok": True, "result": result})

    # ---------------------------------------------------------------- share links
    SHARE_KINDS = ("match", "scout")

    @app.post("/api/shares")
    def create_share():
        user = current_user()
        d = body()
        t, _ = team_for(user, int(d.get("team_id", 0)), WRITE_ROLES)
        key, _ = org_plan(t["org_id"])
        if "share-links" not in PLANS[key]["features"]:
            raise ApiError(402, "Share links are part of the Team plan and up.", upgrade=True)
        if d.get("kind") not in SHARE_KINDS or not isinstance(d.get("payload"), dict):
            raise ApiError(400, "Unknown report type.")
        payload = json.dumps(d["payload"], separators=(",", ":"))
        if len(payload) > 400_000:
            raise ApiError(413, "Report is too large to share.")
        token = secrets.token_urlsafe(12)
        con().execute("INSERT INTO shares (token, org_id, team_id, kind, title, payload, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                      (token, t["org_id"], t["id"], d["kind"], str(d.get("title", "PointIQ report"))[:140], payload, user["id"], db.now()))
        db.log_event(con(), "share_created", t["org_id"], user["id"])
        return jsonify({"token": token, "url": f"{base_url()}/r/{token}"}), 201

    @app.get("/api/shares/<token>")
    def read_share(token):
        s = con().execute("SELECT s.*, o.name AS org_name FROM shares s JOIN orgs o ON o.id=s.org_id WHERE token=? AND revoked=0", (token,)).fetchone()
        if s is None:
            raise ApiError(404, "This report link doesn't exist or was turned off.")
        con().execute("UPDATE shares SET views=views+1 WHERE token=?", (token,))
        return jsonify({"kind": s["kind"], "title": s["title"], "org": s["org_name"], "created_at": s["created_at"], "payload": json.loads(s["payload"])})

    @app.delete("/api/shares/<token>")
    def revoke_share(token):
        user = current_user()
        s = con().execute("SELECT org_id FROM shares WHERE token=?", (token,)).fetchone()
        if s is None:
            raise ApiError(404, "Not found.")
        membership(user, s["org_id"], WRITE_ROLES)
        con().execute("UPDATE shares SET revoked=1 WHERE token=?", (token,))
        return jsonify({"ok": True})

    # ---------------------------------------------------------------- leads (demo requests from the website)
    @app.post("/api/leads")
    def leads():
        form_limit.check("lead:" + ip())
        d = body()
        email = str(d.get("email", "")).strip().lower()
        if not EMAIL_RE.match(email):
            raise ApiError(400, "Enter a valid email so we can reach you.")
        if d.get("website"):  # honeypot field humans never see
            return jsonify({"ok": True}), 201
        teams = d.get("teams")
        call_pref = "phone" if d.get("call_pref") == "phone" else "email"
        consent = 1 if call_pref == "phone" and d.get("call_consent") in (True, "on", "true", 1, "1") else 0
        if call_pref == "phone" and (not consent or len(re.sub(r"\D", "", str(d.get("phone", "")))) < 10):
            raise ApiError(400, "To get a call, add your phone number and check the consent box.")
        con().execute("INSERT INTO leads (name, email, org, role, level, teams, message, phone, call_pref, call_consent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                      (str(d.get("name", ""))[:80], email, str(d.get("org", ""))[:120], str(d.get("role", ""))[:60], str(d.get("level", ""))[:40],
                       int(teams) if str(teams or "").isdigit() else None, str(d.get("message", ""))[:2000], str(d.get("phone", ""))[:30], call_pref, consent, db.now()))
        return jsonify({"ok": True}), 201

    # ---------------------------------------------------------------- founder dashboard
    @app.get("/api/admin/metrics")
    def metrics():
        user = current_user()
        if user["email"] not in admins:
            raise ApiError(403, "Admins only.")
        c = con()
        subs = c.execute("SELECT * FROM subscriptions").fetchall()
        paying = [s for s in subs if s["status"] == "active" or (s["status"] == "trialing" and s["interval"] == "season")]
        trials = [s for s in subs if s["status"] == "trialing" and s["interval"] is None and effective_plan(s) != "starter"]
        week = time.time() - 7 * 86400
        count = lambda kind, since=0: c.execute("SELECT COUNT(*) FROM events WHERE kind=? AND created_at>?", (kind, since)).fetchone()[0]
        by_plan = defaultdict(int)
        for s in paying:
            by_plan[s["plan"]] += 1
        return jsonify({
            "mrr": round(sum(mrr(s["plan"], s["interval"]) for s in paying), 2),
            "arr": round(12 * sum(mrr(s["plan"], s["interval"]) for s in paying), 2),
            "paying_orgs": len(paying), "active_trials": len(trials), "by_plan": by_plan,
            "orgs": c.execute("SELECT COUNT(*) FROM orgs").fetchone()[0], "users": c.execute("SELECT COUNT(*) FROM users").fetchone()[0],
            "signups_7d": count("signup", week), "checkouts_started_7d": count("checkout_started", week), "shares_7d": count("share_created", week),
            "leads": [dict(r) for r in c.execute("SELECT name, email, org, role, level, teams, message, created_at FROM leads ORDER BY created_at DESC LIMIT 50")],
        })

    # ---------------------------------------------------------------- website, app and shared reports
    @app.get("/")
    def landing():
        return send_from_directory(ROOT, "landing.html")

    @app.get("/app")
    def app_shell():
        return send_from_directory(ROOT, "index.html")

    @app.get("/r/<token>")
    def share_page(token):
        return send_from_directory(ROOT, "share.html")

    @app.get("/<path:path>")
    def static_files(path):
        # Allowlist: never serve the database, backend source or anything outside the front end.
        if path in STATIC_FILES or (path.startswith("src/") and path.endswith(".js") and ".." not in path):
            return send_from_directory(ROOT, path)
        abort(404)

    @app.get("/api/cloud")
    def cloud_info():
        return jsonify({"cloud": True, "billing": bool(os.environ.get("STRIPE_SECRET_KEY")), "trial_days": TRIAL_DAYS, "addon": ADDON})

    # Optional add-on, installed separately: onboarding, in-app help and the founder's tools.
    if ADDON:
        importlib.import_module("pointiq_agents.routes").register(app, con, current_user, admins, ApiError)

    return app
