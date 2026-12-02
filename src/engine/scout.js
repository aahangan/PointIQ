// Opponent scouting report from DataVolley files: for each of their rotations, who to serve
// (weakest passer, sample-size adjusted), who gets set (attack distribution and efficiency),
// and how well they side out and score. Reports from several matches merge by summing counts.

import { LEAGUE } from './lineup.js';

const PASS_Q = { '#': 3, '+': 2, '!': 2, '-': 1, '/': 1, '=': 0 };
const SHRINK = 6; // pseudo-receptions toward the team average before trusting a passer's number

const blankRot = () => ({ so: { won: 0, n: 0 }, bp: { won: 0, n: 0 }, passers: {}, attackers: {}, servers: {} });

export function emptyReport() {
  return { matches: 0, rots: Array.from({ length: 6 }, blankRot), names: {} };
}

// side: which team in the file is the opponent ('home' | 'visiting').
export function reportFromDVW(parsed, side) {
  const rep = emptyReport();
  rep.matches = 1;
  for (const p of parsed.players[side] || []) rep.names[p.number] = [p.first, p.last].filter(Boolean).join(' ') || `#${p.number}`;
  const rotKey = side === 'home' ? 'homeRot' : 'visRot';
  const byRally = new Map();
  for (const t of parsed.touches) if (t.side === side) (byRally.get(t.rallyIdx) || byRally.set(t.rallyIdx, []).get(t.rallyIdx)).push(t);
  parsed.rallies.forEach((r, idx) => {
    const rot = r[rotKey];
    if (!(rot >= 0 && rot <= 5)) return;
    const R = rep.rots[rot];
    const receiving = r.serving !== side;
    const won = r.winner === side;
    const ph = receiving ? R.so : R.bp;
    ph.n++; if (won) ph.won++;
    for (const t of byRally.get(idx) || []) {
      if (t.skill === 'R' && receiving) {
        const p = (R.passers[t.number] ||= { n: 0, sum: 0, err: 0 });
        const q = PASS_Q[t.ev] ?? 2;
        p.n++; p.sum += q; if (q === 0) p.err++;
      } else if (t.skill === 'A') {
        const a = (R.attackers[t.number] ||= { att: 0, k: 0, e: 0 });
        a.att++; if (t.ev === '#') a.k++; if (t.ev === '=' || t.ev === '/') a.e++;
      } else if (t.skill === 'S') {
        const s = (R.servers[t.number] ||= { att: 0, ace: 0, err: 0 });
        s.att++; if (t.ev === '#') s.ace++; if (t.ev === '=') s.err++;
      }
    }
  });
  return rep;
}

export function mergeReports(a, b) {
  if (!a) return structuredClone(b);
  const out = structuredClone(a);
  out.matches += b.matches;
  Object.assign(out.names, b.names);
  const addMap = (x, y) => { for (const [k, v] of Object.entries(y)) { x[k] ||= Object.fromEntries(Object.keys(v).map((f) => [f, 0])); for (const f of Object.keys(v)) x[k][f] += v[f]; } };
  b.rots.forEach((r, i) => {
    const o = out.rots[i];
    for (const ph of ['so', 'bp']) { o[ph].won += r[ph].won; o[ph].n += r[ph].n; }
    addMap(o.passers, r.passers); addMap(o.attackers, r.attackers); addMap(o.servers, r.servers);
  });
  return out;
}

// Side-out rate implied by an average pass rating (0–3), from the league pass→side-out curve.
function soFromPass(avg) {
  const pts = LEAGUE.soGivenPass; // index = pass quality
  const lo = Math.max(0, Math.min(2, Math.floor(avg)));
  const f = Math.min(1, Math.max(0, avg - lo));
  return LEAGUE.serr + (1 - LEAGUE.serr) * (pts[lo] * (1 - f) + pts[lo + 1] * f);
}

// Readable summary: per rotation the serve target, the main attacker and the phase rates.
export function summarizeReport(rep, league = 0.6) {
  const name = (n) => rep.names[n] || `#${n}`;
  const allPass = rep.rots.flatMap((r) => Object.values(r.passers));
  const teamAvg = allPass.reduce((s, p) => s + p.sum, 0) / Math.max(1, allPass.reduce((s, p) => s + p.n, 0)) || 2;
  const rots = rep.rots.map((r, i) => {
    const passers = Object.entries(r.passers).map(([num, p]) => ({ num, name: name(num), n: p.n, raw: p.sum / p.n, shrunk: (p.sum + SHRINK * teamAvg) / (p.n + SHRINK), err: p.err }))
      .sort((a, b) => a.shrunk - b.shrunk);
    const target = passers.find((p) => p.n >= 2) || null;
    const totalAtt = Object.values(r.attackers).reduce((s, a) => s + a.att, 0);
    const attackers = Object.entries(r.attackers).map(([num, a]) => ({ num, name: name(num), att: a.att, share: totalAtt ? a.att / totalAtt : 0, eff: a.att ? (a.k - a.e) / a.att : NaN, k: a.k }))
      .sort((a, b) => b.att - a.att);
    const so = r.so.n ? r.so.won / r.so.n : NaN, bp = r.bp.n ? r.bp.won / r.bp.n : NaN;
    // How much their side-out drops when the target passes instead of their average passer.
    const gain = target ? soFromPass(teamAvg) - soFromPass(target.shrunk) : 0;
    return { rot: i, so, bp, soN: r.so.n, bpN: r.bp.n, passers, target, targetGain: gain, attackers, primary: attackers[0] || null };
  });
  const soAll = rots.reduce((s, r) => s + (r.so * r.soN || 0), 0) / Math.max(1, rots.reduce((s, r) => s + r.soN, 0));
  const weakest = rots.filter((r) => r.soN >= 4).sort((a, b) => a.so - b.so)[0] || null;
  const servers = {};
  for (const r of rep.rots) for (const [num, s] of Object.entries(r.servers)) { const o = (servers[num] ||= { att: 0, ace: 0, err: 0 }); o.att += s.att; o.ace += s.ace; o.err += s.err; }
  const topServers = Object.entries(servers).map(([num, s]) => ({ num, name: name(num), ...s, aceRate: s.att ? s.ace / s.att : 0, errRate: s.att ? s.err / s.att : 0 }))
    .filter((s) => s.att >= 3).sort((a, b) => b.aceRate - a.aceRate);
  return { matches: rep.matches, teamPassAvg: teamAvg, soAll, league, rots, weakest, topServers };
}
