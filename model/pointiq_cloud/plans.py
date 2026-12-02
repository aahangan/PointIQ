"""Server-side plan rules. Mirrors src/engine/plans.js (tests/test_cloud.py checks they match)."""
from __future__ import annotations

import time

BASE = ["rotation-input", "set-prob", "match-prob", "csv-rotation"]
TEAM = BASE + ["lineup-lab", "libero-subs", "start-optimizer", "live-tracker", "import-boxscore", "import-dvw", "opponent-report",
               "scout-report", "bench-card", "practice-plan", "match-reports", "share-links"]
PROGRAM = TEAM + ["hierarchical", "order-search", "game-theory", "multi-team", "data-export", "model-lab"]

PLANS = {
    "starter": {"name": "Starter", "features": BASE, "teams": 1, "seats": 1, "price": {"monthly": 0, "season": 0, "annual": 0}},
    "coach": {"name": "Team", "features": TEAM, "teams": 1, "seats": 3, "price": {"monthly": 39, "season": 249, "annual": 399}},
    "program": {"name": "Program", "features": PROGRAM, "teams": 3, "seats": 8, "price": {"monthly": 149, "season": 990, "annual": 1490}},
    "recruit": {"name": "Program + Recruiting", "features": PROGRAM + ["recruiting"], "teams": 3, "seats": 12, "price": {"monthly": 249, "season": 1690, "annual": 2490}},
    "club": {"name": "Club", "features": PROGRAM + ["org-admin"], "teams": 15, "seats": 80, "price": {"annual": 4900}, "extra_team_annual": 249},
}
PAID = ("coach", "program", "recruit", "club")
INTERVALS = ("monthly", "season", "annual")
TRIAL_PLAN, TRIAL_DAYS = "program", 14
ROLES = ("owner", "coach", "analyst", "athlete")
WRITE_ROLES = ("owner", "coach", "analyst")
ADMIN_ROLES = ("owner",)


def effective_plan(sub) -> str:
    """The plan an org gets right now: paid/trial plan while it's in good standing, else Starter."""
    if not sub:
        return "starter"
    status, end = sub["status"], sub["current_period_end"]
    if status == "active":
        return sub["plan"]
    if status in ("trialing", "past_due") and (end is None or end > time.time()):
        return sub["plan"]
    return "starter"


def limits(plan_key: str, extra_teams: int = 0) -> dict:
    p = PLANS[plan_key]
    return {"teams": p["teams"] + (extra_teams if plan_key == "club" else 0), "seats": p["seats"]}


def mrr(plan_key: str, interval: str | None) -> float:
    """Monthly recurring revenue contributed by one subscription (for the founder dashboard)."""
    price = PLANS.get(plan_key, {}).get("price", {})
    if interval == "monthly":
        return float(price.get("monthly", 0))
    if interval == "season":
        return float(price.get("season", 0)) / 12.0  # a season pass is bought once a year
    return float(price.get("annual", 0)) / 12.0
