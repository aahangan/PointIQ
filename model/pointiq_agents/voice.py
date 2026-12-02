"""Phone automation over Twilio (REST + TwiML; no SDK needed).

  * Inbound: calls to your PointIQ number ring your phone (FOUNDER_PHONE). If you don't pick
    up, the caller leaves a voicemail; the transcript lands in the inbox agent's queue.
  * Callbacks: leads who ask for a call on the demo form, and give consent, get one during
    business hours. Twilio rings *you* first and announces who it is; press 1 and it connects
    you to the lead. It's a live call from you, made only because they asked.

Configuration: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_NUMBER, FOUNDER_PHONE, POINTIQ_BASE_URL.
Every webhook is verified with Twilio's request signature.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import urllib.parse
import urllib.request
from xml.sax.saxutils import escape

from .autopilot import in_window
from .store import get_setting, now, rows

CONSENT_TEXT = ("By checking this box, I agree that PointIQ may call me at the number above about my demo request, "
                "including using automated technology to connect the call. Consent isn't a condition of purchase.")


def configured() -> bool:
    return all(os.environ.get(k) for k in ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_NUMBER", "FOUNDER_PHONE"))


def e164(phone: str) -> str | None:
    digits = re.sub(r"\D", "", phone or "")
    if len(digits) == 10:
        digits = "1" + digits
    if len(digits) == 11 and digits.startswith("1"):
        return "+" + digits
    if 8 <= len(digits) <= 15 and (phone or "").strip().startswith("+"):
        return "+" + digits
    return None


def valid_signature(url: str, params: dict, signature: str, token: str | None = None) -> bool:
    """Twilio: base64(HMAC-SHA1(auth_token, url + concatenated sorted POST key/values))."""
    token = token or os.environ.get("TWILIO_AUTH_TOKEN", "")
    if not token or not signature:
        return False
    data = url + "".join(k + str(params[k]) for k in sorted(params))
    expected = base64.b64encode(hmac.new(token.encode(), data.encode(), hashlib.sha1).digest()).decode()
    return hmac.compare_digest(expected, signature)


def twiml(*verbs: str) -> str:
    return '<?xml version="1.0" encoding="UTF-8"?><Response>' + "".join(verbs) + "</Response>"


def say(text: str) -> str:
    return f'<Say voice="Polly.Joanna">{escape(text)}</Say>'


def base_url() -> str:
    return os.environ.get("POINTIQ_BASE_URL", "").rstrip("/")


# ---------------------------------------------------------------- inbound calls
def inbound_twiml() -> str:
    founder = os.environ.get("FOUNDER_PHONE", "")
    name = os.environ.get("POINTIQ_FOUNDER_NAME", "the founder")
    return twiml(say(f"Thanks for calling PointIQ. Connecting you with {name}."),
                 f'<Dial timeout="20" callerId="{escape(os.environ.get("TWILIO_NUMBER", ""))}" action="{base_url()}/api/voice/inbound/after">{escape(founder)}</Dial>')


def after_dial_twiml(dial_status: str) -> str:
    if dial_status == "completed":
        return twiml("<Hangup/>")
    return twiml(say("Sorry we missed you. Leave your name, your program, and the best way to reach you after the tone."),
                 f'<Record maxLength="120" playBeep="true" transcribe="true" transcribeCallback="{base_url()}/api/voice/voicemail"/>',
                 say("Thanks. We'll get back to you today."))


def save_voicemail(con, params: dict) -> None:
    caller = params.get("From", "")
    text = params.get("TranscriptionText") or "(no transcript)"
    con.execute("INSERT OR IGNORE INTO messages (direction, from_addr, subject, body, label, external_id, created_at) VALUES ('in', ?, ?, ?, 'needs-reply', ?, ?)",
                (caller, f"Voicemail from {caller}", f"{text}\n\nRecording: {params.get('RecordingUrl', '')}\nCall back: {caller}", "vm:" + params.get("CallSid", ""), now()))


# ---------------------------------------------------------------- callbacks the lead asked for
def queue_callback(con, lead: dict, deal_id: int | None = None) -> bool:
    phone = e164(lead.get("phone") or "")
    if not phone or not lead.get("call_consent"):
        return False
    if con.execute("SELECT 1 FROM callbacks WHERE lead_id=?", (lead["id"],)).fetchone():
        return False
    con.execute("INSERT INTO callbacks (lead_id, deal_id, name, org, phone, consent_text, consent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (lead["id"], deal_id, lead.get("name") or "", lead.get("org") or "", phone, CONSENT_TEXT, lead.get("created_at") or now(), now()))
    return True


def twilio_post(path: str, form: dict) -> dict:
    sid, token = os.environ["TWILIO_ACCOUNT_SID"], os.environ["TWILIO_AUTH_TOKEN"]
    req = urllib.request.Request(f"https://api.twilio.com/2010-04-01/Accounts/{sid}/{path}", data=urllib.parse.urlencode(form).encode(), method="POST")
    req.add_header("Authorization", "Basic " + base64.b64encode(f"{sid}:{token}".encode()).decode())
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read())


def run_callbacks(con, poster=twilio_post) -> dict:
    if get_setting(con, "auto_callback") != "on":
        return {"calls": 0, "blocked": "auto callback is off"}
    if not configured():
        return {"calls": 0, "blocked": "Twilio isn't configured"}
    if not in_window(con):
        return {"calls": 0, "waiting": "outside business hours"}
    placed = 0
    for cb in rows(con.execute("SELECT * FROM callbacks WHERE status IN ('pending','retry') AND attempts < 2 AND (last_attempt_at IS NULL OR last_attempt_at < ?) ORDER BY created_at LIMIT 3", (now() - 3 * 3600,))):
        try:
            call = poster("Calls.json", {"To": os.environ["FOUNDER_PHONE"], "From": os.environ["TWILIO_NUMBER"],
                                         "Url": f"{base_url()}/api/voice/bridge/{cb['id']}", "StatusCallback": f"{base_url()}/api/voice/status/{cb['id']}"})
            con.execute("UPDATE callbacks SET status='calling', call_sid=?, attempts=attempts+1, last_attempt_at=? WHERE id=?", (call.get("sid"), now(), cb["id"]))
            placed += 1
        except OSError as e:
            con.execute("UPDATE callbacks SET status='retry', attempts=attempts+1, last_attempt_at=? WHERE id=?", (now(), cb["id"]))
    return {"calls": placed}


def bridge_twiml(cb) -> str:
    return twiml(f'<Gather numDigits="1" timeout="8" action="{base_url()}/api/voice/bridge/{cb["id"]}/connect">'
                 + say(f"PointIQ callback request from {cb['name'] or 'a coach'} at {cb['org'] or 'their program'}. Press 1 to connect now.") + "</Gather>",
                 say("No problem. We'll try again later."))


def connect_twiml(cb) -> str:
    return twiml(f'<Dial callerId="{escape(os.environ.get("TWILIO_NUMBER", ""))}" timeout="25">{escape(cb["phone"])}</Dial>')


def update_status(con, cb_id: int, status: str, deal_id) -> None:
    final = "done" if status == "completed" else "retry" if status in ("no-answer", "busy", "failed") else None
    if final:
        con.execute("UPDATE callbacks SET status=CASE WHEN attempts>=2 AND ?='retry' THEN 'gave_up' ELSE ? END WHERE id=?", (final, final, cb_id))
    if final == "done" and deal_id:
        con.execute("UPDATE deals SET stage=CASE WHEN stage IN ('lead','advice_requested','call_booked') THEN 'demo' ELSE stage END, updated_at=? WHERE id=?", (now(), deal_id))
