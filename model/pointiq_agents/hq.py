"""Agent HQ operations: seeding the brain, running agents on schedule, the review-queue
decisions that drive the learning loop, sending approved email, and the daily digest (sensor).
"""
from __future__ import annotations

import json
import logging
import os
import re
import smtplib
import urllib.request
from email.message import EmailMessage

from . import agents, llm, playbook as pb
from .store import DEFAULT_SETTINGS, get_setting, init, jload, now, finish_run, recall, remember, rows, start_run


def run_autopilot_and_calls(con) -> dict:
    from .autopilot import run_autopilot
    from .voice import run_callbacks
    email = run_autopilot(con)
    calls = run_callbacks(con)
    weekly_report(con)
    return {"emails_sent": email.get("sent", 0), "emails_failed": email.get("failed", 0), "calls_placed": calls.get("calls", 0),
            "email_status": email.get("blocked") or email.get("waiting") or "ok", "call_status": calls.get("blocked") or calls.get("waiting") or "ok"}

log = logging.getLogger("pointiq.agents")

AGENTS = {
    "inbox": agents.run_inbox,
    "delivery": agents.run_delivery,
    "marketing": agents.run_marketing,
    "sales": agents.run_sales,
    "handoff": agents.friday_handoff,
    "autopilot": run_autopilot_and_calls,
}
# The schedule each agent follows (also mirrored by render.yaml cron jobs; times are local).
SCHEDULE = {
    "inbox": "11:00 and 16:00 every day: process the inbox in two batches",
    "delivery": "Every hour: new signups, onboarding stages, questions",
    "marketing": "07:00 daily: 10 best-fit leads; content scripts on Mondays",
    "sales": "Every hour: call briefs, same-day follow-ups, no-show rebooks",
    "handoff": "Fridays 17:00: top objections → next week's content topics",
    "autopilot": "Every 15 minutes: sends due drafts and places requested callbacks (business hours)",
}


def seed(con) -> None:
    """Load the playbook (data equity + blueprints) into the shared brain. Safe to rerun."""
    init(con)
    if con.execute("SELECT COUNT(*) FROM brain WHERE source='seed'").fetchone()[0]:
        return
    for p in pb.PAINKILLERS:
        remember(con, "painkiller", p["key"], f"{p['title']}: {p['pain']} → {p['solution']}", "seed", 0)
    for i, p in enumerate(pb.PAINS):
        remember(con, "pain", f"p{i:02d}", p, "seed", 0)
    for k, (q, a) in pb.FAQ.items():
        remember(con, "faq", k, f"{q}\n{a}", "seed", 0)
    for i, r in enumerate(pb.VOICE_SEED):
        remember(con, "voice_rule", f"seed{i}", r, "seed", 0)
    for t in pb.CONTENT_TOPICS:
        remember(con, "content_topic", t[:120], t, "seed", 0)
    for k, v in pb.OBJECTIONS.items():
        remember(con, "objection_playbook", k, v["handle"], "seed", 0)
    for seg, icp in pb.ICP.items():
        remember(con, "icp", seg, f"{icp['label']} — buyer: {icp['buyer']}; signals: {', '.join(icp['signals'])}", "seed", 0)


def run(con, name: str) -> dict:
    seed(con)
    names = list(AGENTS) if name == "all" else [name]
    out = {}
    for n in names:
        if n == "handoff" and name == "all":
            continue  # weekly job, not part of the hourly sweep
        rid = start_run(con, n)
        try:
            out[n] = AGENTS[n](con)
            finish_run(con, rid, out[n], True)
        except Exception as e:  # a failed agent must not stop the others; the sensor shows it
            log.exception("agent %s failed", n)
            out[n] = {"error": str(e)}
            finish_run(con, rid, out[n], False)
    notify(digest(con, out))
    return out


# ---------------------------------------------------------------- review queue → learning loop
def decide(con, draft_id: int, action: str, final_body: str | None = None) -> dict:
    d = con.execute("SELECT * FROM drafts WHERE id=?", (draft_id,)).fetchone()
    if d is None:
        raise ValueError("Draft not found.")
    if d["status"] != "pending":
        raise ValueError("This draft was already handled.")
    if action == "reject":
        con.execute("UPDATE drafts SET status='rejected', decided_at=? WHERE id=?", (now(), draft_id))
        if d["kind"] == "outreach" and d["ref"].startswith("account:"):
            con.execute("UPDATE accounts SET status='new' WHERE id=?", (int(d["ref"].split(":")[1]),))
        return {"status": "rejected"}
    final = (final_body if final_body is not None else d["body"]).strip()
    learned = learn_from_edit(con, d["kind"], d["body"], final) if final != d["body"].strip() else []
    sent = False
    if d["to_addr"] and action == "send":
        sent = send_email(d["to_addr"], d["subject"], final)
    con.execute("UPDATE drafts SET status=?, final_body=?, decided_at=? WHERE id=?", ("sent" if sent else "approved", final, now(), draft_id))
    record_outbound(con, d, final, sent)
    return {"status": "sent" if sent else "approved", "learned": learned, "sent": sent}


