# PointIQ: business plan

## Verdict

**PointIQ is sellable as a niche B2B subscription. It is not yet earning money.** The product is real:
- exact match math and a tested predictive model;
- coaching tools (scouting report with serve targets, bench card, practice planner, live tracker, match reports);
- accounts, staff seats, Stripe billing, share links, a marketing site and a founder dashboard.

Three things stand between this and revenue, and none of them is more code:
1. **Proof on real data.** Run a season with one real program (UCLA staff, a local club). Validate the DataVolley parser on real VolleyMetrics files, and get one quotable result: "we changed X because of PointIQ."
2. **Going live.** Domain, hosting, a Stripe account, terms of service and a privacy policy. That's one weekend; see the checklist at the end.
3. **Selling.** Coaches buy from people they trust. The first 20 customers come from direct outreach, not ads.

## Who pays, and why

| Segment | Buyer | Pain PointIQ removes | Plan | Price |
|---|---|---|---|---|
| High school / club team | Head coach (often own pocket or booster club) | No analyst; gut-feel lineups; scouting by memory | Team | $399/yr or $249/season |
| College program (NCAA, NAIA, JUCO) | Head coach or director of ops; athletics budget | Data from VolleyMetrics they don't have time to turn into decisions | Program | $1,490/yr |
| College recruiting staff | Recruiting coordinator | Stats from different levels aren't comparable; small samples | Program + Recruiting | $2,490/yr |
| Club organization (10–40 teams) | Club director | Inconsistent coaching across teams; families want proof of development | Club | from $4,900/yr |

The **club tier is where large contracts come from**. One 30-team club is $8,600/yr, as much as six college programs, and a single decision-maker signs it.

Rough market size (verify before quoting to investors): roughly 1,000+ NCAA women's volleyball programs across D1/D2/D3, several hundred NAIA and junior-college programs, tens of thousands of high-school girls' teams, and thousands of USA Volleyball member clubs.

## Pricing logic

- **Annual is the headline price.** Athletic budgets are annual and the season is short. Monthly costs more ($39 vs $33/mo on Team) to steer buyers to annual.
- **Season pass** ($249) exists because many high-school teams only play August–November and won't pay year-round.
- **Free Starter** is the lead magnet: rotation win probability from your own numbers, forever free.
- **14-day trial of Program, no card.** Coaches see the full product, including the predictive model, then drop to Starter if they don't pay.
- **Founding program offer** (suggested): 50% off the first year for the first 10 programs, in exchange for a case study and biweekly feedback. Decide on this before putting it on the site.

## Revenue scenarios (assumptions, not forecasts)

| | Year 1 | Year 2 | Year 3 |
|---|---|---|---|
| College programs | 10 | 60 | 200 (~20% of NCAA) |
| HS / club teams | 40 | 300 | 1,000 |
| Club organizations | 2 | 15 | 60 |
| **ARR** | **≈ $41k** | **≈ $283k** | **≈ $990k** |

Assumes list prices with no add-on teams. Discounts, churn and season passes will pull these down; recruiting upgrades and extra club teams push them up. Volleyball analytics has consolidated before: Hudl owns VolleyMetrics and Balltime, and Genius Sports owns DataVolley's maker. A product with paying college and club customers is a plausible acquisition target, but don't plan around an exit.

## Go-to-market

1. **Pilot (now → February).** UCLA staff plus one club, free in exchange for feedback and data. Goal: one decision changed, one testimonial with permission.
2. **Founding programs (spring).** Personal email to 200 college directors of operations and assistant coaches, with a 90-second screen recording of *their own* opponent's scouting report built from a public match. Personalized demos convert far better than generic ones.
3. **Clubs (club season, December–May).** Club directors in your region first; in-person demos at qualifiers.
4. **Built-in growth loop.** Every shared match report carries "Made with PointIQ". Players' parents coach other teams, and assistants move schools and bring tools with them.
5. **Content.** A weekly "rotation of the week" breakdown from NCAA tournament matches on social media, showing the math on real games. It builds credibility with exactly the people who buy.
6. **Conferences.** The AVCA Convention (held each December alongside the NCAA championship) is where the whole college coaching market is in one building.

## Metrics that matter (all on the founder dashboard)

- **Activation:** a team imports data *and* tracks a match within 7 days of signup.
- **Trial → paid conversion** (target 15–25% for coach-led B2B).
- **Shares per active team** (growth-loop health).
- **Season-over-season retention:** does the program renew next August?

## Risks

- **Hudl builds it.** Mitigation: move faster on decision tools (serve targets, bench card, practice planner) and on proof of accuracy; integrate rather than compete.
- **Model credibility.** If a coach catches a wrong number, trust is gone. Mitigation: calibration charts on their own data, honest intervals, a "simulated / example data" label wherever it applies.
- **Seasonality.** Mitigation: annual pricing, club off-season, recruiting tier in the summer.
- **School procurement.** Mitigation: invoice/PO billing on annual plans and a one-page security and privacy summary.

## Legal checklist (before charging)

- [ ] Form an LLC (protects you personally; needed for a business bank account and Stripe).
- [ ] Terms of service and privacy policy, including how athletes' data (often minors) is handled. FERPA can apply when schools share records. Get a lawyer or a university entrepreneurship clinic to review.
- [ ] NCAA compliance: PointIQ stores evaluations only and never contacts recruits. Keep it that way.
- [ ] Trademarks: name other products only to describe file compatibility; no logos.
- [ ] University policy: check UCLA's rules on student IP and on using the school's name. Get written permission before any case study.

## Going live: the founder's checklist

1. Buy a domain (e.g. pointiq.app).
2. Deploy: render.com → New → Blueprint → this repo (`render.yaml`). Set `POINTIQ_BASE_URL` and `POINTIQ_ADMIN_EMAILS`.
3. Stripe:
   - create products and prices for each plan and interval;
   - paste the price IDs and secret key into Render's environment;
   - add a webhook to `https://<domain>/api/billing/webhook` for `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted` and `invoice.payment_failed`;
   - turn on the Customer Portal.
4. Sign up on the live site with your admin email to see the founder dashboard.
5. Run one end-to-end test purchase in Stripe test mode before switching to live keys.
