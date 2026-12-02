# PointIQ go-to-market playbook

Generated from `model/pointiq_agents/playbook.py`, the same data equity and blueprints the agents read. Edit that file, then run `python -m pointiq_agents playbook > ../go-to-market/PLAYBOOK.md`.

## 1. The painkiller

We sell to people with a migraine, not people who want a vitamin. These are the three problems coaches are **already paying to solve** (with staff hours, analysts or software):

### 1. Stats with no game plan
- **Pain:** You already get the stats (VolleyMetrics, SoloStats) but nobody on staff has time to turn them into a plan before the next match.
- **Already paying for:** Programs pay for VolleyMetrics/Hudl and for GA or analyst hours to do this by hand.
- **PointIQ:** PointIQ turns the file into a match plan: best start, weak rotations, what each lineup choice is worth, and a printable bench card.

### 2. Scouting takes hours
- **Pain:** Scouting the next opponent takes hours of film, usually a GA the night before, and serve targets come from memory.
- **Already paying for:** Staff hours, exchange-file subscriptions, film services.
- **PointIQ:** Drop in their DataVolley file: who to serve and who to block in each of their rotations, in a minute, merged across matches.

### 3. Losing sets in the same rotation
- **Pain:** You keep losing sets in the same rotation and can't tell if it's real or bad luck, so lineup changes are gut calls you can't defend.
- **Already paying for:** Clinics, consultants, extra assistant time, and lost close sets.
- **PointIQ:** Rotation odds with honest uncertainty, live win probability, and a practice plan ranked by what moves the match most.

## 2. Ideal customers

| Segment | Buyer | Plan | Price | Signals |
|---|---|---|---|---|
| College program (NCAA D1/D2/D3, NAIA, JUCO) | Head coach; champion is the director of operations, analyst, or a data-minded assistant | program | $1,490/yr | already gets VolleyMetrics / DataVolley files; has a GA or analyst; conference-title or tournament ambitions |
| Club organization (10+ teams) | Club director or technical director | club | $4,900/yr | 10+ teams; national / Open teams; markets player development to families |
| High school or single club team | Head coach (often pays personally or through boosters) | coach | $399/yr | keeps stats in SoloStats/MaxPreps; competitive league; coach is comfortable with tech |

## 3. Ask for advice, not the sale

Send each message to 10 people per segment. Ask for advice; if they say yes to a pain, get on a call; at the end, if they ask what you're building, show it on their own data and ask if they want to be a founding customer.

### College program (NCAA D1/D2/D3, NAIA, JUCO)
**Subject:** Quick question for a volleyball staff

```
Hi {first_name},

I'm a {founder_title} building a tool for volleyball staffs, and I'd value 15 minutes of advice from someone running a program like {account}.

Coaches I've talked to describe three problems:
1. The stats arrive (VolleyMetrics/DataVolley), but nobody has time to turn them into a plan before the next match.
2. Scouting an opponent takes hours of film, and serve targets come from memory.
3. Sets get lost in the same rotation and it's hard to tell if it's real or bad luck.

Have you run into any of these? If so, would you be open to a short call to tell me what I'm getting wrong? I'm not selling anything on the call.

Thanks,
{founder}

If you'd rather not hear from me again, just reply "no thanks" and I won't follow up.
```

### Club organization (10+ teams)
**Subject:** Advice from a club director?

```
Hi {first_name},

I'm building a tool for volleyball clubs and would love 15 minutes of advice from someone who runs a program like {account}.

Directors keep telling me:
1. It's hard to see which coaches are actually developing players across 15–30 teams.
2. Families compare clubs, and it's hard to show what makes your coaching different.
3. Coaches get stats but don't turn them into match plans or practice plans.

Do any of these sound familiar? If so, could I ask you a few questions on a short call? This isn't a sales call.

Thanks,
{founder}

If you'd rather not hear from me again, just reply "no thanks" and I won't follow up.
```

### High school or single club team
**Subject:** Quick question about your volleyball stats

