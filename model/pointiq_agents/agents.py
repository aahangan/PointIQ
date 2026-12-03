"""The four agents of the replacement ladder: inbox, delivery, marketing, sales.

Every agent has the same four parts:
  data equity  what it learns from (the shared brain + real product and CRM data)
  blueprint    the steps it follows (playbook.py)
  schedule     when it runs (scheduler.py / render.yaml cron)
  sensor       what it reports so a human can see it's on track (summary dicts → digest)

Review mode: agents only *draft*. A human approves, edits or rejects every outbound
message in the Agent HQ review queue, and each edit feeds the learning loop (learning.py).
"""
from __future__ import annotations

import json
import re
from collections import Counter

from . import llm, playbook as pb
from .store import DAY, jload, now, propose, recall, remember, rows

WORD = re.compile(r"[a-z0-9']+")


def first_name(name: str) -> str:
    n = (name or "").strip().split()
    return n[0] if n else "Coach"


def voice_context(con) -> str:
    rules = [r["text"] for r in recall(con, "voice_rule", 12)]
    examples = [r["text"] for r in recall(con, "voice_example", 4, order="recent")]
    return "Style rules:\n- " + "\n- ".join(rules) + ("\n\nRecent emails as sent:\n---\n" + "\n---\n".join(examples) if examples else "")


def draft_email(con, task: str, fallback: str) -> tuple[str, str]:
    system = pb.SYSTEM_VOICE.format(founder=pb.FOUNDER)
    return llm.write(system, f"{voice_context(con)}\n\nTask:\n{task}\n\nTemplate to improve on (keep its facts):\n{fallback}", fallback)


def fmt(t: str, **kw) -> str:
    kw.setdefault("founder", pb.FOUNDER)
    kw.setdefault("url", pb.PRODUCT_URL)
    kw.setdefault("founder_title", __import__("os").environ.get("POINTIQ_FOUNDER_TITLE", "student founder"))
    return t.format(**kw)


# ================================================================ INBOX AGENT
def label_for(text: str) -> str:
    t = text.lower()
    for label in ("do-not-contact", "billing", "support", "sales"):
        if any(k in t for k in pb.LABELS[label]):
            return label
    return "needs-reply"


def ingest_leads(con) -> int:
    """Website demo requests become inbound messages, CRM accounts/contacts and deals."""
    n = 0
    for lead in rows(con.execute("SELECT * FROM leads WHERE id NOT IN (SELECT CAST(substr(external_id, 6) AS INTEGER) FROM messages WHERE external_id LIKE 'lead:%')")):
        level = (lead["level"] or "").lower()
        segment = "club" if "club" in level else "hs" if "high" in level else "naia" if "naia" in level or "juco" in level else "college-d1" if "d1" in level else "college-d2" if "d2" in level else "college-d3" if "d3" in level else "college-d1"
        if segment == "club" and (lead["teams"] or 0) < 5:
            segment = "hs"  # a single club team buys like a high-school team
        t = now()
        con.execute("INSERT OR IGNORE INTO accounts (name, segment, notes, status, created_at, updated_at) VALUES (?, ?, ?, 'replied', ?, ?)",
                    (lead["org"] or lead["email"], segment, "From website demo request", t, t))
        acc = con.execute("SELECT id FROM accounts WHERE name=? AND segment=?", (lead["org"] or lead["email"], segment)).fetchone()["id"]
        con.execute("UPDATE accounts SET status='replied', updated_at=? WHERE id=? AND status IN ('new','queued','contacted')", (t, acc))
        cid = con.execute("INSERT INTO contacts (account_id, name, role, email, source, created_at) VALUES (?, ?, ?, ?, 'website', ?)",
                          (acc, lead["name"] or "", lead["role"] or "", lead["email"], t)).lastrowid
        body = f"Demo request from {lead['name'] or lead['email']} ({lead['role'] or 'role?'}), {lead['org'] or ''} — {lead['level'] or ''}, {lead['teams'] or '?'} team(s).\n\n{lead['message'] or ''}"
        con.execute("INSERT INTO messages (direction, account_id, contact_id, from_addr, subject, body, label, external_id, created_at) VALUES ('in', ?, ?, ?, ?, ?, 'sales', ?, ?)",
                    (acc, cid, lead["email"], "Demo request", body, f"lead:{lead['id']}", lead["created_at"]))
        seg = pb.SEGMENT_OF.get(segment, "college")
        deal_id = con.execute("INSERT INTO deals (account_id, contact_id, stage, plan, value, score, source, created_at, updated_at) VALUES (?, ?, 'lead', ?, ?, ?, 'website', ?, ?)",
                              (acc, cid, pb.ICP[seg]["plan"], pb.ICP[seg]["value"], qualify(lead, seg), t, t)).lastrowid
        if lead.get("call_pref") == "phone":
            from .voice import queue_callback
            queue_callback(con, lead, deal_id)
        n += 1
    return n


