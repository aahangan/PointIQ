// PointIQ for clubs: data model, growth maths, share links and sample data. No DOM in here.

export const DRILLS = [
  { id: 'srv', name: 'Serving', how: 'Ten serves each. Count the ones that land in.', made: 'serves in',
    home: 'Hit 20 serves against a wall from 15 feet, aiming for the same spot. Count how many hit it.' },
  { id: 'pas', name: 'Passing', how: 'Ten served balls each. Count passes the setter could reach without leaving the target.', made: 'passes on target',
    home: 'Toss a ball off a wall and pass it back 25 times in a row. Hold the platform still for a beat after each one.' },
  { id: 'atk', name: 'Attacking', how: 'Ten tossed or set balls each. Count swings that land in.', made: 'swings in',
    home: 'Practice the approach without a ball, 10 times, slow to fast. Finish every one balanced on two feet.' },
  { id: 'def', name: 'Defense', how: 'Ten driven balls each. Count digs a teammate could play.', made: 'playable digs',
    home: 'Start in a low base. Have someone roll balls left and right, and get two feet behind each one for 2 minutes.' },
];
export const CHECKS = ['Start', 'Midseason', 'End'];
export const DEFAULT_COLOR = '#2446c8';

export const uid = () => Math.random().toString(36).slice(2, 10);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const okColor = (c) => (/^#[0-9a-f]{6}$/i.test(c) ? c : DEFAULT_COLOR);
export function inkOn(hex) {
  const l = [1, 3, 5].map((i) => parseInt(okColor(hex).slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2] > 0.3 ? '#131a33' : '#ffffff';
}

const text = (v, max) => String(v ?? '').slice(0, max);
export const score = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(+v) ? null : Math.max(0, Math.min(10, Math.round(+v))));
export const touchIn = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(+v) || +v < 48 || +v > 160 ? null : Math.round(+v * 2) / 2);

export const emptyChecks = () => CHECKS.map(() => ({ date: '', scores: {} }));

// First and latest value a player has for one measure. `then` is null until there are two checks.
export function firstLast(team, pid, id) {
  const got = team.checks.map((c, i) => ({ i, v: c.scores[pid]?.[id] ?? null })).filter((x) => x.v !== null);
  if (!got.length) return { then: null, now: null, diff: null };
  const now = got[got.length - 1];
  if (got.length === 1) return { then: null, now: now.v, diff: null, at: now.i };
  return { then: got[0].v, now: now.v, diff: now.v - got[0].v, from: got[0].i, at: now.i };
}

// Team growth uses only players measured twice, so new players can't move the number.
export function teamGrowth(team) {
  const per = DRILLS.map((d) => {
    const xs = team.players.map((p) => firstLast(team, p.id, d.id)).filter((x) => x.diff !== null);
    const avg = (k) => (xs.length ? xs.reduce((s, x) => s + x[k], 0) / xs.length : null);
    return { id: d.id, n: xs.length, then: avg('then'), now: avg('now'), diff: avg('diff') };
  });
  const ok = per.filter((x) => x.n);
  const mean = (k) => (ok.length ? ok.reduce((s, x) => s + x[k], 0) / ok.length : null);
  return { per, then: mean('then'), now: mean('now'), diff: mean('diff') };
}

// A check counts as done when 70% of the roster has at least one score.
export function checkDone(team, i) {
  if (!team.players.length) return false;
  const n = team.players.filter((p) => DRILLS.some((d) => (team.checks[i].scores[p.id]?.[d.id] ?? null) !== null)).length;
  return n / team.players.length >= 0.7;
}

