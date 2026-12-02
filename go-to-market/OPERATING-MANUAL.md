# Running PointIQ as a one-person company

PointIQ is run by one founder and four agents that share one brain. The agents do the repetitive work: triage, drafting, onboarding, lead research, call prep and follow-up. You make the calls only a human should make: what to send, who to talk to, and closing the sale.

**Autopilot with a veto window.** Everything the agents write lands in **Agent HQ → Review queue**. Outreach, follow-ups, welcome emails, nudges and referral asks then send automatically after a hold window (60 minutes by default), on weekdays during business hours, up to a daily cap. You can edit or reject anything before it goes. Replies to people who wrote in also send automatically when they're complete; billing, refund, legal and support questions, and any draft with an unfilled `[placeholder]`, wait for you. A summary arrives in your inbox every Monday, so you don't need to log in. When you edit a draft, the agent compares versions and updates its style rules (the learning loop). Turn autopilot off any time in **Agent HQ → Today → Automation**.

**Phone.** Calls to your PointIQ number ring your phone, and missed calls become voicemail transcripts in the inbox agent's queue. Leads who choose "Call me" on the demo form and give consent are called back during business hours: Twilio rings you first, announces who it is, and connects you when you press 1. There are no AI cold calls; US law (TCPA) requires prior consent for automated or AI-voice calls to cell phones.

## The team

The ladder is ordered on purpose: inbox and delivery come before marketing, so new customers are taken care of before you go find more.

| Agent | Data equity (what it learns from) | Blueprint (what it does) | Schedule | Sensor (how you know it's working) |
|---|---|---|---|---|
| **Inbox** | Every email you've approved; your style rules | Turns website demo requests into CRM deals; labels mail (sales, support, billing, do-not-contact); drafts replies in your voice; drafts follow-ups after 4 days of silence; honors "no thanks" automatically | 11:00 and 16:00 | Drafts waiting, who you're waiting on, opt-outs |
| **Delivery** | Product usage (data loaded? first report?), intake answers, what sales promised | Welcome email with setup steps; moves each customer through signup → intake → data loaded → first win; nudges at 2 days stuck; referral ask at first win; answers in-app questions from the FAQ and learns from your answers | Hourly | Onboarding board (green / yellow / red), questions for you, most-repeated questions |
| **Marketing** | Target accounts, which segments convert, your "not a fit" feedback, objections from sales | Picks the 10 best-fit accounts each morning and drafts ask-for-advice emails; turns objections and pains into short-video scripts every Monday | 07:00 daily | Funnel (untouched → customer), best segments, accounts needing a contact |
| **Sales** | Call transcripts, objections, the playbook | Call brief before every call; same-day follow-up after a call; no-show rebooking; call review (talk ratio, skipped steps, objection handling); mock calls to practice | Hourly; Fridays 17:00 handoff | Win rate, data hygiene, pipeline value |
| **One brain** | All of the above | Every agent reads and writes the same store: pains, voice, FAQ, objections, content topics, customer intake, lead feedback | Always | Agent HQ → Brain |

The weekly handoff connects them: on Friday the sales agent saves the week's top objections to the brain, and on Monday the marketing agent turns them into content topics.

## Your day (about 45 minutes, plus calls)

1. **11:00: review queue (15 min).** Approve, edit or reject every draft. Fill in any `[placeholders]`. With email sending configured, "Approve & send" sends it; otherwise it copies the text for you to paste into your own email.
2. **Calls.** Before each call, read the call brief. Afterwards, paste your notes or transcript into **Sales → Review a real call**, and record the buyer's pains and your promises on the deal in **Pipeline**. Delivery inherits them.
3. **16:00: review queue again (15 min).** Check **Onboarding** for any red customers and help them yourself.
4. **Fridays (15 min).** Mark accounts that aren't a fit (with a reason, so the marketing agent learns). Do one mock call in **Sales**.

Replying twice a day on purpose means people know you're busy doing real work, and you never answer at 3 a.m.

## Week 1 launch plan

| Day | Do this |
|---|---|
| 1 | Deploy (BUSINESS.md → "Going live"). Sign up on the live site with your admin email. Set the connections below. |
| 1 | Agent HQ → Pipeline → import `go-to-market/target-accounts.csv` (42 Southern California programs and clubs). |
| 2 | For the top 10 accounts, add the right person from the school's or club's **public staff directory** (director of operations, head coach, club director). Run the marketing agent. |
| 2 | Review and send 10 ask-for-advice emails. Do not pitch. Ask whether the three pains are real. |
| 3–5 | Take every advice call. Ask the discovery questions (PLAYBOOK.md §4). At the end, if they ask what you're building, show it on their own match and offer to make them a founding program. |
| 3–5 | Record pains and promises on each deal. Load their next opponent yourself before the call if you can. That's the first win. |
| 5 | Post the first short video from the review queue. |
| 6–7 | Follow-ups go out automatically as drafts. Repeat with the next 10 accounts. UCLA's staff is your pilot: get their feedback before scaling. |

The target for week 2 is 30 advice requests sent, 6+ calls held, 2 founding programs trialing, and 1 first win.

## Connections (environment variables on Render)

| Variable | What it turns on |
|---|---|
| `POINTIQ_ADMIN_EMAILS` | Your email; unlocks Agent HQ and the founder dashboard |
| `POINTIQ_FOUNDER_NAME`, `POINTIQ_FOUNDER_TITLE` | How emails are signed and how you introduce yourself |
| `ANTHROPIC_API_KEY`, `AGENT_MODEL` | The writing model. Without them, agents use the playbook templates (fully working, less personal) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | Sending from your own mailbox. Use a dedicated address on your own domain (e.g. aahan@pointiq.app) with an app password; keep the daily cap low (25) for the first month while the domain builds reputation |
| `MAIL_FOOTER` | Your mailing address and business name, appended to every email (required by US commercial-email law) |
| `SLACK_WEBHOOK_URL` | A Slack DM digest after every agent run, with a link to the review queue |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_NUMBER` | Phone automation. In Twilio: buy a local number, then set its Voice webhook ("A call comes in") to `https://<your-domain>/api/voice/inbound` (HTTP POST) |
| `BOOKING_URL` | Your Calendly or Cal.com link. Demo requests get an instant reply with it, so calls book themselves |
| `FOUNDER_PHONE` | Your own phone in `+1XXXXXXXXXX` form; inbound calls and callbacks are connected here |
| `INBOUND_SECRET` | Generated automatically. Forward replies to the inbox agent by pointing any email-to-webhook service at `POST /api/agents/inbound` with header `X-Inbound-Secret` and JSON `{from, subject, text, message_id}` |
| `CRON_SECRET` | Generated automatically; lets the scheduled jobs in `render.yaml` run the agents |

## Rules the agents follow (and you should too)

- **You are responsible for every email**, automatic or not. Spot-check the review queue twice a day; reject anything off and the agents adjust.
- **Contacts come from public, professional sources** (staff directories) and are added by you. Don't buy lists, and don't scrape personal data.
- **Honor opt-outs.** Any reply like "no thanks" or "remove me" marks the contact do-not-contact automatically, and the agents never draft to them again.
- **Never claim results you haven't measured.** Label simulated or example numbers as such.
- **Recruiting:** PointIQ never contacts prospective student-athletes.