def qualify(lead: dict, seg: str) -> float:
    """0–100 lead score: segment value, decision power, size, and pain words in their message."""
    score = {"club": 35, "college": 30, "hs": 15}[seg]
    role = (lead.get("role") or "").lower()
    score += 25 if any(r in role for r in ("head", "director")) else 15 if "operations" in role or "analyst" in role else 8
    score += min(20, 2 * int(lead.get("teams") or 1))
    msg = (lead.get("message") or "").lower()
    score += 10 if any(w in msg for w in ("scout", "rotation", "lineup", "stats", "volleymetrics", "hudl", "datavolley")) else 0
    score += 10 if any(w in msg for w in ("asap", "this season", "next match", "tournament", "soon")) else 0
    return float(min(100, score))


def reply_subject(subject: str | None) -> str:
    s = (subject or "your message").strip()
    return s if s.lower().startswith("re:") else "Re: " + s


def run_inbox(con) -> dict:
    new_leads = ingest_leads(con)
    drafted, opted_out = 0, 0
    for m in rows(con.execute("SELECT m.*, c.name AS cname FROM messages m LEFT JOIN contacts c ON c.id=m.contact_id WHERE m.direction='in' AND m.status='new'")):
        label = m["label"] if m["label"] not in (None, "", "needs-reply") else label_for(m["subject"] + " " + m["body"])
        # A coach answering our outreach is a prospect, not a support ticket: reply with the booking link.
        if label not in ("do-not-contact", "billing") and m["contact_id"] and con.execute(
                "SELECT 1 FROM messages WHERE contact_id=? AND direction='out'", (m["contact_id"],)).fetchone():
            label = "prospect-reply"
        if label == "prospect-reply" and m["account_id"]:
            con.execute("UPDATE accounts SET status='replied', updated_at=? WHERE id=?", (now(), m["account_id"]))
            if not con.execute("SELECT 1 FROM deals WHERE account_id=? AND stage NOT IN ('won','lost')", (m["account_id"],)).fetchone():
                a = con.execute("SELECT segment FROM accounts WHERE id=?", (m["account_id"],)).fetchone()
                seg = pb.SEGMENT_OF.get(a["segment"], "college") if a else "college"
                con.execute("INSERT INTO deals (account_id, contact_id, stage, plan, value, score, source, created_at, updated_at) VALUES (?, ?, 'advice_requested', ?, ?, 60, 'outreach reply', ?, ?)",
                            (m["account_id"], m["contact_id"], pb.ICP[seg]["plan"], pb.ICP[seg]["value"], now(), now()))
        if label == "do-not-contact":
            if m["contact_id"]:
                con.execute("UPDATE contacts SET opted_out=1 WHERE id=?", (m["contact_id"],))
            con.execute("UPDATE messages SET label=?, status='done' WHERE id=?", (label, m["id"]))
            opted_out += 1
            continue
        templates = {
            "sales": "Hi {first_name},\n\nThanks for reaching out. I'd love to show you PointIQ on one of your own matches. Do you have 20 minutes [day/time options]? If you have a DataVolley file or stat sheet from a recent match, send it over and I'll load it before we talk.\n\n{founder}",
            "support": "Hi {first_name},\n\nThanks for flagging this. [Answer / steps]. If it's still not working, reply with a screenshot and I'll fix it today.\n\n{founder}",
            "billing": "Hi {first_name},\n\nHappy to help with billing. [Answer]. You can also manage invoices and plans any time under Account → Billing & invoices.\n\n{founder}",
            "needs-reply": "Hi {first_name},\n\n[Reply].\n\n{founder}",
            "prospect-reply": "Hi {first_name},\n\nThank you, that's really helpful. I'd love 15 minutes to hear how you handle it today. Do you have time [two time options]?\n\n{founder}",
        }
        booking = __import__("os").environ.get("BOOKING_URL")
        if booking:  # a booking link makes these replies complete, so they can go out instantly
            templates["sales"] = templates["sales"].replace("Do you have 20 minutes [day/time options]?", f"Grab any 20-minute slot that works for you here: {booking}")
            templates["prospect-reply"] = templates["prospect-reply"].replace("Do you have time [two time options]?", f"Grab any time that works for you here: {booking}")
        fallback = fmt(templates[label], first_name=first_name(m["cname"]))
        body, how = draft_email(con, f"Reply to this {label} email:\nSubject: {m['subject']}\n{m['body']}", fallback)
        if propose(con, "inbox", "email_reply", f"msg:{m['id']}", body, m["from_addr"], reply_subject(m["subject"]), note=f"{label} · {how}"):
            drafted += 1
        con.execute("UPDATE messages SET label=?, status='drafted' WHERE id=?", (label, m["id"]))
    followups = draft_followups(con)
    waiting = con.execute("SELECT COUNT(*) FROM messages WHERE direction='out' AND status='sent' AND contact_id NOT IN (SELECT contact_id FROM messages WHERE direction='in' AND contact_id IS NOT NULL)").fetchone()[0]
    return {"new_leads": new_leads, "replies_drafted": drafted, "followups_drafted": followups, "opted_out": opted_out, "waiting_on_reply": waiting}


