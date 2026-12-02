"""SQLite storage. One file, no server to run; the schema maps directly onto Postgres when a
program count makes that worth it (every query here is plain SQL with ? placeholders)."""
from __future__ import annotations

import sqlite3
import time

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL DEFAULT '',
  pw_hash TEXT NOT NULL, created_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS orgs (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'team', created_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS memberships (
  user_id INTEGER NOT NULL REFERENCES users(id), org_id INTEGER NOT NULL REFERENCES orgs(id),
  role TEXT NOT NULL, created_at REAL NOT NULL, PRIMARY KEY (user_id, org_id));
CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES orgs(id), name TEXT NOT NULL,
  state TEXT, version INTEGER NOT NULL DEFAULT 0, updated_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS subscriptions (
  org_id INTEGER PRIMARY KEY REFERENCES orgs(id), plan TEXT NOT NULL, status TEXT NOT NULL,
  interval TEXT, current_period_end REAL, stripe_customer TEXT, stripe_subscription TEXT,
  extra_teams INTEGER NOT NULL DEFAULT 0, updated_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  created_at REAL NOT NULL, expires_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS invites (
  token_hash TEXT PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES orgs(id), email TEXT,
  role TEXT NOT NULL, created_by INTEGER, created_at REAL NOT NULL, accepted_at REAL);
CREATE TABLE IF NOT EXISTS shares (
  token TEXT PRIMARY KEY, org_id INTEGER NOT NULL, team_id INTEGER, kind TEXT NOT NULL,
  title TEXT NOT NULL, payload TEXT NOT NULL, created_by INTEGER, created_at REAL NOT NULL,
  views INTEGER NOT NULL DEFAULT 0, revoked INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY, name TEXT, email TEXT NOT NULL, org TEXT, role TEXT, level TEXT,
  teams INTEGER, message TEXT, created_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, org_id INTEGER, user_id INTEGER, kind TEXT NOT NULL, created_at REAL NOT NULL);
CREATE INDEX IF NOT EXISTS idx_teams_org ON teams(org_id);
CREATE INDEX IF NOT EXISTS idx_members_org ON memberships(org_id);
CREATE INDEX IF NOT EXISTS idx_events_kind ON events(kind, created_at);
"""


def connect(path: str) -> sqlite3.Connection:
    con = sqlite3.connect(path, timeout=10, isolation_level=None)  # autocommit; explicit BEGIN where needed
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    con.execute("PRAGMA busy_timeout = 10000")
    return con


def init(con: sqlite3.Connection, attempts: int = 20) -> None:
    """One-time setup. Several server workers can start together on a fresh database file,
    so retry while another worker holds the setup lock. WAL mode persists in the file."""
    for i in range(attempts):
        try:
            con.execute("PRAGMA journal_mode = WAL")
            con.executescript(SCHEMA)
            cols = {r[1] for r in con.execute("PRAGMA table_info(leads)")}
            for col, typ in (("phone", "TEXT"), ("call_pref", "TEXT"), ("call_consent", "INTEGER DEFAULT 0")):
                if col not in cols:
                    con.execute(f"ALTER TABLE leads ADD COLUMN {col} {typ}")
            return
        except sqlite3.OperationalError as e:
            if "locked" not in str(e) or i == attempts - 1:
                raise
            time.sleep(0.1 * (i + 1))


def now() -> float:
    return time.time()


def log_event(con, kind: str, org_id=None, user_id=None) -> None:
    con.execute("INSERT INTO events (org_id, user_id, kind, created_at) VALUES (?, ?, ?, ?)", (org_id, user_id, kind, now()))
