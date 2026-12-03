"""PointIQ's data equity and blueprints: who we sell to, the pains we solve, what we say,
how we onboard, and how we handle objections. Every agent reads from here (seeded into the
shared brain) and the brain then learns on top of it from real replies, calls and edits.

The pain list is a researched starting hypothesis. The advice-ask outreach exists to
confirm or kill each pain with real coaches before scaling any message.
"""
import os

FOUNDER = os.environ.get("POINTIQ_FOUNDER_NAME", "Aahan")
PRODUCT_URL = os.environ.get("POINTIQ_BASE_URL", "https://pointiq.app")

# ---------------------------------------------------------------- ideal customer profiles
ICP = {
    "college": {
        "label": "College program (NCAA D1/D2/D3, NAIA, JUCO)", "plan": "program", "value": 1490,
        "buyer": "Head coach; champion is the director of operations, analyst, or a data-minded assistant",
        "signals": ["already gets VolleyMetrics / DataVolley files", "has a GA or analyst", "conference-title or tournament ambitions"],
        "weight": 1.0,
    },
    "club": {
        "label": "Club organization (10+ teams)", "plan": "club", "value": 4900,
        "buyer": "Club director or technical director",
        "signals": ["10+ teams", "national / Open teams", "markets player development to families"],
        "weight": 1.2,
    },
    "hs": {
        "label": "High school or single club team", "plan": "coach", "value": 399,
        "buyer": "Head coach (often pays personally or through boosters)",
        "signals": ["keeps stats in SoloStats/MaxPreps", "competitive league", "coach is comfortable with tech"],
        "weight": 0.6,
    },
}
SEGMENT_OF = {"college-d1": "college", "college-d2": "college", "college-d3": "college", "naia": "college", "juco": "college", "club": "club", "hs": "hs"}

# ---------------------------------------------------------------- 50 observable pains (market research)
PAINS = [
    # game planning
    "Stats arrive from VolleyMetrics the day after a match, but nobody turns them into a plan before the next one.",
    "Staff argue about the starting rotation and settle it by gut feel or habit.",
    "The same rotation keeps getting stuck in serve receive, and nobody can say whether it's a real weakness or bad luck.",
    "Deciding whether the libero should serve for a middle is a guess.",
    "Serving subs and DS swaps are used out of tradition, not because anyone knows what they're worth.",
    "The rotation order hasn't been reconsidered in years.",
    "Timeouts get called after a run is already over, not before the weak rotation comes up.",
    "Coaches can't quickly show a player why a lineup change was made.",
    "There's no single place where this season's rotation numbers live; it's spread across spreadsheets.",
    "Box scores tell you hitting percentage but not which decisions won or lost sets.",
    # scouting
    "Scouting an opponent means hours of film, usually by a GA late at night.",
    "Serve targets are picked from memory of one match, not from data across several.",
    "Scouting notes are inconsistent from match to match and from staff member to staff member.",
    "The bench card is handwritten and doesn't include the opponent's rotation tendencies.",
    "Coaches know an opponent's star hitter, but not who she gets set in each rotation.",
    "Weekend tournaments leave 30 minutes to scout the next opponent.",
    "Scouting reports never reach the players in a form they read.",
    "Opponent DataVolley files from exchanges sit unused because nobody has time to process them.",
    # in-match
    "Nobody on the bench has a live read on who is winning the rotation battle.",
    "Momentum feels real, but coaches can't tell a bad run from a structural problem in the moment.",
    "Stat apps capture what happened but don't say what to do next.",
    "A volunteer or manager keeps stats, and the coach never looks at them during the match.",
    # practice
    "Practice plans repeat the same drills regardless of what lost the last match.",
    "Coaches can't measure whether practice time on serve receive actually improved side-out.",
    "Practice time is split evenly across skills instead of by what costs the most points.",
    "Players don't understand why a drill matters, so intensity drops.",
    "There's no measurable goal for a drill, so it ends when time runs out, not when it's learned.",
    # staff and time
    "The head coach is also the recruiter, the travel planner and the fundraiser, and analysis is the first thing cut.",
    "GAs and analysts turn over every year, and their scouting process leaves with them.",
    "Assistants work from different versions of the stats.",
    "Data work happens on one coach's laptop and isn't shared.",
    "Programs pay for video and stats but can't afford an analyst to interpret them.",
    # communication
    "Post-match feedback to players is rushed and emotional.",
    "Parents and athletic directors ask for evidence of progress beyond the win-loss record.",
    "Players want to know their role and how it's measured.",
    "Club directors can't see which of their 20 coaches are developing players.",
    "Families compare clubs, and the club can't show what makes its coaching better.",
    # recruiting
    "A .400 hitter in a small-school league and a .250 hitter in 18 Open look the same on paper.",
    "Recruiting boards are spreadsheets with no sense of sample size.",
    "Recruiting coordinators watch the same prospect several times because the stats don't settle anything.",
    "Highlight videos show the best 30 seconds, not the real rate.",
    "Prospect evaluations aren't comparable across the staff.",
    # tools and cost
    "Every tool exports a different format, and combining them takes hours.",
    "Coaches pay for several apps that don't talk to each other.",
    "Software built for elite D1 budgets is overkill and overpriced for high schools.",
    "Many stat apps stop at the box score and charts.",
    "School procurement makes month-to-month software purchases painful.",
    # outcomes
    "Close sets (23–25, 24–26) are lost repeatedly and nobody knows why.",
    "Fifth sets feel like coin flips.",
    "Coaches can't quantify how much a single change (a new libero, a new setter) is worth.",
]