def draft_followups(con, after_days: float = 4, max_followups: int = 2) -> int:
    n = 0
    for c in rows(con.execute("""SELECT c.*, a.name AS account FROM contacts c JOIN accounts a ON a.id=c.account_id WHERE c.opted_out=0 AND c.email IS NOT NULL""")):
        sent = rows(con.execute("SELECT * FROM messages WHERE contact_id=? AND direction='out' AND status='sent' ORDER BY created_at", (c["id"],)))
        replied = con.execute("SELECT 1 FROM messages WHERE contact_id=? AND direction='in'", (c["id"],)).fetchone()
        if not sent or replied or len(sent) > max_followups or now() - sent[-1]["created_at"] < after_days * DAY:
            continue
        body = fmt(pb.FOLLOWUP, first_name=first_name(c["name"])) + pb.OPT_OUT
        if propose(con, "inbox", "followup", f"contact:{c['id']}:{len(sent)}", body, c["email"], "Re: " + sent[0]["subject"], note="no reply yet"):
            n += 1
    return n


# ================================================================ DELIVERY AGENT
def org_usage(con, org_id: int) -> dict:
    """Read real product usage from the org's team data: has the coach loaded data or built a report?"""
    data_loaded = first_report = False
    for t in rows(con.execute("SELECT state FROM teams WHERE org_id=?", (org_id,))):
        st = jload(t["state"], {})
        team = (st.get("teams") or [{}])[0]
        if st.get("imports") or len(team.get("rallies") or []) > 0 or any(o.get("source") == "dvw" for o in st.get("opponents") or []):
            data_loaded = True
        if team.get("matches") or any(o.get("report") and o.get("source") == "dvw" for o in st.get("opponents") or []):
            first_report = True
    shared = con.execute("SELECT COUNT(*) FROM shares WHERE org_id=?", (org_id,)).fetchone()[0] > 0
    return {"data_loaded": data_loaded or first_report, "first_report": first_report or shared}