def learn_from_edit(con, kind: str, draft: str, final: str) -> list:
    """Compare what the agent wrote with what the human sent; save the difference as rules."""
    if kind in ("email_reply", "outreach", "followup", "welcome", "nudge", "referral", "answer", "rebook"):
        remember(con, "voice_example", f"{kind}:{now():.0f}", final[:1500], "you", 0)
    dw, fw = len(draft.split()), len(final.split())
    rules = []
    if fw < 0.75 * dw:
        rules.append(f"Keep {kind} emails short — about {max(30, round(fw, -1))} words.")
    elif fw > 1.3 * dw:
        rules.append(f"{kind} emails can include more detail — about {round(fw, -1)} words.")
    if "!" in draft and "!" not in final:
        rules.append("No exclamation marks.")
    if re.search(r"\[[^\]]+\]", final) is None and re.search(r"\[[^\]]+\]", draft):
        pass  # placeholders filled: expected, not a style rule
    sign = final.strip().splitlines()[-1].strip() if final.strip() else ""
    if sign and len(sign) < 30 and sign != draft.strip().splitlines()[-1].strip():
        rules.append(f"Sign off as: {sign}")
    if llm.configured():
        text, how = llm.write("You compare a drafted email with the version the founder actually sent and state 1–3 short, reusable style rules that explain the edits. One rule per line, no numbering.",
                              f"DRAFT:\n{draft}\n\nSENT:\n{final}", "")
        rules += [r.strip("-• ").strip() for r in text.splitlines() if r.strip()][:3]
    for r in rules:
        remember(con, "voice_rule", r[:120].lower(), r, "learned")
    return rules


def record_outbound(con, d, body: str, sent: bool) -> None:
    ref = d["ref"]
    if d["kind"] in ("outreach", "followup", "email_reply", "rebook") and d["to_addr"]:
        c = con.execute("SELECT * FROM contacts WHERE lower(email)=lower(?) ORDER BY id DESC LIMIT 1", (d["to_addr"],)).fetchone()
        con.execute("INSERT INTO messages (direction, account_id, contact_id, to_addr, subject, body, status, created_at) VALUES ('out', ?, ?, ?, ?, ?, ?, ?)",
                    (c["account_id"] if c else None, c["id"] if c else None, d["to_addr"], d["subject"], body, "sent", now()))
    if d["kind"] == "outreach" and ref.startswith("account:"):
        con.execute("UPDATE accounts SET status='contacted', updated_at=? WHERE id=?", (now(), int(ref.split(":")[1])))
    if d["kind"] == "referral" and ref.startswith("org:"):
        con.execute("UPDATE onboarding SET referral_asked_at=?, stage='referral_asked', updated_at=? WHERE org_id=?", (now(), now(), int(ref.split(":")[1])))
    if d["kind"] == "answer" and ref.startswith("q:"):
        qid = int(ref.split(":")[1])
        q = con.execute("SELECT question FROM questions WHERE id=?", (qid,)).fetchone()
        con.execute("UPDATE questions SET answer=?, status='answered_human', answered_at=? WHERE id=?", (body, now(), qid))
        if q:  # the learning loop for support: the next customer asking this gets an instant answer
            remember(con, "faq", f"learned-{qid}", f"{q['question']}\n{body}", "you", 0)


def send_email(to: str, subject: str, body: str) -> bool:
    """Send through your own mailbox (SMTP_HOST/PORT/USER/PASSWORD, MAIL_FROM). Without SMTP
    configured the draft is marked approved and you send it from your own mail client."""
    host = os.environ.get("SMTP_HOST")
    if not host:
        return False
    msg = EmailMessage()
    msg["From"] = os.environ.get("MAIL_FROM", os.environ.get("SMTP_USER", ""))
    msg["To"] = to
    msg["Subject"] = subject
    footer = os.environ.get("MAIL_FOOTER", "")  # e.g. your mailing address, required for commercial email
    msg.set_content(body + (f"\n\n--\n{footer}" if footer else ""))
    try:
        port = int(os.environ.get("SMTP_PORT", "587"))
        conn = smtplib.SMTP_SSL(host, port, timeout=20) if port == 465 else smtplib.SMTP(host, port, timeout=20)
        with conn as s:
            if port != 465 and os.environ.get("SMTP_STARTTLS", "on") != "off":
                s.starttls()
            if os.environ.get("SMTP_USER"):
                s.login(os.environ["SMTP_USER"], os.environ.get("SMTP_PASSWORD", ""))
            s.send_message(msg)
        return True
    except (smtplib.SMTPException, OSError) as e:
        log.warning("send failed: %s", e)
        return False


