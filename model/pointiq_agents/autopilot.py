"""Autopilot: sends drafts automatically, with guardrails.

A draft of an autopilot kind (outreach, follow-up, welcome, nudge, referral by default) waits
in the review queue for the hold window, so you can still edit or reject it, then goes out
by itself, subject to:
  * a sending window (weekdays, local business hours) and a daily cap;
  * your mailing address footer being configured (MAIL_FOOTER), required for commercial email;
  * no unfilled [placeholders]: those stay for you;
  * never to opted-out contacts, and outreach/follow-ups stop once the person has replied;
  * an opt-out line on every outreach and follow-up.
Replies to people who wrote in auto-send only when the draft is complete (no placeholders)
and the topic isn't billing, refunds or anything legal; those always wait for the founder.
"""
from __future__ import annotations

import os
import re
from datetime import datetime

from . import hq, playbook as pb
from .store import get_setting, now, rows

PLACEHOLDER = re.compile(r"\[[^\]\n]{2,60}\]")


def local_now(con) -> datetime:
    try:
        from zoneinfo import ZoneInfo
        return datetime.now(ZoneInfo(get_setting(con, "timezone")))
    except Exception:
        return datetime.now()


def in_window(con, at: datetime | None = None) -> bool:
    t = at or local_now(con)
    try:
        start, end = (int(x) for x in get_setting(con, "send_window").split("-"))
    except ValueError:
        start, end = 8, 17
    return t.weekday() < 5 and start <= t.hour < end


def sent_today(con) -> int:
    t = local_now(con)
    midnight = now() - (t.hour * 3600 + t.minute * 60 + t.second)
    return con.execute("SELECT COUNT(*) FROM drafts WHERE status='sent' AND decided_at >= ?", (midnight,)).fetchone()[0]


SENSITIVE = ("refund", "chargeback", "cancel", "lawyer", "legal", "complaint", "invoice", "billing", "discount", "contract", "ferpa", "privacy")


def reply_is_safe(con, d) -> bool:
    """Auto-reply only to sales/general mail whose original message isn't about money or legal matters."""
    if not d["ref"].startswith("msg:"):
        return False
    m = con.execute("SELECT label, subject, body FROM messages WHERE id=?", (int(d["ref"].split(":")[1]),)).fetchone()
    if m is None or m["label"] in ("billing", "support", "do-not-contact"):
        return False
    text = (m["subject"] + " " + m["body"] + " " + d["body"]).lower()
    return not any(w in text for w in SENSITIVE)


def blocked_reason(con) -> str | None:
    if get_setting(con, "autopilot_email") != "on":
        return "autopilot is off"
    if not os.environ.get("SMTP_HOST"):
        return "email sending isn't configured (SMTP_HOST)"
    if not os.environ.get("MAIL_FOOTER"):
        return "MAIL_FOOTER (your business name and mailing address) is required for commercial email"
    return None


def run_autopilot(con, force_window: bool = False) -> dict:
    reason = blocked_reason(con)
    if reason:
        return {"sent": 0, "blocked": reason}
    if not force_window and not in_window(con):
        return {"sent": 0, "waiting": "outside the sending window"}
    cap = int(get_setting(con, "daily_send_cap") or 25)
    room = max(0, cap - sent_today(con))
    if room == 0:
        return {"sent": 0, "waiting": f"daily cap of {cap} reached"}
    kinds = [k.strip() for k in get_setting(con, "autopilot_kinds").split(",") if k.strip()]
    hold = float(get_setting(con, "hold_minutes") or 60) * 60
    q = f"SELECT * FROM drafts WHERE status='pending' AND to_addr != '' AND kind IN ({','.join('?' * len(kinds))}) AND created_at <= ? ORDER BY created_at LIMIT ?"
    sent = skipped = failed = 0
    for d in rows(con.execute(q, (*kinds, now() - hold, room * 3))):
        if sent >= room:
            break
        if PLACEHOLDER.search(d["body"]) or PLACEHOLDER.search(d["subject"] or ""):
            skipped += 1
            continue
        if d["kind"] == "email_reply" and not reply_is_safe(con, d):
            skipped += 1
            continue
        contact = con.execute("SELECT * FROM contacts WHERE lower(email)=lower(?) ORDER BY id DESC LIMIT 1", (d["to_addr"],)).fetchone()
        if contact and contact["opted_out"]:
            con.execute("UPDATE drafts SET status='rejected', note=note||' · opted out', decided_at=? WHERE id=?", (now(), d["id"]))
            continue
        if d["kind"] in ("outreach", "followup") and contact and con.execute("SELECT 1 FROM messages WHERE contact_id=? AND direction='in'", (contact["id"],)).fetchone():
            con.execute("UPDATE drafts SET status='rejected', note=note||' · they replied', decided_at=? WHERE id=?", (now(), d["id"]))
            continue
        body = d["body"]
        if d["kind"] in ("outreach", "followup") and "no thanks" not in body.lower():
            body += pb.OPT_OUT
        if not hq.send_email(d["to_addr"], d["subject"], body):
            failed += 1
            continue
        con.execute("UPDATE drafts SET status='sent', final_body=?, note=note||' · autopilot', decided_at=? WHERE id=?", (body, now(), d["id"]))
        hq.record_outbound(con, d, body, True)
        sent += 1
    return {"sent": sent, "left_for_you": skipped, "failed": failed, "cap_remaining": room - sent}