def run_delivery(con) -> dict:
    stats = Counter()
    founders = founder_emails()
    for org in rows(con.execute("""SELECT o.id, o.name, o.created_at, u.email, u.name AS uname FROM orgs o
        JOIN memberships m ON m.org_id=o.id AND m.role='owner' JOIN users u ON u.id=m.user_id""")):
        if org["email"].lower() in founders:
            continue  # your own account isn't a customer
        if con.execute("SELECT 1 FROM onboarding WHERE org_id=?", (org["id"],)).fetchone() is None:
            con.execute("INSERT INTO onboarding (org_id, stage, stage_since, updated_at) VALUES (?, 'signed_up', ?, ?)", (org["id"], org["created_at"], now()))
        # Sales → delivery handoff: what the buyer told sales (pains, promises) follows them into
        # onboarding, so the customer never repeats themselves. Re-synced every run.
        deal = con.execute("SELECT d.* FROM deals d JOIN contacts c ON c.id=d.contact_id WHERE lower(c.email)=lower(?) ORDER BY d.updated_at DESC LIMIT 1", (org["email"],)).fetchone()
        if deal:
            notes = [f"Pain: {p}" for p in jload(deal["pains"], [])] + [f"Promised: {c}" for c in jload(deal["commitments"], [])]
            con.execute("UPDATE onboarding SET notes=? WHERE org_id=?", (json.dumps(notes), org["id"]))
            if deal["org_id"] != org["id"] or deal["stage"] not in ("trial", "won", "lost"):
                con.execute("UPDATE deals SET org_id=?, stage=CASE WHEN stage IN ('won','lost') THEN stage ELSE 'trial' END, updated_at=? WHERE id=?", (org["id"], now(), deal["id"]))
                con.execute("UPDATE accounts SET status='trial', org_id=?, updated_at=? WHERE id=? AND status NOT IN ('customer','lost')", (org["id"], now(), deal["account_id"]))
        ob = con.execute("SELECT * FROM onboarding WHERE org_id=?", (org["id"],)).fetchone()
        fn = first_name(org["uname"])
        if propose(con, "delivery", "welcome", f"org:{org['id']}", fmt(pb.WELCOME, first_name=fn), org["email"], "Welcome to PointIQ — your first win before your next match", note="new signup"):
            stats["welcomes"] += 1
        usage = org_usage(con, org["id"])
        stage = ob["stage"]
        order = [s for s, _, _ in pb.ONBOARDING_STAGES]
        target = stage
        if ob["intake"] and order.index(target) < order.index("intake_done"):
            target = "intake_done"
        if usage["data_loaded"] and order.index(target) < order.index("data_loaded"):
            target = "data_loaded"
        if usage["first_report"] and order.index(target) < order.index("first_win"):
            target = "first_win"
        if target != stage:
            con.execute("UPDATE onboarding SET stage=?, stage_since=?, first_win_at=COALESCE(first_win_at, CASE WHEN ?='first_win' THEN ? END), updated_at=? WHERE org_id=?",
                        (target, now(), target, now(), now(), org["id"]))
            stage = target
            stats["advanced"] += 1
        if stage == "first_win" and not ob["referral_asked_at"]:
            if propose(con, "delivery", "referral", f"org:{org['id']}", fmt(pb.FIRST_WIN_REFERRAL, first_name=fn, team=org["name"]), org["email"], "Your first PointIQ report", note="first win → referral ask"):
                stats["referral_asks"] += 1
        since = con.execute("SELECT stage_since FROM onboarding WHERE org_id=?", (org["id"],)).fetchone()["stage_since"]
        days = (now() - since) / DAY
        if stage in pb.NUDGE and days >= 2:
            if propose(con, "delivery", "nudge", f"org:{org['id']}:{stage}", fmt(pb.NUDGE[stage], first_name=fn, team=org["name"]), org["email"], "Quick next step for " + org["name"], note=f"stuck {days:.0f}d in {stage}"):
                stats["nudges"] += 1
    stats.update(answer_questions(con))
    board = onboarding_board(con)
    return {**stats, "green": sum(1 for b in board if b["health"] == "green"), "yellow": sum(1 for b in board if b["health"] == "yellow"), "red": sum(1 for b in board if b["health"] == "red"),
            "recurring_questions": recurring_questions(con)}