PAINKILLERS = [
    {"key": "stats-to-plan", "title": "Stats with no game plan",
     "pain": "You already get the stats (VolleyMetrics, SoloStats) but nobody on staff has time to turn them into a plan before the next match.",
     "already_paying": "Programs pay for VolleyMetrics/Hudl and for GA or analyst hours to do this by hand.",
     "solution": "PointIQ turns the file into a match plan: best start, weak rotations, what each lineup choice is worth, and a printable bench card."},
    {"key": "scouting-hours", "title": "Scouting takes hours",
     "pain": "Scouting the next opponent takes hours of film, usually a GA the night before, and serve targets come from memory.",
     "already_paying": "Staff hours, exchange-file subscriptions, film services.",
     "solution": "Drop in their DataVolley file: who to serve and who to block in each of their rotations, in a minute, merged across matches."},
    {"key": "rotation-guess", "title": "Losing sets in the same rotation",
     "pain": "You keep losing sets in the same rotation and can't tell if it's real or bad luck, so lineup changes are gut calls you can't defend.",
     "already_paying": "Clinics, consultants, extra assistant time, and lost close sets.",
     "solution": "Rotation odds with honest uncertainty, live win probability, and a practice plan ranked by what moves the match most."},
]

# ---------------------------------------------------------------- outreach: ask for advice, not the sale
OUTREACH = {
    "college": {
        "subject": "Quick question for a volleyball staff",
        "body": """Hi {first_name},

I'm a {founder_title} building a tool for volleyball staffs, and I'd value 15 minutes of advice from someone running a program like {account}.

Coaches I've talked to describe three problems:
1. The stats arrive (VolleyMetrics/DataVolley), but nobody has time to turn them into a plan before the next match.
2. Scouting an opponent takes hours of film, and serve targets come from memory.
3. Sets get lost in the same rotation and it's hard to tell if it's real or bad luck.

Have you run into any of these? If so, would you be open to a short call to tell me what I'm getting wrong? I'm not selling anything on the call.

Thanks,
{founder}""",
    },
    "club": {
        "subject": "Advice from a club director?",
        "body": """Hi {first_name},

I'm building a tool for volleyball clubs and would love 15 minutes of advice from someone who runs a program like {account}.

Directors keep telling me:
1. It's hard to see which coaches are actually developing players across 15–30 teams.
2. Families compare clubs, and it's hard to show what makes your coaching different.
3. Coaches get stats but don't turn them into match plans or practice plans.

Do any of these sound familiar? If so, could I ask you a few questions on a short call? This isn't a sales call.

Thanks,
{founder}""",
    },
    "hs": {
        "subject": "Quick question about your volleyball stats",
        "body": """Hi {first_name},

I'm building a tool for volleyball coaches and would really value your advice.

A lot of high-school coaches tell me they keep stats in SoloStats or MaxPreps but rarely use them to decide lineups, scout the next opponent, or plan practice, because there's no time.

Is that true for {account}? If so, would you have 10 minutes to tell me how you handle it today? I'm not selling anything on the call.

Thanks,
{founder}""",
    },
}

FOLLOWUP = """Hi {first_name},

Just bumping this in case it got buried during the season. Even a one-line reply ("yes, #2 is our problem" or "none of these") would really help me.

Thanks,
{founder}"""