```
Hi {first_name},

I'm building a tool for volleyball coaches and would really value your advice.

A lot of high-school coaches tell me they keep stats in SoloStats or MaxPreps but rarely use them to decide lineups, scout the next opponent, or plan practice, because there's no time.

Is that true for {account}? If so, would you have 10 minutes to tell me how you handle it today? I'm not selling anything on the call.

Thanks,
{founder}

If you'd rather not hear from me again, just reply "no thanks" and I won't follow up.
```

**Follow-up (after 4 days, at most twice):**

```
Hi {first_name},

Just bumping this in case it got buried during the season. Even a one-line reply ("yes, #2 is our problem" or "none of these") would really help me.

Thanks,
{founder}
```

## 4. Sales

### Discovery questions

- Walk me through the 48 hours between two matches. Where does the time go?
- When you lose a close set, how do you figure out why?
- How do you pick serve targets today?
- Who on staff touches the stats, and what do they produce?
- What do you pay for today: video, stats, scouting? What would you cut if you had to?
- If this worked perfectly, what would be different at your next match?
- Who else would need to say yes, and how does your department buy software?

### Sales steps the call review checks

1. Opened with their program and season, not the product
2. Asked which problem hurts most, in their words
3. Quantified the cost (hours, lost sets, staff time)
4. Learned what they do today and what they pay for
5. Showed the product on their own data or opponent
6. Stated the price plainly
7. Agreed a concrete next step with a date

### Objections

| Objection | Sounds like | Handle it |
|---|---|---|
| price | expensive, budget, too much | Anchor to what they already spend: one GA scouting night is 4–6 hours. Offer the season pass or annual with PO billing; point to the free Starter plan. |
| time | no time, busy, in season | That's the problem it solves. Setup is dropping in one file; the first scouting report takes a minute. Offer to load their next opponent for them. |
| have-hudl | hudl, volleymetrics, already have | PointIQ sits on top of Hudl and VolleyMetrics: it reads the files they already get and turns them into decisions. Keep Hudl. |
| trust | accurate, trust, how do you know | Show the calibration chart on their own matches and the honest ranges. The coach still makes the call; PointIQ shows the odds. |
| approval | athletic director, ad, approval | Offer a one-page summary for the AD, invoice/PO billing, and a trial for the staff in the meantime. |
| players | players won't, kids, too complicated | Players never need to log in. They get a simple shared match report; the analytics stay with the staff. |

## 5. Delivery: from payment to first win

First win = a scouting report, bench card or match report built from the coach's own data. Goal: the same day they sign up.

1. **Signed up**
2. **Told us about their team**
3. **Loaded their own data**
4. **First win: a report built from their own match**
5. **Asked for a referral**

Health: green under 2 days in a stage, yellow 2–5, red over 5. The delivery agent drafts a nudge at 2 days and a referral ask at first win.

### Welcome email

```
Hi {first_name},

Welcome to PointIQ. I'm {founder}, the founder, and I read every reply.

Two minutes now gets you value before your next match:
1. Tell us about your team (four quick questions): {url}/app#overview
2. Drop in a DataVolley file from Hudl/VolleyMetrics or a SoloStats CSV on the Import page, or track your next match with the Live tracker.

Then open the Bench card and print it for your next match.

What's your next match? Reply and I'll make sure you're set up before it.

{founder}
```

### First win → referral ask

```
Hi {first_name},

I saw {team}'s first report come through. Nice. Did it change anything about how you're approaching the next match?

One ask: is there one other coach you respect who fights the same problems? I'd love an intro. I'll take great care of them, and you'll get a free month for any program that joins.

{founder}
```

## 6. Content

Ten starting topics. The sales agent adds new ones every Friday from objections heard that week.

- The rotation that loses most sets isn't the one you think: what side-out by rotation really says.
- Should your libero serve? The math on one rotation.
- Why 24–24 isn't a coin flip: serving vs receiving at deuce.
- The serve target hiding in their R4.
- How much is one more point of side-out worth over a season?
- Starting rotation: when it matters and when it doesn't.
- Fifth sets to 15: why upsets happen more often.
- A .400 hitter in a small league vs .250 in 18 Open: who's better?
- Practice time by the numbers: where 20 minutes moves the match most.
- Momentum vs math: is a 4-point run a real problem?