def founder_emails() -> set:
    return {e.strip().lower() for e in __import__("os").environ.get("POINTIQ_ADMIN_EMAILS", "").split(",") if e.strip()}


def onboarding_board(con) -> list:
    out = []
    founders = founder_emails()
    for r in rows(con.execute("""SELECT ob.*, o.name, u.email AS owner FROM onboarding ob JOIN orgs o ON o.id=ob.org_id
        LEFT JOIN memberships m ON m.org_id=o.id AND m.role='owner' LEFT JOIN users u ON u.id=m.user_id ORDER BY ob.stage_since""")):
        if (r["owner"] or "").lower() in founders:
            continue
        days = (now() - r["stage_since"]) / DAY
        done = r["stage"] in ("first_win", "referral_asked")
        health = "green" if done or days < 2 else "yellow" if days < 5 else "red"
        out.append({"org_id": r["org_id"], "name": r["name"], "stage": r["stage"], "days_in_stage": round(days, 1), "health": health,
                    "first_win_days": round((r["first_win_at"] - r["stage_since"]) / DAY, 1) if r["first_win_at"] and r["first_win_at"] < r["stage_since"] else None,
                    "notes": jload(r["notes"], []), "intake": jload(r["intake"], None)})
    return out


def tokens(text: str) -> set:
    return {w for w in WORD.findall(text.lower()) if len(w) > 2}


def best_faq(con, question: str):
    """Answer from the brain's FAQ (seeded + learned from human answers) by word overlap."""
    q = tokens(question)
    best, score = None, 0.0
    for e in recall(con, "faq", 200):
        title, _, answer = e["text"].partition("\n")
        overlap = len(q & tokens(title + " " + e["key"])) / max(3, len(q))
        if overlap > score:
            best, score = (title, answer), overlap
    return best if score >= 0.34 else None


def answer_questions(con) -> dict:
    auto = queued = 0
    for q in rows(con.execute("SELECT * FROM questions WHERE status='queued' AND answer IS NULL")):
        hit = best_faq(con, q["question"])
        if hit:
            con.execute("UPDATE questions SET answer=?, status='answered_auto', answered_at=? WHERE id=?", (hit[1], now(), q["id"]))
            auto += 1
        else:
            body, _ = draft_email(con, f"A customer asked in the app: {q['question']}\nDraft a short, helpful answer.", "[Answer]")
            propose(con, "delivery", "answer", f"q:{q['id']}", body, q["user_email"] or "", "Re: your question", note="needs a human answer")
            queued += 1
    return {"answered_automatically": auto, "questions_for_you": queued}


def recurring_questions(con, top: int = 5) -> list:
    """Pro tip from the video: find repeated questions and fix onboarding so they stop coming."""
    words = Counter()
    for q in rows(con.execute("SELECT question FROM questions")):
        words.update(tokens(q["question"]) - {"how", "can", "the", "what", "does", "and", "for", "you", "this", "with", "pointiq"})
    return [w for w, c in words.most_common(top) if c >= 2]


# ================================================================ MARKETING AGENT
def segment_weights(con) -> dict:
    """Learn which segments convert: ICP prior × (won+1)/(closed+2), minus not-a-fit feedback."""
    w = {}
    for seg in pb.SEGMENT_OF:
        base = pb.ICP[pb.SEGMENT_OF[seg]]["weight"]
        won = con.execute("SELECT COUNT(*) FROM deals d JOIN accounts a ON a.id=d.account_id WHERE a.segment=? AND d.stage='won'", (seg,)).fetchone()[0]
        closed = con.execute("SELECT COUNT(*) FROM deals d JOIN accounts a ON a.id=d.account_id WHERE a.segment=? AND d.stage IN ('won','lost')", (seg,)).fetchone()[0]
        unfit = con.execute("SELECT COUNT(*) FROM accounts WHERE segment=? AND status='not_fit'", (seg,)).fetchone()[0]
        w[seg] = base * 2 * (won + 1) / (closed + 2) * (0.9 ** unfit)
    return w