OPT_OUT = "\n\nIf you'd rather not hear from me again, just reply \"no thanks\" and I won't follow up."

# ---------------------------------------------------------------- sales: steps, discovery, objections
SALES_STEPS = [
    ("rapport", "Opened with their program and season, not the product", ["season", "team", "how's", "congrats", "record"]),
    ("pain", "Asked which problem hurts most, in their words", ["problem", "hardest", "frustrat", "struggle", "pain", "challenge"]),
    ("impact", "Quantified the cost (hours, lost sets, staff time)", ["how many hours", "how much time", "cost", "sets", "lose", "lost"]),
    ("current", "Learned what they do today and what they pay for", ["today", "currently", "right now", "hudl", "volleymetrics", "solostats", "spreadsheet"]),
    ("demo", "Showed the product on their own data or opponent", ["let me show", "here's", "screen", "demo", "your file", "your opponent"]),
    ("pricing", "Stated the price plainly", ["$", "per year", "annual", "price", "cost is", "plan"]),
    ("next", "Agreed a concrete next step with a date", ["next step", "trial", "follow up", "send you", "calendar", "thursday", "monday", "next week"]),
]

DISCOVERY_QUESTIONS = [
    "Walk me through the 48 hours between two matches. Where does the time go?",
    "When you lose a close set, how do you figure out why?",
    "How do you pick serve targets today?",
    "Who on staff touches the stats, and what do they produce?",
    "What do you pay for today: video, stats, scouting? What would you cut if you had to?",
    "If this worked perfectly, what would be different at your next match?",
    "Who else would need to say yes, and how does your department buy software?",
]

OBJECTIONS = {
    "price": {"signals": ["expensive", "budget", "too much", "afford", "cost"],
              "handle": "Anchor to what they already spend: one GA scouting night is 4–6 hours. Offer the season pass or annual with PO billing; point to the free Starter plan."},
    "time": {"signals": ["no time", "busy", "in season", "after the season", "bandwidth"],
             "handle": "That's the problem it solves. Setup is dropping in one file; the first scouting report takes a minute. Offer to load their next opponent for them."},
    "have-hudl": {"signals": ["hudl", "volleymetrics", "already have", "balltime", "datavolley"],
                  "handle": "PointIQ sits on top of Hudl and VolleyMetrics: it reads the files they already get and turns them into decisions. Keep Hudl."},
    "trust": {"signals": ["accurate", "trust", "how do you know", "black box", "gut"],
              "handle": "Show the calibration chart on their own matches and the honest ranges. The coach still makes the call; PointIQ shows the odds."},
    "approval": {"signals": ["athletic director", "ad", "approval", "procurement", "purchase order", "check with"],
                 "handle": "Offer a one-page summary for the AD, invoice/PO billing, and a trial for the staff in the meantime."},
    "players": {"signals": ["players won't", "kids", "too complicated", "overwhelm"],
                "handle": "Players never need to log in. They get a simple shared match report; the analytics stay with the staff."},
}

# ---------------------------------------------------------------- delivery: onboarding blueprint
ONBOARDING_STAGES = [
    ("signed_up", "Signed up", 1),
    ("intake_done", "Told us about their team", 2),
    ("data_loaded", "Loaded their own data", 3),
    ("first_win", "First win: a report built from their own match", 4),
    ("referral_asked", "Asked for a referral", 99),
]
FIRST_WIN = "a scouting report, bench card or match report built from the coach's own data"

WELCOME = """Hi {first_name},

Welcome to PointIQ. I'm {founder}, the founder, and I read every reply.

Two minutes now gets you value before your next match:
1. Tell us about your team (four quick questions): {url}/app#overview
2. Drop in a DataVolley file from Hudl/VolleyMetrics or a SoloStats CSV on the Import page, or track your next match with the Live tracker.

Then open the Bench card and print it for your next match.

What's your next match? Reply and I'll make sure you're set up before it.

{founder}"""

NUDGE = {
    "signed_up": "Hi {first_name}, quick one: what's your next match? If you tell me, I'll set up your first bench card for it. Your team's four-question setup is at {url}/app#overview.\n\n{founder}",
    "intake_done": "Hi {first_name}, thanks for setting up {team}. The fastest win is your next opponent's scouting report: drop their DataVolley file on the Import page ({url}/app#data), or reply with it and I'll load it for you.\n\n{founder}",
    "data_loaded": "Hi {first_name}, your data is in. Next: open the Bench card ({url}/app#bench), print it for your next match, and track the match live. You'll get a full match report afterwards.\n\n{founder}",
}