# ---------------------------------------------------------------- sensors
def dashboard(con) -> dict:
    seed(con)
    pending = rows(con.execute("SELECT kind, COUNT(*) AS n FROM drafts WHERE status='pending' GROUP BY kind"))
    last = {r["agent"]: r for r in rows(con.execute("SELECT agent, MAX(started_at) AS started_at, ok, summary FROM agent_runs GROUP BY agent"))}
    return {
        "pending": {r["kind"]: r["n"] for r in pending}, "pending_total": sum(r["n"] for r in pending),
        "last_runs": {k: {"at": v["started_at"], "ok": bool(v["ok"]), "summary": jload(v["summary"], {})} for k, v in last.items()},
        "onboarding": agents.onboarding_board(con), "sales": agents.sales_sensor(con),
        "funnel": {s: con.execute("SELECT COUNT(*) FROM accounts WHERE status=?", (s,)).fetchone()[0] for s in ("new", "queued", "contacted", "replied", "call", "trial", "customer", "lost", "not_fit")},
        "questions_open": con.execute("SELECT COUNT(*) FROM questions WHERE status='queued'").fetchone()[0],
        "model": llm.configured(), "email": bool(os.environ.get("SMTP_HOST")), "slack": bool(os.environ.get("SLACK_WEBHOOK_URL")),
        "footer": bool(os.environ.get("MAIL_FOOTER")), "phone": _voice_configured(),
        "settings": {k: get_setting(con, k) for k in DEFAULT_SETTINGS},
        "callbacks": rows(con.execute("SELECT id, name, org, status, attempts, created_at FROM callbacks ORDER BY created_at DESC LIMIT 20")),
        "sent_today": _sent_today(con),
        "schedule": SCHEDULE,
    }


def weekly_report(con, force: bool = False) -> bool:
    """Monday-morning summary emailed to the founder, so there's no need to log in to check."""
    from .autopilot import local_now
    founder = next((e.strip() for e in os.environ.get("POINTIQ_ADMIN_EMAILS", "").split(",") if e.strip()), None)
    if not founder or (get_setting(con, "weekly_report") != "on" and not force):
        return False
    t = local_now(con)
    week = t.strftime("%G-W%V")
    if not force and (t.weekday() != 0 or t.hour < 8 or con.execute("SELECT 1 FROM brain WHERE kind='report_sent' AND key=?", (week,)).fetchone()):
        return False
    d = dashboard(con)
    since = now() - 7 * 86400
    count = lambda q, *a: con.execute(q, a).fetchone()[0]
    s = d["sales"]
    lines = [
        f"PointIQ — week of {t.strftime('%b %d')}", "",
        f"Emails sent by the agents: {count('SELECT COUNT(*) FROM drafts WHERE status=? AND decided_at>?', 'sent', since)}",
        f"Replies received: {count('SELECT COUNT(*) FROM messages WHERE direction=? AND created_at>?', 'in', since)}",
        f"New signups: {count('SELECT COUNT(*) FROM orgs WHERE created_at>?', since)}",
        f"Calls connected: {count('SELECT COUNT(*) FROM callbacks WHERE status=? AND created_at>?', 'done', since)}",
        f"Open deals: {s['open_deals']} (pipeline ${round(s['pipeline_value']):,}) · won {s['won']} · lost {s['lost']}",
        f"Customers stuck in onboarding: {sum(1 for b in d['onboarding'] if b['health'] == 'red')}",
        f"Waiting on you (billing, refunds, unclear replies): {d['pending_total']}",
    ]
    base = os.environ.get("POINTIQ_BASE_URL", "")
    if base and d["pending_total"]:
        lines += ["", f"Only if you want to: {base}/app#hq"]
    if send_email(founder, f"PointIQ weekly: {s['open_deals']} open deals, {d['pending_total']} waiting on you", "\n".join(lines)):
        remember(con, "report_sent", week, "\n".join(lines), "autopilot")
        return True
    return False


def _voice_configured() -> bool:
    from .voice import configured
    return configured()


def _sent_today(con) -> int:
    from .autopilot import sent_today
    return sent_today(con)


def digest(con, results: dict) -> str:
    d = dashboard(con)
    lines = [f"PointIQ agents: {d['pending_total']} draft(s) waiting for your review."]
    for name, r in results.items():
        if "error" in r:
            lines.append(f"• {name}: FAILED — {r['error']}")
        else:
            lines.append(f"• {name}: " + ", ".join(f"{k.replace('_', ' ')} {v}" for k, v in r.items() if isinstance(v, (int, float)) and v))
    red = [b["name"] for b in d["onboarding"] if b["health"] == "red"]
    if red:
        lines.append(f"• Customers stuck (red): {', '.join(red)}")
    base = os.environ.get("POINTIQ_BASE_URL", "")
    if base:
        lines.append(f"Review: {base}/app#hq")
    return "\n".join(lines)


def notify(text: str) -> None:
    """Post the digest to your Slack (SLACK_WEBHOOK_URL) if configured; always log it."""
    log.info(text)
    url = os.environ.get("SLACK_WEBHOOK_URL")
    if not url:
        return
    try:
        req = urllib.request.Request(url, data=json.dumps({"text": text}).encode(), headers={"Content-Type": "application/json"})
        urllib.request.urlopen(req, timeout=10).read()
    except OSError as e:
        log.warning("slack notify failed: %s", e)
