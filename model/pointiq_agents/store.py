"""Storage for the one-person company: the shared brain, a small CRM, the review queue,
customer onboarding, support questions, and an audit log of every agent run.

Lives in the same SQLite file as PointIQ Cloud, so agents can read real product usage
(signups, matches tracked, reports shared) without any integration work.
"""
from __future__ import annotations

import json
import time

SCHEMA = """
CREATE TABLE IF NOT EXISTS brain (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, key TEXT NOT NULL, text TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'seed', weight REAL NOT NULL DEFAULT 1,
  created_at REAL NOT NULL, updated_at REAL NOT NULL, UNIQUE(kind, key));
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, segment TEXT NOT NULL, region TEXT DEFAULT '',
  website TEXT DEFAULT '', notes TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'new',
  fit_score REAL NOT NULL DEFAULT 0, org_id INTEGER, created_at REAL NOT NULL, updated_at REAL NOT NULL,
  UNIQUE(name, segment));
CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY, account_id INTEGER REFERENCES accounts(id), name TEXT DEFAULT '', role TEXT DEFAULT '',
  email TEXT, phone TEXT DEFAULT '', source TEXT DEFAULT '', opted_out INTEGER NOT NULL DEFAULT 0, created_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY, direction TEXT NOT NULL, account_id INTEGER, contact_id INTEGER, org_id INTEGER,
  from_addr TEXT, to_addr TEXT, subject TEXT DEFAULT '', body TEXT NOT NULL, label TEXT DEFAULT 'needs-reply',
  status TEXT NOT NULL DEFAULT 'new', external_id TEXT UNIQUE, created_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS drafts (
  id INTEGER PRIMARY KEY, agent TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '',
  to_addr TEXT DEFAULT '', subject TEXT DEFAULT '', body TEXT NOT NULL, final_body TEXT,
  status TEXT NOT NULL DEFAULT 'pending', note TEXT DEFAULT '', created_at REAL NOT NULL, decided_at REAL,
  UNIQUE(kind, ref));
CREATE TABLE IF NOT EXISTS deals (
  id INTEGER PRIMARY KEY, account_id INTEGER REFERENCES accounts(id), org_id INTEGER, contact_id INTEGER,
  stage TEXT NOT NULL DEFAULT 'lead', plan TEXT DEFAULT '', value REAL DEFAULT 0, score REAL DEFAULT 0,
  pains TEXT DEFAULT '[]', objections TEXT DEFAULT '[]', commitments TEXT DEFAULT '[]', next_step TEXT DEFAULT '',
  next_step_at REAL, source TEXT DEFAULT '', created_at REAL NOT NULL, updated_at REAL NOT NULL, closed_at REAL);
CREATE TABLE IF NOT EXISTS calls (
  id INTEGER PRIMARY KEY, deal_id INTEGER, kind TEXT NOT NULL, transcript TEXT NOT NULL, analysis TEXT DEFAULT '{}',
  outcome TEXT DEFAULT 'open', created_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS onboarding (
  org_id INTEGER PRIMARY KEY, stage TEXT NOT NULL DEFAULT 'signed_up', intake TEXT, stage_since REAL NOT NULL,
  first_win_at REAL, referral_asked_at REAL, notes TEXT DEFAULT '[]', updated_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY, org_id INTEGER, user_email TEXT, question TEXT NOT NULL, answer TEXT,
  status TEXT NOT NULL DEFAULT 'queued', created_at REAL NOT NULL, answered_at REAL);
CREATE TABLE IF NOT EXISTS agent_runs (
  id INTEGER PRIMARY KEY, agent TEXT NOT NULL, started_at REAL NOT NULL, finished_at REAL, ok INTEGER, summary TEXT DEFAULT '{}');
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS callbacks (
  id INTEGER PRIMARY KEY, lead_id INTEGER, deal_id INTEGER, name TEXT, org TEXT, phone TEXT NOT NULL,
  consent_text TEXT NOT NULL, consent_at REAL NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  call_sid TEXT, attempts INTEGER NOT NULL DEFAULT 0, last_attempt_at REAL, created_at REAL NOT NULL);
CREATE INDEX IF NOT EXISTS idx_drafts_status ON drafts(status);
CREATE INDEX IF NOT EXISTS idx_accounts_status ON accounts(status, fit_score);
CREATE INDEX IF NOT EXISTS idx_messages_status ON messages(status, direction);
"""

DAY = 86400.0


def now() -> float:
    return time.time()


def init(con) -> None:
    con.executescript(SCHEMA)


def rows(cur):
    return [dict(r) for r in cur.fetchall()]


def jload(s, default):
    try:
        return json.loads(s) if s else default
    except (TypeError, ValueError):
        return default


# ---------------------------------------------------------------- the shared brain
def remember(con, kind: str, key: str, text: str, source: str = "agent", bump: float = 1.0) -> None:
    """Upsert a brain entry. Seeing the same thing again raises its weight by `bump`,
    so the brain learns what comes up most (top objections, most-asked questions)."""
    t = now()
    con.execute(
        """INSERT INTO brain (kind, key, text, source, weight, created_at, updated_at) VALUES (?, ?, ?, ?, 1.0, ?, ?)
           ON CONFLICT(kind, key) DO UPDATE SET text=excluded.text, weight=brain.weight+?, updated_at=excluded.updated_at""",
        (kind, key[:200], text, source, t, t, bump),
    )


def recall(con, kind: str, limit: int = 20, order: str = "weight"):
    col = "weight DESC, updated_at DESC" if order == "weight" else "updated_at DESC"
    return rows(con.execute(f"SELECT * FROM brain WHERE kind=? ORDER BY {col} LIMIT ?", (kind, limit)))


# ---------------------------------------------------------------- review queue
def propose(con, agent: str, kind: str, ref: str, body: str, to_addr: str = "", subject: str = "", note: str = "") -> bool:
    """Queue a draft for human review. One draft per (kind, ref) so reruns never duplicate."""
    cur = con.execute(
        "INSERT OR IGNORE INTO drafts (agent, kind, ref, to_addr, subject, body, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (agent, kind, str(ref), to_addr or "", subject or "", body, note, now()),
    )
    return cur.rowcount > 0


def start_run(con, agent: str) -> int:
    return con.execute("INSERT INTO agent_runs (agent, started_at) VALUES (?, ?)", (agent, now())).lastrowid


def finish_run(con, run_id: int, summary: dict, ok: bool = True) -> None:
    con.execute("UPDATE agent_runs SET finished_at=?, ok=?, summary=? WHERE id=?", (now(), int(ok), json.dumps(summary), run_id))


# ---------------------------------------------------------------- settings (Agent HQ toggles)
DEFAULT_SETTINGS = {
    "autopilot_email": "on",          # send approved-kind drafts automatically after the hold window
    "autopilot_kinds": "outreach,followup,welcome,nudge,referral,email_reply,rebook",
    "weekly_report": "on",           # email the founder a summary every Monday
    "hold_minutes": "60",             # veto window: drafts wait this long in the review queue first
    "daily_send_cap": "25",           # protects your domain's reputation and mailbox limits
    "send_window": "8-17",            # local hours, weekdays only
    "auto_callback": "on",            # call back leads who asked for a call (with consent)
    "timezone": "America/Los_Angeles",
}


def get_setting(con, key: str) -> str:
    r = con.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
    return r["value"] if r else DEFAULT_SETTINGS.get(key, "")


def set_setting(con, key: str, value: str) -> None:
    if key not in DEFAULT_SETTINGS:
        raise ValueError(f"Unknown setting {key}")
    con.execute("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (key, str(value)[:200]))