def run_marketing(con, daily: int = 10, make_content: bool | None = None) -> dict:
    w = segment_weights(con)
    for a in rows(con.execute("SELECT id, segment, notes FROM accounts WHERE status='new'")):
        local = 1.15 if "socal" in (a["notes"] or "").lower() or "pilot" in (a["notes"] or "").lower() else 1.0
        con.execute("UPDATE accounts SET fit_score=? WHERE id=?", (round(100 * w.get(a["segment"], 0.5) * local, 1), a["id"]))
    picked = rows(con.execute("SELECT * FROM accounts WHERE status='new' ORDER BY fit_score DESC, id LIMIT ?", (daily,)))
    drafted, need_contact = 0, []
    for a in picked:
        con.execute("UPDATE accounts SET status='queued', updated_at=? WHERE id=?", (now(), a["id"]))
        c = con.execute("SELECT * FROM contacts WHERE account_id=? AND opted_out=0 AND email IS NOT NULL ORDER BY id LIMIT 1", (a["id"],)).fetchone()
        if not c:
            need_contact.append(a["name"])
            continue
        tpl = pb.OUTREACH[pb.SEGMENT_OF.get(a["segment"], "college")]
        fallback = fmt(tpl["body"], first_name=first_name(c["name"]), account=a["name"]) + pb.OPT_OUT
        body, how = draft_email(con, f"Personalize this ask-for-advice email for {c['name'] or 'the coach'} ({c['role']}) at {a['name']} ({a['segment']}). Do not pitch; ask for advice.", fallback)
        if propose(con, "marketing", "outreach", f"account:{a['id']}", body, c["email"], tpl["subject"], note=f"{a['segment']} · fit {a['fit_score']} · {how}"):
            drafted += 1
    week = now() - 7 * DAY
    content_due = make_content if make_content is not None else con.execute("SELECT COUNT(*) FROM drafts WHERE kind='content' AND created_at>?", (week,)).fetchone()[0] == 0
    content = make_content_scripts(con) if content_due else 0
    funnel = {s: con.execute("SELECT COUNT(*) FROM accounts WHERE status=?", (s,)).fetchone()[0] for s in ("new", "queued", "contacted", "replied", "call", "trial", "customer", "lost", "not_fit")}
    return {"leads_today": len(picked), "outreach_drafted": drafted, "need_contact_lookup": need_contact, "content_scripts": content, "funnel": funnel,
            "best_segments": sorted(w, key=w.get, reverse=True)[:3]}


def make_content_scripts(con, n: int = 3) -> int:
    """Topics from what buyers actually worry about (objections the sales agent saved this week)
    plus the pain list; then 60-second scripts in the founder's voice."""
    objections = [o["text"] for o in recall(con, "objection", 5)]
    topics = [t["text"] for t in recall(con, "content_topic", 10)]
    made = 0
    for i, topic in enumerate(topics[:n]):
        fallback = (f"HOOK: {topic}\n\n1. The situation every coach knows: [describe the moment in a match].\n"
                    f"2. What the numbers actually say: [one stat from PointIQ, labeled simulated if it is].\n"
                    f"3. What to do Monday: [one concrete change].\n\nCTA: Try it on your own match — link in bio.")
        prompt = (f"My niche: volleyball coaches (college, club, high school). Buyers this week worried about: {objections}.\n"
                  f"Write a 45–60 second short-video script in first person for this topic: {topic}. If the topic feels broad, make it a more specific, observable problem first.")
        body, how = llm.write(pb.SYSTEM_CONTENT, prompt, fallback)
        if propose(con, "marketing", "content", f"topic:{topic[:80]}", body, "", topic, note=f"short video · {how}"):
            made += 1
    return made


