"""Render the playbook the agents use as a Markdown document for the founder."""
from . import playbook as pb
from .hq import SCHEDULE


def playbook_markdown() -> str:
    L = ["# PointIQ go-to-market playbook", "",
         "Generated from `model/pointiq_agents/playbook.py`, the same data equity and blueprints the agents read. Edit that file, then run `python -m pointiq_agents playbook > ../go-to-market/PLAYBOOK.md`.", "",
         "## 1. The painkiller", "",
         "We sell to people with a migraine, not people who want a vitamin. These are the three problems coaches are **already paying to solve** (with staff hours, analysts or software):", ""]
    for i, p in enumerate(pb.PAINKILLERS, 1):
        L += [f"### {i}. {p['title']}", f"- **Pain:** {p['pain']}", f"- **Already paying for:** {p['already_paying']}", f"- **PointIQ:** {p['solution']}", ""]
    L += ["## 2. Ideal customers", "", "| Segment | Buyer | Plan | Price | Signals |", "|---|---|---|---|---|"]
    for seg in pb.ICP.values():
        L.append(f"| {seg['label']} | {seg['buyer']} | {seg['plan']} | ${seg['value']:,}/yr | {'; '.join(seg['signals'])} |")
    L += ["", "## 3. Ask for advice, not the sale", "",
          "Send each message to 10 people per segment. Ask for advice; if they say yes to a pain, get on a call; at the end, if they ask what you're building, show it on their own data and ask if they want to be a founding customer.", ""]
    for seg, o in pb.OUTREACH.items():
        L += [f"### {pb.ICP[seg]['label']}", f"**Subject:** {o['subject']}", "", "```", o["body"].strip() + pb.OPT_OUT, "```", ""]
    L += ["**Follow-up (after 4 days, at most twice):**", "", "```", pb.FOLLOWUP.strip(), "```", "",
          "## 4. Sales", "", "### Discovery questions", ""] + [f"- {q}" for q in pb.DISCOVERY_QUESTIONS]
    L += ["", "### Sales steps the call review checks", ""] + [f"{i}. {label}" for i, (_, label, _) in enumerate(pb.SALES_STEPS, 1)]
    L += ["", "### Objections", "", "| Objection | Sounds like | Handle it |", "|---|---|---|"]
    for k, v in pb.OBJECTIONS.items():
        L.append(f"| {k} | {', '.join(v['signals'][:3])} | {v['handle']} |")
    L += ["", "## 5. Delivery: from payment to first win", "", f"First win = {pb.FIRST_WIN}. Goal: the same day they sign up.", ""]
    L += [f"{i}. **{label}**" for i, (_, label, _) in enumerate(pb.ONBOARDING_STAGES, 1)]
    L += ["", "Health: green under 2 days in a stage, yellow 2–5, red over 5. The delivery agent drafts a nudge at 2 days and a referral ask at first win.", "",
          "### Welcome email", "", "```", pb.WELCOME.strip(), "```", "", "### First win → referral ask", "", "```", pb.FIRST_WIN_REFERRAL.strip(), "```", "",
          "## 6. Content", "", "Ten starting topics. The sales agent adds new ones every Friday from objections heard that week.", ""]
    L += [f"- {t}" for t in pb.CONTENT_TOPICS]
    L += ["", "## 7. Agent schedule", "", "| Agent | Runs |", "|---|---|"] + [f"| {k} | {v} |" for k, v in SCHEDULE.items()]
    L += ["", "## 8. The 50 observable problems (market research)", "", "Hypotheses to confirm or kill in advice calls. Keep the ones coaches repeat back in their own words.", ""]
    L += [f"{i}. {p}" for i, p in enumerate(pb.PAINS, 1)]
    return "\n".join(L) + "\n"