// "7 Maya L." / "Maya L., 7" / tab-separated spreadsheet rows. Extra columns are ignored.
export function parsePlayers(raw) {
  const out = [];
  for (const line of String(raw).split(/\r?\n/)) {
    const s = line.trim();
    if (!s || /^(#|no\.?|number|name|player)\b[\s,\t]*(name|player|number|pos.*)?$/i.test(s)) continue;
    let cells = s.split(/[\t,;]/).map((x) => x.trim()).filter(Boolean);
    let num = '';
    if (cells.length === 1) {
      const m = cells[0].match(/^#?(\d{1,2})[.)\s]+(.+)$/) || null;
      if (m) { num = m[1]; cells = [m[2]]; }
    } else {
      const i = cells.findIndex((c) => /^#?\d{1,2}$/.test(c));
      if (i >= 0) { num = cells[i].replace('#', ''); cells.splice(i, 1); }
    }
    if (cells[0]) out.push({ id: uid(), num, name: text(cells[0], 40), good: '', next: '', copied: false });
  }
  return out.slice(0, 40);
}

// Everything one family sees, and nothing about any other player.
export function reportData(club, team, p) {
  return {
    k: 'report', club: club.name, color: okColor(club.color), team: team.name, coach: team.coach, season: team.season,
    name: p.name, num: p.num, good: p.good, next: p.next, focus: p.focus || '', sample: !!club.sample,
    dates: team.checks.map((c) => c.date),
    s: Object.fromEntries([...DRILLS.map((d) => d.id), 'touch'].map((id) => [id, team.checks.map((c) => c.scores[p.id]?.[id] ?? null)])),
  };
}

// Links come from outside, so rebuild them field by field.
export function cleanReport(r) {
  if (!r || r.k !== 'report') return null;
  const row = (id, f) => CHECKS.map((_, i) => f(r.s?.[id]?.[i]));
  return {
    k: 'report', club: text(r.club, 60), color: okColor(r.color), team: text(r.team, 60), coach: text(r.coach, 60), season: text(r.season, 20),
    name: text(r.name, 40), num: text(r.num, 3), good: text(r.good, 600), next: text(r.next, 600),
    focus: DRILLS.some((d) => d.id === r.focus) ? r.focus : '', sample: !!r.sample,
    dates: CHECKS.map((_, i) => text(r.dates?.[i], 10)),
    s: { ...Object.fromEntries(DRILLS.map((d) => [d.id, row(d.id, score)])), touch: row('touch', touchIn) },
  };
}
export function cleanTeam(t) {
  if (!t || !Array.isArray(t.players)) return null;
  const id = (v) => (/^[a-z0-9]{1,16}$/i.test(v) ? v : uid());
  const players = t.players.slice(0, 40).map((p) => ({ id: id(p.id), num: text(p.num, 3), name: text(p.name, 40), good: text(p.good, 600), next: text(p.next, 600), focus: DRILLS.some((d) => d.id === p.focus) ? p.focus : '', copied: !!p.copied }));
  return {
    id: id(t.id), name: text(t.name, 60) || 'Team', coach: text(t.coach, 60), loc: text(t.loc, 40), season: text(t.season, 20), players,
    checks: CHECKS.map((_, i) => ({
      date: /^\d{4}-\d\d-\d\d$/.test(t.checks?.[i]?.date) ? t.checks[i].date : '',
      scores: Object.fromEntries(players.map((p) => {
        const x = t.checks?.[i]?.scores?.[p.id] || {};
        return [p.id, { ...Object.fromEntries(DRILLS.map((d) => [d.id, score(x[d.id])])), touch: touchIn(x.touch) }];
      })),
    })),
  };
}
export function cleanState(s) {
  if (!s || s.v !== 1 || !Array.isArray(s.teams)) return null;
  return { v: 1, club: { name: text(s.club?.name, 60) || 'My club', color: okColor(s.club?.color), sample: !!s.club?.sample }, teams: s.teams.map(cleanTeam).filter(Boolean) };
}

// Share links carry their data after the "#", which browsers never send to a server.
const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
export async function pack(obj) {
  const z = await through(new TextEncoder().encode(JSON.stringify(obj)), new CompressionStream('deflate-raw'));
  let s = ''; for (const b of z) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function unpack(str) {
  try {
    if (!str || str.length > 60000) return null;
    const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(new TextDecoder().decode(await through(Uint8Array.from(bin, (c) => c.charCodeAt(0)), new DecompressionStream('deflate-raw'))));
  } catch { return null; }
}

export function seasonNow(d = new Date()) {
  const y = d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}–${String(y + 1).slice(2)}`;
}
export const niceDate = (s) => (/^\d{4}-\d\d-\d\d$/.test(s) ? new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8)).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '');

// A made-up club from last season, so the first screen shows a finished year.
export function sampleClub() {
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const first = 'Maya Ava Jordan Riley Zoe Camila Priya Sofia Harper Nia Quinn Leila Emma Tessa Dani Kai Lucia Morgan Ella Rowan'.split(' ');
  const last = 'LRCMSTOBKNPWHDG';
  const T = [
    ['12 Blue', 'Dana Ruiz', 'North gym', 3.2, 2.3, 3], ['13 Blue', 'Chris Patel', 'North gym', 4.1, 1.6, 3], ['14 Blue', 'Sam Whitlock', 'North gym', 5.0, 1.9, 3],
    ['13 Gold', 'Jo Navarro', 'South gym', 3.8, 0, 3], ['15 Gold', 'Lee Abrams', 'South gym', 5.4, 1.2, 2], ['16 Gold', 'Terry Moss', 'South gym', 5.9, 0.9, 3],
  ];
  const teams = T.map(([name, coach, loc, base, gain, done], ti) => {
    const players = Array.from({ length: 10 }, (_, i) => ({ id: `t${ti}p${i}`, num: String(1 + ((i * 7 + ti * 3) % 29)), name: `${first[(i + ti * 3) % 20]} ${last[(i * 4 + ti) % 15]}.`, good: '', next: '', focus: '', copied: i < 6 && ti < 3 }));
    const checks = emptyChecks();
    ['2025-12-06', '2026-02-14', '2026-04-25'].forEach((date, c) => {
      if (c >= done) return;
      checks[c].date = date;
      players.forEach((p, i) => {
        const lift = base + gain * (c / 2);
        checks[c].scores[p.id] = Object.fromEntries(DRILLS.map((d, k) => [d.id, score(lift + (k === 1 ? -0.5 : 0.2) + ((i * 5 + k * 3) % 5 - 2) * 0.55 + (rnd() - 0.5) * 1.5)]));
        checks[c].scores[p.id].touch = 86 + ti * 4 + (i % 5) * 2 + c;
      });
    });
    return { id: `s${ti}`, name, coach, loc, season: '2025–26', players, checks };
  });
  teams[0].players[5].num = '1';
  const p = teams[0].players[0];
  Object.assign(p, { num: '7', good: 'Calls every ball now, early and loud. The rest of the back row has started doing it too.', next: 'Getting feet to the ball on short serves instead of reaching for it.', focus: 'pas' });
  [[4, 4, 5, 3, 88], [6, 5, 5, 5, 89], [8, 6, 7, 6, 90.5]].forEach((v, c) => { teams[0].checks[c].scores[p.id] = { srv: v[0], pas: v[1], atk: v[2], def: v[3], touch: v[4] }; });
  return { v: 1, club: { name: 'Bayside Volleyball', color: '#131a33', sample: true }, teams };
}