## 7. Agent schedule

| Agent | Runs |
|---|---|
| inbox | 11:00 and 16:00 every day: process the inbox in two batches |
| delivery | Every hour: new signups, onboarding stages, questions |
| marketing | 07:00 daily: 10 best-fit leads; content scripts on Mondays |
| sales | Every hour: call briefs, same-day follow-ups, no-show rebooks |
| handoff | Fridays 17:00: top objections → next week's content topics |

## 8. The 50 observable problems (market research)

Hypotheses to confirm or kill in advice calls. Keep the ones coaches repeat back in their own words.

1. Stats arrive from VolleyMetrics the day after a match, but nobody turns them into a plan before the next one.
2. Staff argue about the starting rotation and settle it by gut feel or habit.
3. The same rotation keeps getting stuck in serve receive, and nobody can say whether it's a real weakness or bad luck.
4. Deciding whether the libero should serve for a middle is a guess.
5. Serving subs and DS swaps are used out of tradition, not because anyone knows what they're worth.
6. The rotation order hasn't been reconsidered in years.
7. Timeouts get called after a run is already over, not before the weak rotation comes up.
8. Coaches can't quickly show a player why a lineup change was made.
9. There's no single place where this season's rotation numbers live; it's spread across spreadsheets.
10. Box scores tell you hitting percentage but not which decisions won or lost sets.
11. Scouting an opponent means hours of film, usually by a GA late at night.
12. Serve targets are picked from memory of one match, not from data across several.
13. Scouting notes are inconsistent from match to match and from staff member to staff member.
14. The bench card is handwritten and doesn't include the opponent's rotation tendencies.
15. Coaches know an opponent's star hitter, but not who she gets set in each rotation.
16. Weekend tournaments leave 30 minutes to scout the next opponent.
17. Scouting reports never reach the players in a form they read.
18. Opponent DataVolley files from exchanges sit unused because nobody has time to process them.
19. Nobody on the bench has a live read on who is winning the rotation battle.
20. Momentum feels real, but coaches can't tell a bad run from a structural problem in the moment.
21. Stat apps capture what happened but don't say what to do next.
22. A volunteer or manager keeps stats, and the coach never looks at them during the match.
23. Practice plans repeat the same drills regardless of what lost the last match.
24. Coaches can't measure whether practice time on serve receive actually improved side-out.
25. Practice time is split evenly across skills instead of by what costs the most points.
26. Players don't understand why a drill matters, so intensity drops.
27. There's no measurable goal for a drill, so it ends when time runs out, not when it's learned.
28. The head coach is also the recruiter, the travel planner and the fundraiser, and analysis is the first thing cut.
29. GAs and analysts turn over every year, and their scouting process leaves with them.
30. Assistants work from different versions of the stats.
31. Data work happens on one coach's laptop and isn't shared.
32. Programs pay for video and stats but can't afford an analyst to interpret them.
33. Post-match feedback to players is rushed and emotional.
34. Parents and athletic directors ask for evidence of progress beyond the win-loss record.
35. Players want to know their role and how it's measured.
36. Club directors can't see which of their 20 coaches are developing players.
37. Families compare clubs, and the club can't show what makes its coaching better.
38. A .400 hitter in a small-school league and a .250 hitter in 18 Open look the same on paper.
39. Recruiting boards are spreadsheets with no sense of sample size.
40. Recruiting coordinators watch the same prospect several times because the stats don't settle anything.
41. Highlight videos show the best 30 seconds, not the real rate.
42. Prospect evaluations aren't comparable across the staff.
43. Every tool exports a different format, and combining them takes hours.
44. Coaches pay for several apps that don't talk to each other.
45. Software built for elite D1 budgets is overkill and overpriced for high schools.
46. Many stat apps stop at the box score and charts.
47. School procurement makes month-to-month software purchases painful.
48. Close sets (23–25, 24–26) are lost repeatedly and nobody knows why.
49. Fifth sets feel like coin flips.
50. Coaches can't quantify how much a single change (a new libero, a new setter) is worth.

