// Post-match summary built from a finished live-tracker match. It's plain data, so it can be
// stored with the team, shown in Reports, and shared read-only (share.html renders the same shape).

const US = 0;

export function buildMatchSummary(L, { opponent = 'Opponent', team = 'Us', date = new Date().toISOString().slice(0, 10), preMatch = null } = {}) {
  const rallies = L.rallies || [];
  const series = L.series || [];
  const sets = [];
  rallies.forEach((r) => {
    const fa = r.a + (r.weWon ? 1 : 0), fb = r.b + (r.weWon ? 0 : 1);
    sets[r.set - 1] = [fa, fb];
  });
  const rot = Array.from({ length: 6 }, () => ({ so: { won: 0, n: 0 }, bp: { won: 0, n: 0 } }));
  rallies.forEach((r) => { const ph = r.serving === US ? 'bp' : 'so'; rot[r.rotUs][ph].n++; if (r.weWon) rot[r.rotUs][ph].won++; });

  // Biggest swings in match win probability (series[i] is after rally i; preMatch before rally 0).
  const before = (i) => (i === 0 ? (preMatch ?? series[0] ?? 0.5) : series[i - 1]);
  const swings = rallies.map((r, i) => ({ i, set: r.set, a: r.a, b: r.b, rot: r.rotUs, serving: r.serving === US ? 'us' : 'them', weWon: r.weWon, delta: (series[i] ?? before(i)) - before(i) }))
    .sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta)).slice(0, 3);

  // Longest scoring runs for each side.
  const runs = { us: { len: 0 }, them: { len: 0 } };
  let cur = null, len = 0, start = null;
  rallies.forEach((r) => {
    const side = r.weWon ? 'us' : 'them';
    if (side === cur && r.set === start.set) len++;
    else { cur = side; len = 1; start = { set: r.set, a: r.a, b: r.b, rot: r.rotUs }; }
    if (len > runs[side].len) runs[side] = { len, ...start };
  });

  const setsUs = sets.filter((s) => s && s[0] > s[1]).length, setsThem = sets.filter((s) => s && s[1] > s[0]).length;
  return {
    id: `m${Date.now().toString(36)}`, date, team, opponent,
    result: setsUs > setsThem ? 'W' : 'L', setsUs, setsThem, sets: sets.filter(Boolean),
    rallies: rallies.length, rot, swings, runs,
    preMatch, series: series.map((p) => Math.round(p * 1000) / 1000), breaks: L.breaks || [],
  };
}

export const matchTitle = (m) => `${m.team} ${m.result === 'W' ? 'def.' : 'lost to'} ${m.opponent}, ${m.setsUs}–${m.setsThem}`;
