// Club dashboard: every team in the club on one page, for directors. Answers "which coaches are
// developing players?" during the season (skill trends from early to recent matches) instead of
// waiting for end-of-season seeds, and turns a team's progress into a page families can see.

import { getState, update, uid } from '../store.js';
import { esc, toast } from '../ui.js';

// ---- sample club --------------------------------------------------------------------------
const T = (id, age, level, coach, loc, startSeed, seed, early, recent) => ({ id, name: `${age} ${level}`, age, level, coach, loc, startSeed, seed, early, recent, demo: true });
// metrics: pass = serve-receive average (0–3), eff = hitting efficiency, srv = serve-in %, so = side-out %
const M = (pass, eff, srv, so) => ({ pass, eff, srv, so });

export const DEMO_CLUB = {
  v: 2,
  name: 'Sample Volleyball Club',
  division: 'Regional power league',
  teams: [
    T('c1', '18', 'Open', 'Coach Rivera', 'North', 6, 4, M(2.05, 0.21, 0.88, 0.57), M(2.18, 0.26, 0.91, 0.61)),
    T('c2', '17', 'Open', 'Coach Patel', 'North', 3, 3, M(2.15, 0.24, 0.90, 0.60), M(2.17, 0.25, 0.90, 0.60)),
    T('c3', '17', 'Regional', 'Coach Nguyen', 'South', 14, 9, M(1.72, 0.12, 0.83, 0.50), M(1.98, 0.19, 0.89, 0.56)),
    T('c4', '16', 'Open', 'Coach Brooks', 'South', 5, 8, M(2.02, 0.20, 0.89, 0.57), M(1.96, 0.17, 0.86, 0.54)),
    T('c5', '16', 'Regional', 'Coach Kim', 'East', 18, 18, M(1.60, 0.09, 0.80, 0.47), M(1.84, 0.15, 0.86, 0.53)),
    T('c6', '15', 'Open', 'Coach Ellis', 'North', 9, 6, M(1.85, 0.15, 0.85, 0.53), M(1.99, 0.19, 0.88, 0.56)),
    T('c7', '15', 'Regional', 'Coach Lopez', 'East', 12, 13, M(1.70, 0.11, 0.84, 0.50), M(1.80, 0.14, 0.86, 0.52)),
    T('c8', '14', 'Open', 'Coach Chen', 'South', 7, 5, M(1.66, 0.10, 0.82, 0.49), M(1.88, 0.16, 0.87, 0.54)),
    T('c9', '14', 'Regional', 'Coach Adams', 'North', 20, 21, M(1.50, 0.06, 0.78, 0.45), M(1.53, 0.07, 0.79, 0.45)),
    T('c10', '13', 'Open', 'Coach Morgan', 'East', 10, 7, M(1.45, 0.05, 0.76, 0.44), M(1.70, 0.11, 0.83, 0.50)),
    T('c11', '13', 'Regional', 'Coach Diaz', 'South', 16, 16, M(1.38, 0.03, 0.74, 0.42), M(1.58, 0.08, 0.80, 0.47)),
    T('c12', '12', 'Regional', 'Coach Okafor', 'East', 11, 12, M(1.30, 0.02, 0.72, 0.41), M(1.33, 0.02, 0.73, 0.41)),
  ],
};

// ---- development score ----------------------------------------------------------------------
// Each skill's change is put on a common scale (one "step" = a meaningful in-season gain), then
// averaged. 0 = no change; +1 = one solid step better across the board.
const STEP = { pass: 0.15, eff: 0.04, srv: 0.04, so: 0.04 };
const SKILLS = [
  ['pass', 'Passing', (v) => v.toFixed(2), 'serve-receive average (0–3)'],
  ['eff', 'Hitting', (v) => (v < 0 ? '−' : '') + Math.abs(v).toFixed(3).replace(/^0/, ''), 'hitting efficiency'],
  ['srv', 'Serving', (v) => Math.round(v * 100) + '%', 'serves in'],
  ['so', 'Side-out', (v) => Math.round(v * 100) + '%', 'side-out rate'],
];
export function devScore(t) {
  const d = SKILLS.map(([k]) => (t.recent[k] - t.early[k]) / STEP[k]);
  return d.reduce((a, b) => a + b, 0) / d.length;
}
const seedMove = (t) => (Number(t.startSeed) || 0) - (Number(t.seed) || 0); // + = moved up

function verdict(t) {
  const d = devScore(t), m = seedMove(t);
  if (d >= 0.8 && m <= 0) return { cls: 'good', text: 'Ahead of its seed' };
  if (d >= 0.8) return { cls: 'good', text: 'Developing well' };
  if (d < 0) return { cls: 'bad', text: 'Skills slipping' };
  if (d < 0.25 && m > 0) return { cls: 'warn', text: 'Winning, but skills flat' };
  if (d < 0.25) return { cls: 'bad', text: 'Flat. Check in' };
  return { cls: '', text: 'Steady progress' };
}

let loc = 'all', sortBy = 'dev';