# ================================================================ SALES AGENT
def analyze_call(con, transcript: str) -> dict:
    """Talk/listen ratio, which sales steps were covered, objections raised and how to handle them."""
    me = them = 0
    mine, theirs = [], []
    for line in transcript.splitlines():
        m = re.match(r"\s*([a-z][a-z .']{0,20})\s*:\s*(.*)", line, re.I)
        if not m:
            continue
        n = len(WORD.findall(m.group(2)))
        if m.group(1).strip().lower() in ("me", "founder", "rep", "you (founder)", pb.FOUNDER.lower()):
            me += n; mine.append(m.group(2))
        else:
            them += n; theirs.append(m.group(2))
    labeled = bool(mine and theirs)
    # Steps are what *you* did; objections are what *they* said. Unlabeled notes are scanned whole.
    said_by_me = (" ".join(mine) if labeled else transcript).lower()
    said_by_them = (" ".join(theirs) if labeled else transcript).lower()
    steps = [{"step": key, "label": label, "done": any(k in said_by_me for k in kws)} for key, label, kws in pb.SALES_STEPS]
    raised = [{"objection": k, "handle": v["handle"]} for k, v in pb.OBJECTIONS.items() if any(s in said_by_them for s in v["signals"])]
    for o in raised:
        remember(con, "objection", o["objection"], f"{o['objection']}: {o['handle']}", "sales")
    talk = me / max(1, me + them)
    tips = []
    if talk > 0.55:
        tips.append(f"You talked {talk:.0%} of the time. Aim for under 45%: ask, then wait.")
    tips += [f"Missed step: {s['label']}." for s in steps if not s["done"]]
    tips += [f"On '{o['objection']}': {o['handle']}" for o in raised]
    return {"talk_ratio": round(talk, 2), "steps": steps, "objections": raised, "tips": tips, "score": round(100 * sum(s["done"] for s in steps) / len(steps))}


def run_sales(con) -> dict:
    briefs = rebooks = followups = 0
    for d in rows(con.execute("""SELECT d.*, a.name AS account, a.segment, c.name AS cname, c.email FROM deals d
        JOIN accounts a ON a.id=d.account_id LEFT JOIN contacts c ON c.id=d.contact_id WHERE d.stage IN ('lead','call_booked','demo')""")):
        seg = pb.SEGMENT_OF.get(d["segment"], "college")
        top_obj = [o["text"] for o in recall(con, "objection", 3)]
        pains = [p["title"] + ": " + p["pain"] for p in pb.PAINKILLERS]
        brief = (f"CALL BRIEF — {d['account']} ({pb.ICP[seg]['label']}), lead score {d['score']:.0f}\n"
                 f"Buyer: {pb.ICP[seg]['buyer']}\n\nProbe these pains:\n- " + "\n- ".join(pains) +
                 "\n\nDiscovery questions:\n- " + "\n- ".join(pb.DISCOVERY_QUESTIONS[:5]) +
                 ("\n\nObjections buyers raised recently:\n- " + "\n- ".join(top_obj) if top_obj else "") +
                 f"\n\nDemo: load their own DataVolley file or their next opponent. Offer: {pb.ICP[seg]['plan']} plan (${pb.ICP[seg]['value']:,}/yr), 14-day trial.")
        if propose(con, "sales", "call_brief", f"deal:{d['id']}", brief, "", f"Call brief: {d['account']}", note=f"score {d['score']:.0f}"):
            briefs += 1
        if d["stage"] == "call_booked" and d["next_step_at"] and d["next_step_at"] < now() - 3600 and not con.execute("SELECT 1 FROM calls WHERE deal_id=? AND created_at>?", (d["id"], d["next_step_at"] - DAY)).fetchone():
            body = f"Hi {first_name(d['cname'])},\n\nLooks like we missed each other. No problem, it's the season. Want to grab another 20 minutes? [two time options]\n\n{pb.FOUNDER}"
            if propose(con, "sales", "rebook", f"deal:{d['id']}:{int(d['next_step_at'])}", body, d["email"] or "", "Missed you — reschedule?", note="no-show"):
                rebooks += 1
    for call in rows(con.execute("SELECT c.*, d.contact_id FROM calls c LEFT JOIN deals d ON d.id=c.deal_id WHERE c.kind IN ('discovery','demo') AND c.created_at > ?", (now() - DAY,))):
        contact = con.execute("SELECT * FROM contacts WHERE id=?", (call["contact_id"],)).fetchone() if call["contact_id"] else None
        if contact:
            fallback = f"Hi {first_name(contact['name'])},\n\nThanks for the time today. As promised: [recap of their problem in their words] → [what PointIQ does about it]. Next step: [agreed step and date].\n\n{pb.FOUNDER}"
            body, _ = draft_email(con, f"Same-day follow-up after this call:\n{call['transcript'][:4000]}", fallback)
            if propose(con, "sales", "followup", f"call:{call['id']}", body, contact["email"] or "", "Thanks for today", note="same-day follow-up"):
                followups += 1
    return {"call_briefs": briefs, "rebooks_drafted": rebooks, "followups_drafted": followups, **sales_sensor(con)}


