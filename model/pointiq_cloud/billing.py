"""Stripe billing: Checkout for new subscriptions, the Customer Portal for changes and
cancellations, and a signed webhook that is the only thing allowed to change an org's plan.

Configuration (environment variables, never committed):
  STRIPE_SECRET_KEY              sk_test_... / sk_live_...
  STRIPE_WEBHOOK_SECRET          whsec_...
  STRIPE_PRICE_<PLAN>_<INTERVAL> price id per plan and interval, e.g. STRIPE_PRICE_PROGRAM_ANNUAL
                                 (PLAN in COACH, PROGRAM, RECRUIT, CLUB; INTERVAL in MONTHLY, SEASON, ANNUAL)
  STRIPE_PRICE_CLUB_EXTRA_TEAM   optional per-team add-on price for Club
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import time

from .plans import INTERVALS, PAID


class BillingNotConfigured(Exception):
    pass


class BadSignature(Exception):
    pass


def price_id(plan: str, interval: str) -> str:
    if plan not in PAID or interval not in INTERVALS:
        raise ValueError("Unknown plan or billing period.")
    pid = os.environ.get(f"STRIPE_PRICE_{plan.upper()}_{interval.upper()}")
    if not pid:
        raise BillingNotConfigured(f"No Stripe price set for {plan} / {interval}.")
    return pid


def _stripe():
    key = os.environ.get("STRIPE_SECRET_KEY")
    if not key:
        raise BillingNotConfigured("Billing isn't configured on this server yet (STRIPE_SECRET_KEY missing).")
    import stripe

    stripe.api_key = key
    return stripe


def create_checkout(org_id: int, plan: str, interval: str, email: str, customer: str | None, base_url: str, extra_teams: int = 0) -> str:
    stripe = _stripe()
    items = [{"price": price_id(plan, interval), "quantity": 1}]
    extra = os.environ.get("STRIPE_PRICE_CLUB_EXTRA_TEAM")
    if plan == "club" and extra_teams > 0 and extra:
        items.append({"price": extra, "quantity": int(extra_teams)})
    # A season pass is a one-time payment that covers four months; everything else recurs.
    mode = "payment" if interval == "season" else "subscription"
    params = {
        "mode": mode, "line_items": items, "client_reference_id": str(org_id),
        "metadata": {"org_id": str(org_id), "plan": plan, "interval": interval, "extra_teams": str(extra_teams)},
        "success_url": f"{base_url}/app#account", "cancel_url": f"{base_url}/app#plans",
        "allow_promotion_codes": True,
    }
    if mode == "subscription":
        params["subscription_data"] = {"metadata": params["metadata"]}
    if customer:
        params["customer"] = customer
    else:
        params["customer_email"] = email
    return stripe.checkout.Session.create(**params).url


def create_portal(customer: str, base_url: str) -> str:
    stripe = _stripe()
    return stripe.billing_portal.Session.create(customer=customer, return_url=f"{base_url}/app#account").url


def verify_webhook(payload: bytes, header: str, secret: str | None = None, tolerance: int = 300) -> dict:
    """Stripe's signing scheme: header 't=<ts>,v1=<hex hmac-sha256 of "<ts>.<payload>">'."""
    secret = secret or os.environ.get("STRIPE_WEBHOOK_SECRET")
    if not secret:
        raise BillingNotConfigured("STRIPE_WEBHOOK_SECRET missing.")
    parts = dict(p.split("=", 1) for p in (header or "").split(",") if "=" in p)
    sigs = [v for k, v in (p.split("=", 1) for p in (header or "").split(",") if "=" in p) if k == "v1"]
    try:
        ts = int(parts.get("t", ""))
    except ValueError:
        raise BadSignature("Missing timestamp.")
    if abs(time.time() - ts) > tolerance:
        raise BadSignature("Timestamp outside tolerance.")
    expected = hmac.new(secret.encode(), f"{ts}.".encode() + payload, hashlib.sha256).hexdigest()
    if not any(hmac.compare_digest(expected, s) for s in sigs):
        raise BadSignature("Signature mismatch.")
    return json.loads(payload)


SEASON_SECONDS = 122 * 86400


def apply_event(con, event: dict) -> str:
    """Update subscriptions from a verified Stripe event. Returns what happened (for logs)."""
    kind, obj = event.get("type"), event.get("data", {}).get("object", {})
    now = time.time()
    if kind == "checkout.session.completed":
        md = obj.get("metadata") or {}
        org_id, plan, interval = int(md.get("org_id") or obj.get("client_reference_id")), md.get("plan"), md.get("interval")
        if plan not in PAID:
            return "ignored: unknown plan"
        end = now + SEASON_SECONDS if interval == "season" else None
        con.execute(
            """INSERT INTO subscriptions (org_id, plan, status, interval, current_period_end, stripe_customer, stripe_subscription, extra_teams, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(org_id) DO UPDATE SET plan=excluded.plan, status=excluded.status, interval=excluded.interval,
                 current_period_end=excluded.current_period_end, stripe_customer=excluded.stripe_customer,
                 stripe_subscription=excluded.stripe_subscription, extra_teams=excluded.extra_teams, updated_at=excluded.updated_at""",
            (org_id, plan, "trialing" if interval == "season" else "active", interval, end, obj.get("customer"), obj.get("subscription"), int(md.get("extra_teams") or 0), now),
        )
        # A season pass behaves like a fixed-length paid period: "trialing" with an end date.
        return f"org {org_id} → {plan} ({interval})"
    if kind in ("customer.subscription.updated", "customer.subscription.deleted"):
        status = "canceled" if kind.endswith("deleted") else {"active": "active", "trialing": "active", "past_due": "past_due"}.get(obj.get("status"), "canceled")
        end = obj.get("current_period_end") or (obj.get("items", {}).get("data", [{}])[0] or {}).get("current_period_end")
        cur = con.execute("UPDATE subscriptions SET status=?, current_period_end=?, updated_at=? WHERE stripe_subscription=?",
                          (status, float(end) if end else None, now, obj.get("id")))
        return f"subscription {obj.get('id')} → {status}" if cur.rowcount else "ignored: unknown subscription"
    if kind == "invoice.payment_failed":
        con.execute("UPDATE subscriptions SET status='past_due', updated_at=? WHERE stripe_subscription=?", (now, obj.get("subscription")))
        return "payment failed"
    return f"ignored: {kind}"