FIRST_WIN_REFERRAL = """Hi {first_name},

I saw {team}'s first report come through. Nice. Did it change anything about how you're approaching the next match?

One ask: is there one other coach you respect who fights the same problems? I'd love an intro. I'll take great care of them, and you'll get a free month for any program that joins.

{founder}"""

FAQ = {
    "dvw": ("Where do I get a DataVolley file?", "If your program uses Hudl/VolleyMetrics, download the match's DataVolley (.dvw) file from Hudl and drop it on the Import page. No file? Track the match with the Live tracker or import a SoloStats/MaxPreps CSV."),
    "athletes": ("Can my players see it?", "Yes, view-only. Invite them as Athletes from Account, or share a match report by link. They can't change anything."),
    "season": ("Do I pay all year?", "No. High-school teams can buy a season pass covering four months. Annual plans are cheapest for year-round programs."),
    "po": ("Can my school pay by purchase order?", "Yes, on annual plans. Reply with your billing contact and I'll send a quote."),
    "accuracy": ("How accurate are the predictions?", "Every model is tested on matches it didn't learn from (Brier score and a calibration chart in Model lab). Small samples are shown with honest ranges instead of overconfident numbers."),
    "cancel": ("How do I cancel?", "Account → Billing & invoices opens the Stripe portal, where you can cancel or change plans any time."),
    "data": ("Who owns our data?", "You do. Only staff you invite can see it, and you can export everything from Account at any time."),
}

# Labels the inbox agent sorts mail into.
LABELS = {
    "sales": ["demo", "pricing", "price", "quote", "trial", "interested", "sign up", "purchase"],
    "support": ["how do i", "error", "bug", "can't log", "cannot log", "doesn't work", "not working", "won't load", "import failed", "crash"],
    "billing": ["invoice", "refund", "receipt", "charge", "billing", "card", "purchase order"],
    "do-not-contact": ["unsubscribe", "no thanks", "stop emailing", "remove me", "not interested"],
}

CONTENT_TOPICS = [
    "The rotation that loses most sets isn't the one you think: what side-out by rotation really says.",
    "Should your libero serve? The math on one rotation.",
    "Why 24–24 isn't a coin flip: serving vs receiving at deuce.",
    "The serve target hiding in their R4.",
    "How much is one more point of side-out worth over a season?",
    "Starting rotation: when it matters and when it doesn't.",
    "Fifth sets to 15: why upsets happen more often.",
    "A .400 hitter in a small league vs .250 in 18 Open: who's better?",
    "Practice time by the numbers: where 20 minutes moves the match most.",
    "Momentum vs math: is a 4-point run a real problem?",
]

VOICE_SEED = [
    "Short paragraphs, plain words, no exclamation marks.",
    "Lead with the coach's problem, not the product.",
    "Sign off with just the founder's first name.",
    "Ask for advice before asking for a sale.",
    "Never claim results we haven't measured; say 'simulated' when it is.",
]

# ---------------------------------------------------------------- system prompts for the writing model
SYSTEM_VOICE = (
    "You write emails for {founder}, founder of PointIQ, a volleyball analytics product for coaches. "
    "Write in {founder}'s voice using the style rules and examples provided. Be brief and specific. "
    "Never invent facts, prices, customers, results or commitments that aren't in the context; "
    "use [placeholders] for anything you'd need to confirm. Output only the email body."
)
SYSTEM_CONTENT = (
    "You are a viral content topic finder and short-video scriptwriter for PointIQ, a volleyball analytics product. "
    "Topics must come from real, observable, specific problems coaches have, feel novel rather than cliché, "
    "and be explainable in seventh-grade English. Scripts are 45–60 seconds, spoken in first person, "
    "with a hook in the first line and one concrete takeaway."
)
SYSTEM_BUYER = (
    "You are role-playing a {persona} on a sales call with the founder of PointIQ, a volleyball analytics tool. "
    "Stay in character. You are busy and slightly skeptical. You have these real problems: {pains}. "
    "Raise these objections naturally over the call: {objections}. Answer questions honestly within the persona; "
    "only agree to a next step if the founder has found your pain and handled your objections. Reply with one turn, under 80 words."
)
