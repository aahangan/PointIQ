// Subscription tiers and feature gating. The app calls can(feature) everywhere; the server
// (model/pointiq_cloud/plans.py mirrors this file and a test keeps them in sync) decides which
// plan an organization is on from its Stripe subscription.
//
// Pricing strategy: volleyball is seasonal and athletic budgets are annual, so the annual
// price is the headline and the monthly price carries a premium. Season passes exist for
// high-school teams that only play Aug–Nov. Clubs buy per organization, which is where the
// large contracts are.

export const PLANS = [
  {
    key: 'starter', name: 'Starter', monthly: 0, season: 0, annual: 0,
    who: 'Any coach, free forever',
    blurb: 'Rotation win probability from your own numbers.',
    limits: { teams: 1, seats: 1 },
    features: ['rotation-input', 'set-prob', 'match-prob', 'csv-rotation'],
  },
  {
    key: 'coach', name: 'Team', monthly: 39, season: 249, annual: 399,
    who: 'High school and club teams',
    blurb: 'Every lineup decision modeled, every match tracked, every opponent scouted.',
    limits: { teams: 1, seats: 3 },
    features: ['rotation-input', 'set-prob', 'match-prob', 'csv-rotation', 'lineup-lab', 'libero-subs', 'start-optimizer', 'live-tracker', 'import-boxscore', 'import-dvw', 'opponent-report', 'scout-report', 'bench-card', 'practice-plan', 'match-reports', 'share-links'],
  },
  {
    key: 'program', name: 'Program', monthly: 149, season: 990, annual: 1490,
    who: 'College programs',
    blurb: 'Rally-learned predictive models and multi-season analytics for a full staff.',
    limits: { teams: 3, seats: 8 },
    features: ['rotation-input', 'set-prob', 'match-prob', 'csv-rotation', 'lineup-lab', 'libero-subs', 'start-optimizer', 'live-tracker', 'import-boxscore', 'import-dvw', 'opponent-report', 'scout-report', 'bench-card', 'practice-plan', 'match-reports', 'share-links', 'hierarchical', 'order-search', 'game-theory', 'multi-team', 'data-export', 'model-lab'],
  },
  {
    key: 'recruit', name: 'Program + Recruiting', monthly: 249, season: 1690, annual: 2490,
    who: 'D1 / D2 / D3 staffs that recruit',
    blurb: 'Everything in Program plus level-adjusted prospect ratings with honest uncertainty.',
    limits: { teams: 3, seats: 12 },
    features: ['rotation-input', 'set-prob', 'match-prob', 'csv-rotation', 'lineup-lab', 'libero-subs', 'start-optimizer', 'live-tracker', 'import-boxscore', 'import-dvw', 'opponent-report', 'scout-report', 'bench-card', 'practice-plan', 'match-reports', 'share-links', 'hierarchical', 'order-search', 'game-theory', 'multi-team', 'data-export', 'model-lab', 'recruiting'],
  },
  {
    key: 'club', name: 'Club', monthly: 0, season: 0, annual: 4900, annualOnly: true, from: true,
    who: 'Club organizations, 10+ teams',
    blurb: 'Every team in the club on one account, with a director dashboard. $4,900/yr covers 15 teams; +$249 per extra team.',
    limits: { teams: 40, seats: 80 },
    features: ['rotation-input', 'set-prob', 'match-prob', 'csv-rotation', 'lineup-lab', 'libero-subs', 'start-optimizer', 'live-tracker', 'import-boxscore', 'import-dvw', 'opponent-report', 'scout-report', 'bench-card', 'practice-plan', 'match-reports', 'share-links', 'hierarchical', 'order-search', 'game-theory', 'multi-team', 'data-export', 'model-lab', 'org-admin'],
  },
];

export const FEATURE_LABEL = {
  'rotation-input': 'Rotation side-out / point-score entry',
  'set-prob': 'Set win probability',
  'match-prob': 'Best-of-3 / best-of-5 match probability',
  'csv-rotation': 'Rotation CSV import',
  'lineup-lab': 'Lineup Lab (player-level model)',
  'libero-subs': 'Libero, serving subs and DS swaps',
  'start-optimizer': 'Starting-rotation optimizer',
  'live-tracker': 'Live match tracker with win probability',
  'import-boxscore': 'SoloStats / Hudl / MaxPreps box-score import',
  'import-dvw': 'DataVolley .dvw import (Hudl VolleyMetrics)',
  'opponent-report': 'Opponent rotation profile from .dvw',
  'scout-report': 'Opponent scouting report with serve targets',
  'bench-card': 'Printable match-day bench card',
  'practice-plan': 'Practice planner ranked by win-probability value',
  'match-reports': 'Post-match reports',
  'share-links': 'Share reports with players and staff',
  hierarchical: 'Multi-season hierarchical model',
  'order-search': 'Serving-order search',
  'game-theory': 'Start-rotation game theory (mixed strategy)',
  'multi-team': 'Multiple teams (JV, freshman, club age groups)',
  'data-export': 'Full data export',
  'model-lab': 'Predictive model lab (rally-learned odds, calibration)',
  recruiting: 'Recruiting board and prospect ratings',
  'org-admin': 'Club director dashboard across every team',
};

export const planByKey = (k) => PLANS.find((p) => p.key === k) || PLANS[0];
export const can = (planKey, feature) => planByKey(planKey).features.includes(feature);
export const minPlanFor = (feature) => PLANS.find((p) => p.features.includes(feature));