function club() {
  const s = getState();
  // Untouched sample data follows the latest sample; anything a director edited is kept.
  if (!s.club || (s.club.v !== DEMO_CLUB.v && s.club.teams.every((t) => t.demo))) s.club = structuredClone(DEMO_CLUB);
  return s.club;
}

const arrow = (m) => (m > 0 ? `<span class="up">▲ ${m}</span>` : m < 0 ? `<span class="down">▼ ${-m}</span>` : '<span class="note">—</span>');
const devBar = (d) => {
  const w = Math.max(0, Math.min(100, 50 + d * 25));
  return `<span class="dev-bar" role="img" aria-label="Development ${d.toFixed(1)}"><i style="left:${Math.min(50, w)}%;width:${Math.abs(w - 50)}%" class="${d >= 0 ? 'pos' : 'neg'}"></i><b></b></span> <small>${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}</small>`;
};

export default {
  id: 'club',
  title: 'Club dashboard',
  lede: 'Every team, every coach, one page.',
  render(root) {
    const c = club();
    const locs = [...new Set(c.teams.map((t) => t.loc))].sort();
    let teams = c.teams.filter((t) => loc === 'all' || t.loc === loc);
    teams = teams.slice().sort(sortBy === 'dev' ? (a, b) => devScore(b) - devScore(a) : sortBy === 'seed' ? (a, b) => seedMove(b) - seedMove(a) : (a, b) => Number(b.age) - Number(a.age));
    const improving = teams.filter((t) => devScore(t) >= 0.25).length;
    const avgMove = teams.length ? teams.reduce((a, t) => a + seedMove(t), 0) / teams.length : 0;
    const hidden = teams.filter((t) => devScore(t) >= 0.8 && seedMove(t) <= 0);
    const flat = teams.filter((t) => devScore(t) < 0.25);
    const byLoc = locs.map((l) => { const ts = c.teams.filter((t) => t.loc === l); return { l, n: ts.length, dev: ts.reduce((a, t) => a + devScore(t), 0) / ts.length, move: ts.reduce((a, t) => a + seedMove(t), 0) }; });

    root.innerHTML = `
      <header class="page-head"><div><p class="eyebrow">${esc(c.name)}</p><h1>Club dashboard</h1></div>
        <div class="row">
          <label class="field"><span>Location</span><select data-on-change="loc"><option value="all">All locations</option>${locs.map((l) => `<option${l === loc ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
          <label class="field"><span>Sort by</span><select data-on-change="sort"><option value="dev"${sortBy === 'dev' ? ' selected' : ''}>Development</option><option value="seed"${sortBy === 'seed' ? ' selected' : ''}>Seed movement</option><option value="age"${sortBy === 'age' ? ' selected' : ''}>Age group</option></select></label>
        </div></header>

      <section class="club-kpis">
        <div class="panel"><span class="hs-label">Teams</span><span class="hs-num">${teams.length}</span><span class="note">${loc === 'all' ? `${locs.length} locations` : esc(loc)}</span></div>
        <div class="panel"><span class="hs-label">Improving in-season</span><span class="hs-num">${improving} of ${teams.length}</span><span class="note">skills up since early season</span></div>
        <div class="panel"><span class="hs-label">Avg seed movement</span><span class="hs-num">${avgMove >= 0 ? '+' : '−'}${Math.abs(avgMove).toFixed(1)}</span><span class="note">places, start of season to now</span></div>
        <div class="panel"><span class="hs-label">Need a check-in</span><span class="hs-num">${flat.length}</span><span class="note">skills flat or slipping</span></div>
      </section>

      ${hidden.length || flat.length ? `<section class="cards3">
        ${hidden.length ? `<article class="panel insight good"><h3>Better than their seed says</h3><p>${hidden.map((t) => `<b>${esc(t.name)}</b> (${esc(t.coach)})`).join(', ')}: skills are up clearly, but seeds haven't moved yet. These coaches are developing players. Results usually follow.</p></article>` : ''}
        ${flat.length ? `<article class="panel insight warn"><h3>Skills flat or slipping</h3><p>${flat.map((t) => `<b>${esc(t.name)}</b> (${esc(t.coach)})${devScore(t) < 0 ? ' <small>slipping</small>' : ''}`).join(', ')}. Worth watching a practice or pairing the coach with a mentor.</p></article>` : ''}
        ${loc === 'all' && byLoc.length > 1 ? `<article class="panel insight"><h3>By location</h3><p>${byLoc.map((x) => `<b>${esc(x.l)}</b>: development ${x.dev >= 0 ? '+' : '−'}${Math.abs(x.dev).toFixed(1)}, seeds ${x.move >= 0 ? '+' : '−'}${Math.abs(x.move)} total`).join('<br>')}</p></article>` : ''}
      </section>` : ''}

      <section class="panel">
        <div class="panel-head"><h2 class="panel-title">Teams</h2><button class="btn btn-sm" data-action="add-team">Add team</button></div>
        <div class="scroll-x"><table class="tbl club-tbl">
          <thead><tr><th>Team</th><th>Coach</th><th>Location</th><th class="num">Start seed</th><th class="num">Now</th><th class="num">Moved</th><th>Development</th><th>Read</th><th></th></tr></thead>
          <tbody>${teams.map((t) => { const v = verdict(t); return `<tr>
            <td><input class="cell-in name" value="${esc(t.name)}" data-on-change="tf" data-id="${t.id}" data-k="name" aria-label="Team name"></td>
            <td><input class="cell-in name" value="${esc(t.coach)}" data-on-change="tf" data-id="${t.id}" data-k="coach" aria-label="Coach"></td>
            <td><input class="cell-in xs" value="${esc(t.loc)}" data-on-change="tf" data-id="${t.id}" data-k="loc" aria-label="Location"></td>
            <td class="num"><input class="cell-in xs" type="number" min="1" value="${esc(t.startSeed)}" data-on-change="tf" data-id="${t.id}" data-k="startSeed" aria-label="Starting seed"></td>
            <td class="num"><input class="cell-in xs" type="number" min="1" value="${esc(t.seed)}" data-on-change="tf" data-id="${t.id}" data-k="seed" aria-label="Current seed"></td>
            <td class="num">${arrow(seedMove(t))}</td>
            <td title="${esc(SKILLS.map(([k, l, f]) => `${l}: ${f(t.early[k])} → ${f(t.recent[k])}`).join('\n'))}">${devBar(devScore(t))}</td>
            <td><span class="badge ${v.cls === 'good' ? 'ok' : v.cls === 'bad' ? 'bad' : ''}">${esc(v.text)}</span></td>
            <td><button class="btn btn-sm" data-action="family" data-id="${t.id}">Family summary</button></td>
          </tr>`; }).join('')}</tbody>
        </table></div>
        <p class="note"><b>Development</b> compares each team's first few matches with its most recent ones across passing, hitting, serving and side-out, on one scale: +1 is a solid step better across the board. Hover a bar to see each skill. It shows which coaches are building players weeks before tournament seeds catch up. ${c.teams.some((t) => t.demo) ? 'Sample club shown. With PointIQ, each team\'s numbers come from the stats its coach already keeps (SoloStats, Hudl, or the live tracker). Seeds, coaches and names are editable here.' : ''}</p>
      </section>`;
  },
  actions: {
    family: (el) => familySummary(club().teams.find((t) => t.id === el.dataset.id)),
    'add-team': () => {
      update(() => { club().teams.push({ id: uid('c'), name: 'New team', age: '', level: '', coach: 'Coach', loc: 'Main', startSeed: 10, seed: 10, early: M(1.7, 0.1, 0.82, 0.5), recent: M(1.7, 0.1, 0.82, 0.5) }); });
      toast('Team added. Fill in the row');
    },
    'print-family': () => window.print(),
  },
  changes: {
    loc: (el) => { loc = el.value; rerender(); },
    sort: (el) => { sortBy = el.value; rerender(); },
    tf: (el) => update(() => {
      const t = club().teams.find((x) => x.id === el.dataset.id);
      t.demo = false;
      t[el.dataset.k] = ['startSeed', 'seed'].includes(el.dataset.k) ? Math.max(1, Number(el.value) || 1) : el.value.trim();
    }),
  },
};

function seasonLabel() { const d = new Date(), y = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1; return `${y}–${String(y + 1).slice(2)}`; }

function rerender() { document.dispatchEvent(new Event('pointiq:rerender')); }

// A one-page "how this team grew" summary a director can send to families or show at tryouts.
function familySummary(t) {
  if (!t) return;
  const c = club();
  const lines = SKILLS.map(([k, label, f, what]) => {
    const a = t.early[k], b = t.recent[k], up = b - a > STEP[k] * 0.2, down = a - b > STEP[k] * 0.2;
    return `<li><b>${label}:</b> ${up ? 'improved' : down ? 'dipped' : 'held steady'} from ${f(a)} to <b>${f(b)}</b> <span class="note">${what}</span></li>`;
  }).join('');
  const m = seedMove(t);
  const dlg = document.getElementById('dialog');
  dlg.innerHTML = `<form method="dialog" class="dlg family">
    <div class="family-card">
      <p class="eyebrow">${esc(c.name)} · ${seasonLabel()} season</p>
      <h2>${esc(t.name)}: season progress</h2>
      <p>Coached by <b>${esc(t.coach)}</b>${t.loc ? ` · ${esc(t.loc)}` : ''}</p>
      <ul class="report-list">${lines}</ul>
      <p>${m > 0 ? `The team has climbed <b>${m} place${m === 1 ? '' : 's'}</b> in the ${esc(c.division)} standings this season, from seed ${esc(t.startSeed)} to ${esc(t.seed)}.` : m < 0 ? `Seed: ${esc(t.startSeed)} at the start of the season, ${esc(t.seed)} now.` : `The team has held seed ${esc(t.seed)} in the ${esc(c.division)}.`}</p>
      <p class="note">Measured from match stats: the team's first matches compared with its most recent ones.</p>
    </div>
    <div class="row no-print"><button class="btn btn-primary" type="button" data-action="print-family">Print or save as PDF</button><button class="btn" value="close">Close</button></div>
    <p class="note no-print">For families and tryouts: shows what the coaching actually changed, not just wins and losses.</p>
  </form>`;
  dlg.showModal();
}
