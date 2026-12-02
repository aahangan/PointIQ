"""HTTP API for Agent HQ (founder only), customer onboarding and help, and inbound email."""
from __future__ import annotations

import csv
import hmac
import sqlite3
import io
import json
import os

from flask import Response, jsonify, request

from . import agents, hq, playbook as pb, voice
from .store import DEFAULT_SETTINGS, get_setting, init, jload, now, recall, remember, rows, set_setting

ACCOUNT_STATUSES = ("new", "queued", "contacted", "replied", "call", "trial", "customer", "lost", "not_fit")
DEAL_STAGES = ("lead", "advice_requested", "call_booked", "demo", "trial", "won", "lost")


def register(app, con, current_user, admins, ApiError):
    setup = app.config["DATABASE"]
    from pointiq_cloud import db as cloud_db
    c0 = cloud_db.connect(setup)
    init(c0)
    hq.seed(c0)
    c0.close()

    def body():
        d = request.get_json(silent=True)
        if not isinstance(d, dict):
            raise ApiError(400, "Send a JSON object.")
        return d

    def founder():
        u = current_user()
        if u["email"] not in admins:
            raise ApiError(403, "Agent HQ is for the founder account (POINTIQ_ADMIN_EMAILS).")
        return u

    def my_org(user):
        m = con().execute("SELECT org_id, role FROM memberships WHERE user_id=? ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'coach' THEN 1 ELSE 2 END LIMIT 1", (user["id"],)).fetchone()
        if m is None:
            raise ApiError(404, "No team yet.")
        return m["org_id"]

    # ------------------------------------------------------------ founder: dashboard and runs
    @app.get("/api/hq/dashboard")
    def hq_dashboard():
        founder()
        return jsonify(hq.dashboard(con()))

    @app.post("/api/hq/run")
    def hq_run():
        founder()
        name = body().get("agent", "all")
        if name != "all" and name not in hq.AGENTS:
            raise ApiError(400, "Unknown agent.")
        return jsonify(hq.run(con(), name))

    @app.patch("/api/hq/settings")
    def hq_settings():
        founder()
        d = body()
        for k, v in d.items():
            if k not in DEFAULT_SETTINGS:
                raise ApiError(400, f"Unknown setting {k}.")
            set_setting(con(), k, str(v))
        return jsonify({k: get_setting(con(), k) for k in DEFAULT_SETTINGS})

    # ------------------------------------------------------------ review queue (human in the loop)
    @app.get("/api/hq/drafts")
    def hq_drafts():
        founder()
        status = request.args.get("status", "pending")
        return jsonify(rows(con().execute("SELECT * FROM drafts WHERE status=? ORDER BY created_at DESC LIMIT 200", (status,))))

    @app.post("/api/hq/drafts/<int:draft_id>")
    def hq_decide(draft_id):
        founder()
        d = body()
        if d.get("action") not in ("approve", "send", "reject"):
            raise ApiError(400, "action must be approve, send or reject.")
        try:
            return jsonify(hq.decide(con(), draft_id, d["action"], d.get("body")))
        except ValueError as e:
            raise ApiError(409, str(e))

    # ------------------------------------------------------------ CRM: accounts, contacts, deals, calls
    @app.get("/api/hq/accounts")
    def hq_accounts():
        founder()
        st = request.args.get("status")
        q = "SELECT a.*, (SELECT email FROM contacts c WHERE c.account_id=a.id AND c.opted_out=0 ORDER BY id LIMIT 1) AS email, (SELECT name FROM contacts c WHERE c.account_id=a.id ORDER BY id LIMIT 1) AS contact FROM accounts a"
        args = ()
        if st:
            q += " WHERE a.status=?"
            args = (st,)
        return jsonify(rows(con().execute(q + " ORDER BY a.fit_score DESC, a.name LIMIT 500", args)))

    @app.post("/api/hq/accounts/import")
    def hq_import():
        founder()
        text = str(body().get("csv", ""))
        n = import_accounts(con(), text)
        return jsonify({"imported": n})

    @app.patch("/api/hq/accounts/<int:acc_id>")
    def hq_account(acc_id):
        founder()
        d = body()
        if d.get("status"):
            if d["status"] not in ACCOUNT_STATUSES:
                raise ApiError(400, "Unknown status.")
            con().execute("UPDATE accounts SET status=?, updated_at=? WHERE id=?", (d["status"], now(), acc_id))
            if d["status"] == "not_fit" and d.get("reason"):  # lead-quality feedback teaches the marketing agent
                remember(con(), "lead_feedback", f"acc{acc_id}", d["reason"], "you")
        ct = d.get("contact")
        if isinstance(ct, dict) and ct.get("email"):
            con().execute("INSERT INTO contacts (account_id, name, role, email, source, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                          (acc_id, ct.get("name", ""), ct.get("role", ""), ct["email"].strip(), ct.get("source", "public staff directory"), now()))
            if con().execute("SELECT status FROM accounts WHERE id=?", (acc_id,)).fetchone()["status"] == "queued":
                con().execute("UPDATE accounts SET status='new' WHERE id=?", (acc_id,))  # eligible for outreach again
        if d.get("start_deal"):
            a = con().execute("SELECT * FROM accounts WHERE id=?", (acc_id,)).fetchone()
            seg = pb.SEGMENT_OF.get(a["segment"], "college")
            c = con().execute("SELECT id FROM contacts WHERE account_id=? ORDER BY id LIMIT 1", (acc_id,)).fetchone()
            con().execute("INSERT INTO deals (account_id, contact_id, stage, plan, value, score, source, created_at, updated_at) VALUES (?, ?, 'advice_requested', ?, ?, 50, 'outreach', ?, ?)",
                          (acc_id, c["id"] if c else None, pb.ICP[seg]["plan"], pb.ICP[seg]["value"], now(), now()))
            con().execute("UPDATE accounts SET status='call', updated_at=? WHERE id=?", (now(), acc_id))
        return jsonify({"ok": True})

    @app.get("/api/hq/deals")
    def hq_deals():
        founder()
        out = rows(con().execute("""SELECT d.*, a.name AS account, a.segment, c.name AS contact, c.email FROM deals d
            LEFT JOIN accounts a ON a.id=d.account_id LEFT JOIN contacts c ON c.id=d.contact_id ORDER BY d.updated_at DESC LIMIT 300"""))
        for d in out:
            for k in ("pains", "objections", "commitments"):
                d[k] = jload(d[k], [])
        return jsonify(out)

    @app.patch("/api/hq/deals/<int:deal_id>")
    def hq_deal(deal_id):
        founder()
        d = body()
        sets, args = [], []
        if d.get("stage"):
            if d["stage"] not in DEAL_STAGES:
                raise ApiError(400, "Unknown stage.")
            sets += ["stage=?"]; args += [d["stage"]]
            if d["stage"] in ("won", "lost"):
                sets += ["closed_at=?"]; args += [now()]
            status = {"won": "customer", "lost": "lost", "trial": "trial", "call_booked": "call", "demo": "call"}.get(d["stage"])
            if status:
                con().execute("UPDATE accounts SET status=? WHERE id=(SELECT account_id FROM deals WHERE id=?)", (status, deal_id))
        for k in ("pains", "objections", "commitments"):
            if isinstance(d.get(k), list):
                sets += [f"{k}=?"]; args += [json.dumps([str(x)[:300] for x in d[k]])]
        if "next_step" in d:
            sets += ["next_step=?"]; args += [str(d["next_step"])[:300]]
        if "next_step_at" in d:
            sets += ["next_step_at=?"]; args += [float(d["next_step_at"]) if d["next_step_at"] else None]
        if sets:
            con().execute(f"UPDATE deals SET {', '.join(sets)}, updated_at=? WHERE id=?", (*args, now(), deal_id))
        return jsonify({"ok": True})

    @app.post("/api/hq/calls")
    def hq_call():
        founder()
        d = body()
        transcript = str(d.get("transcript", "")).strip()
        if len(transcript) < 20:
            raise ApiError(400, "Paste the call transcript or your notes.")
        analysis = agents.analyze_call(con(), transcript)
        kind = d.get("kind") if d.get("kind") in ("discovery", "demo", "mock") else "discovery"
        cid = con().execute("INSERT INTO calls (deal_id, kind, transcript, analysis, outcome, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                            (d.get("deal_id"), kind, transcript, json.dumps(analysis), d.get("outcome", "open"), now())).lastrowid
        if d.get("deal_id") and analysis["objections"]:
            con().execute("UPDATE deals SET objections=?, updated_at=? WHERE id=?", (json.dumps([o["objection"] for o in analysis["objections"]]), now(), d["deal_id"]))
        return jsonify({"id": cid, **analysis})

    @app.post("/api/hq/mock")
    def hq_mock():
        founder()
        d = body()
        transcript = [t for t in d.get("transcript", []) if isinstance(t, dict) and t.get("role") in ("me", "buyer")]
        persona = str(d.get("persona") or "head coach of a D1 women's volleyball program")
        return jsonify({"text": agents.mock_buyer_turn(con(), persona, transcript)})

    @app.get("/api/hq/brain")
    def hq_brain():
        founder()
        kind = request.args.get("kind")
        if kind:
            return jsonify(recall(con(), kind, 200))
        return jsonify(rows(con().execute("SELECT kind, COUNT(*) AS n, MAX(updated_at) AS updated FROM brain GROUP BY kind ORDER BY kind")))

    @app.post("/api/hq/brain")
    def hq_brain_add():
        founder()
        d = body()
        if not d.get("kind") or not d.get("text"):
            raise ApiError(400, "kind and text are required.")
        remember(con(), str(d["kind"])[:40], str(d.get("key") or d["text"][:80]), str(d["text"])[:4000], "you")
        return jsonify({"ok": True}), 201

    @app.get("/api/hq/questions")
    def hq_questions():
        founder()
        return jsonify(rows(con().execute("SELECT q.*, o.name AS org FROM questions q LEFT JOIN orgs o ON o.id=q.org_id ORDER BY q.created_at DESC LIMIT 200")))

    @app.get("/api/hq/playbook")
    def hq_playbook():
        founder()
        return jsonify({"pains": pb.PAINS, "painkillers": pb.PAINKILLERS, "outreach": pb.OUTREACH, "objections": pb.OBJECTIONS,
                        "discovery": pb.DISCOVERY_QUESTIONS, "steps": [{"key": k, "label": l} for k, l, _ in pb.SALES_STEPS], "icp": pb.ICP})

    # ------------------------------------------------------------ customers: onboarding + help
    @app.get("/api/onboarding")
    def onboarding_status():
        user = current_user()
        org_id = my_org(user)
        ob = con().execute("SELECT * FROM onboarding WHERE org_id=?", (org_id,)).fetchone()
        usage = agents.org_usage(con(), org_id)
        intake = jload(ob["intake"], None) if ob else None
        steps = [
            {"key": "intake", "label": "Tell us about your team", "done": bool(intake)},
            {"key": "data", "label": "Load your own data (DataVolley file, stat CSV, or track a match)", "done": usage["data_loaded"]},
            {"key": "first_win", "label": "Get your first report: scouting report, bench card or match report", "done": usage["first_report"]},
        ]
        return jsonify({"intake": intake, "steps": steps, "done": all(s["done"] for s in steps)})

    @app.post("/api/onboarding/intake")
    def onboarding_intake():
        user = current_user()
        org_id = my_org(user)
        d = body()
        intake = {k: str(d.get(k, ""))[:300] for k in ("goal", "level", "data_source", "next_match", "staff", "contact_pref")}
        t = now()
        con().execute("""INSERT INTO onboarding (org_id, stage, intake, stage_since, updated_at) VALUES (?, 'intake_done', ?, ?, ?)
                         ON CONFLICT(org_id) DO UPDATE SET intake=excluded.intake,
                           stage=CASE WHEN onboarding.stage='signed_up' THEN 'intake_done' ELSE onboarding.stage END,
                           stage_since=CASE WHEN onboarding.stage='signed_up' THEN excluded.stage_since ELSE onboarding.stage_since END, updated_at=excluded.updated_at""",
                      (org_id, json.dumps(intake), t, t))
        remember(con(), "customer_intake", f"org{org_id}", json.dumps(intake), "customer")  # data equity for marketing's look-alikes
        return jsonify({"ok": True})

    @app.get("/api/help")
    def help_list():
        user = current_user()
        return jsonify(rows(con().execute("SELECT id, question, answer, status, created_at FROM questions WHERE user_email=? ORDER BY created_at DESC LIMIT 20", (user["email"],))))

    @app.post("/api/help")
    def help_ask():
        user = current_user()
        q = str(body().get("question", "")).strip()
        if len(q) < 5:
            raise ApiError(400, "Type your question.")
        org_id = my_org(user)
        hit = agents.best_faq(con(), q)
        if hit:
            qid = con().execute("INSERT INTO questions (org_id, user_email, question, answer, status, created_at, answered_at) VALUES (?, ?, ?, ?, 'answered_auto', ?, ?)",
                                (org_id, user["email"], q[:2000], hit[1], now(), now())).lastrowid
            return jsonify({"id": qid, "answer": hit[1], "status": "answered_auto"})
        qid = con().execute("INSERT INTO questions (org_id, user_email, question, status, created_at) VALUES (?, ?, ?, 'queued', ?)", (org_id, user["email"], q[:2000], now())).lastrowid
        return jsonify({"id": qid, "answer": None, "status": "queued"}), 201

    # ------------------------------------------------------------ schedule trigger (called by cron jobs)
    @app.post("/api/agents/cron/<agent>")
    def cron(agent):
        secret = os.environ.get("CRON_SECRET")
        if not secret or not hmac.compare_digest(request.headers.get("X-Cron-Secret", ""), secret):
            raise ApiError(403, "Forbidden.")
        if agent != "all" and agent not in hq.AGENTS:
            raise ApiError(400, "Unknown agent.")
        return jsonify(hq.run(con(), agent))

    # ------------------------------------------------------------ phone (Twilio webhooks, signature-verified)
    def twilio_checked():
        url = voice.base_url() + request.full_path.rstrip("?") if voice.base_url() else request.url
        if not voice.valid_signature(url, request.form.to_dict(), request.headers.get("X-Twilio-Signature", "")):
            raise ApiError(403, "Invalid signature.")
        return request.form.to_dict()

    def xml(s):
        return Response(s, mimetype="text/xml")

    @app.post("/api/voice/inbound")
    def voice_inbound():
        twilio_checked()
        return xml(voice.inbound_twiml())

    @app.post("/api/voice/inbound/after")
    def voice_after():
        p = twilio_checked()
        return xml(voice.after_dial_twiml(p.get("DialCallStatus", "")))

    @app.post("/api/voice/voicemail")
    def voice_voicemail():
        voice.save_voicemail(con(), twilio_checked())
        return xml(voice.twiml())

    def callback_row(cb_id):
        cb = con().execute("SELECT * FROM callbacks WHERE id=?", (cb_id,)).fetchone()
        if cb is None:
            raise ApiError(404, "Unknown callback.")
        return cb

    @app.post("/api/voice/bridge/<int:cb_id>")
    def voice_bridge(cb_id):
        twilio_checked()
        return xml(voice.bridge_twiml(callback_row(cb_id)))

    @app.post("/api/voice/bridge/<int:cb_id>/connect")
    def voice_connect(cb_id):
        p = twilio_checked()
        cb = callback_row(cb_id)
        if p.get("Digits") != "1":
            return xml(voice.twiml(voice.say("Skipped."), "<Hangup/>"))
        return xml(voice.connect_twiml(cb))

    @app.post("/api/voice/status/<int:cb_id>")
    def voice_status(cb_id):
        p = twilio_checked()
        cb = callback_row(cb_id)
        voice.update_status(con(), cb_id, p.get("CallStatus", ""), cb["deal_id"])
        return ("", 204)

    # ------------------------------------------------------------ inbound email (forwarded from your mailbox)
    @app.post("/api/agents/inbound")
    def inbound():
        secret = os.environ.get("INBOUND_SECRET")
        if not secret or not hmac.compare_digest(request.headers.get("X-Inbound-Secret", ""), secret):
            raise ApiError(403, "Forbidden.")
        d = body()
        sender = str(d.get("from", "")).strip().lower()
        if not sender:
            raise ApiError(400, "from is required.")
        c = con().execute("SELECT * FROM contacts WHERE lower(email)=? ORDER BY id DESC LIMIT 1", (sender,)).fetchone()
        try:
            con().execute("INSERT INTO messages (direction, account_id, contact_id, from_addr, subject, body, label, external_id, created_at) VALUES ('in', ?, ?, ?, ?, ?, 'needs-reply', ?, ?)",
                          (c["account_id"] if c else None, c["id"] if c else None, sender, str(d.get("subject", ""))[:300], str(d.get("text", ""))[:20000], d.get("message_id") or None, now()))
        except sqlite3.IntegrityError:  # same message_id forwarded twice
            return jsonify({"ok": True, "duplicate": True})
        if c:
            con().execute("UPDATE accounts SET status='replied', updated_at=? WHERE id=? AND status IN ('queued','contacted')", (now(), c["account_id"]))
        return jsonify({"ok": True}), 201


def import_accounts(con, text: str) -> int:
    """CSV with columns name, segment (college-d1|college-d2|college-d3|naia|juco|hs|club), region, website, notes,
    and optionally contact_name, contact_role, contact_email (from public staff directories)."""
    n = 0
    for r in csv.DictReader(io.StringIO(text.strip())):
        name, seg = (r.get("name") or "").strip(), (r.get("segment") or "").strip().lower()
        if not name or seg not in pb.SEGMENT_OF:
            continue
        t = now()
        cur = con.execute("INSERT OR IGNORE INTO accounts (name, segment, region, website, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                          (name, seg, r.get("region", ""), r.get("website", ""), r.get("notes", ""), t, t))
        n += cur.rowcount
        if (r.get("contact_email") or "").strip():
            acc = con.execute("SELECT id FROM accounts WHERE name=? AND segment=?", (name, seg)).fetchone()["id"]
            if not con.execute("SELECT 1 FROM contacts WHERE account_id=? AND lower(email)=lower(?)", (acc, r["contact_email"].strip())).fetchone():
                con.execute("INSERT INTO contacts (account_id, name, role, email, source, created_at) VALUES (?, ?, ?, ?, 'import', ?)",
                            (acc, r.get("contact_name", ""), r.get("contact_role", ""), r["contact_email"].strip(), t))
    return n