def sales_sensor(con) -> dict:
    won = con.execute("SELECT COUNT(*) FROM deals WHERE stage='won'").fetchone()[0]
    lost = con.execute("SELECT COUNT(*) FROM deals WHERE stage='lost'").fetchone()[0]
    open_deals = con.execute("SELECT COUNT(*) FROM deals WHERE stage NOT IN ('won','lost')").fetchone()[0]
    filled = con.execute("SELECT COUNT(*) FROM deals WHERE stage NOT IN ('lead') AND pains != '[]' AND next_step != ''").fetchone()[0]
    worked = con.execute("SELECT COUNT(*) FROM deals WHERE stage NOT IN ('lead')").fetchone()[0]
    pipeline = con.execute("SELECT COALESCE(SUM(value),0) FROM deals WHERE stage NOT IN ('won','lost')").fetchone()[0]
    return {"win_rate": round(won / (won + lost), 2) if won + lost else None, "won": won, "lost": lost, "open_deals": open_deals,
            "pipeline_value": pipeline, "data_hygiene": round(filled / worked, 2) if worked else None}


def friday_handoff(con) -> dict:
    """Sales → marketing through the shared brain: this week's top objections become next week's topics."""
    made = 0
    for o in recall(con, "objection", 5):
        name = o["key"]
        topic = {"price": "What does one night of scouting really cost a volleyball staff?", "time": "The 10-minute post-match routine that replaces a scouting night.",
                 "have-hudl": "You already pay for the stats. Here's the part nobody uses.", "trust": "How to tell if a volleyball stat is real or just noise.",
                 "approval": "How to pitch your AD on a coaching tool in one page.", "players": "Analytics your players will actually read."}.get(name, f"Coaches keep asking about {name}. Here's the honest answer.")
        remember(con, "content_topic", topic[:120], topic, "sales→marketing", bump=o["weight"])
        made += 1
    return {"topics_from_objections": made}


# ================================================================ mock sales calls (coach mode)
def mock_buyer_turn(con, persona: str, transcript: list) -> str:
    """The AI plays the ideal buyer. Without a model, a scripted buyer walks through real objections."""
    pains = "; ".join(p["pain"] for p in pb.PAINKILLERS)
    objections = ", ".join(pb.OBJECTIONS)
    scripted = [
        "Hi. I've got about 15 minutes before practice. What's this about?",
        "We already pay for VolleyMetrics through Hudl. Why would I need something else?",
        "Honestly, my problem is time. My GA does scouting the night before and it's never enough.",
        "How do I know these numbers are accurate? My gut has been doing this for 15 years.",
        "What does it cost? Our budget is basically spent for the year.",
        "I'd have to check with our AD before buying anything.",
        "OK, send me something I can show our AD and let's look at it with our next opponent.",
    ]
    turn = sum(1 for t in transcript if t["role"] == "buyer")
    fallback = scripted[min(turn, len(scripted) - 1)]
    convo = "\n".join(f"{'Founder' if t['role'] == 'me' else 'Coach'}: {t['text']}" for t in transcript)
    text, _ = llm.write(pb.SYSTEM_BUYER.format(persona=persona, pains=pains, objections=objections), f"Call so far:\n{convo}\n\nYour next turn as the coach:", fallback, max_tokens=400)
    return text
