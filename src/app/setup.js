// "Set up my team": the first thing a coach does. Paste or type a roster (or start from a match
// file on the Import page) and PointIQ builds a starting lineup from the positions.

import { update, team, uid } from './store.js';
import { esc, toast } from './ui.js';

const EXAMPLE = `3 Maya Lin S
11 Jordan Ellis OH
12 Riley Chen MB
9 Casey Morgan OPP
7 Sam Okafor OH
15 Taylor Brooks MB
2 Alex Rivera L`;

// Normalise whatever a coach types for a position.
export function normPos(p = '') {
  const x = String(p).toUpperCase().replace(/[^A-Z/]/g, '');
  if (!x) return '';
  if (/^(DS|DEF)/.test(x)) return 'DS';
  if (/^(OH|OUT|LH|WS|W$)/.test(x)) return 'OH';
  if (/^(MB|MH|MID|M$)/.test(x)) return 'MB';
  if (/^(OPP|RS|RH|RIGHT|O$)/.test(x)) return 'OPP';
  if (/^(S|SET)/.test(x)) return 'S';
  if (/^(L|LIB)/.test(x)) return 'L';
  return '';
}

const POS_CODES = /^(S|OH|MB|MH|OPP|RS|RH|L|DS|LIB|OH\/DS|DS\/L|L\/DS)$/i;
const POS_WORDS = /^(setter|outside( hitter)?|middle( blocker| hitter)?|opposite( hitter)?|right[ -]side( hitter)?|libero|defensive specialist|ds\/l|l\/ds)$/i;

// One player per line: "11 Jordan Ellis OH", "Jordan Ellis, 11, OH", or tab-separated from a
// spreadsheet. Number and position can be in any column; whatever is left is the name.
export function parseRoster(text) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let parts = line.split(/\t|,|;/).map((s) => s.trim()).filter(Boolean);
    if (parts.length === 1) parts = line.split(/\s+/);
    if (parts.some((s) => /^(name|player|#|no\.?|number|pos|position)$/i.test(s))) continue; // header row
    let num = '', pos = '';
    const rest = [];
    for (const part of parts) {
      const n = part.replace(/^#/, '');
      if (!num && /^\d{1,3}$/.test(n)) { num = n; continue; }
      const ps = normPos(part);
      if (!pos && ps && (POS_CODES.test(part) || POS_WORDS.test(part))) { pos = ps; continue; }
      rest.push(part);
    }
    const name = (pos ? rest.filter((w) => !/^(hitter|blocker|specialist|side)$/i.test(w)) : rest).join(' ').trim();
    if (!name && !num) continue;
    out.push({ num, name: name || `Player ${num}`, pos: pos || 'OH' });
  }
  return out;
}

// A legal 5-1 serving order from positions: S, OH, MB, OPP, OH, MB (pairs opposite each other).
// Falls back to whoever is left so any roster of 6+ court players gets a lineup.
export function autoLineup(players) {
  const pool = players.filter((p) => p.pos !== 'L');
  const used = new Set();
  const take = (...pos) => { for (const ps of pos) { const p = pool.find((x) => x.pos === ps && !used.has(x.id)); if (p) { used.add(p.id); return p.id; } } return null; };
  const want = [['S'], ['OH'], ['MB'], ['OPP'], ['OH'], ['MB']];
  const order = want.map((w) => take(...w));
  for (let i = 0; i < 6; i++) if (!order[i]) order[i] = take('OH', 'OPP', 'MB', 'S', 'DS');
  const lib = players.find((p) => p.pos === 'L');
  const mbs = order.filter((id) => players.find((p) => p.id === id)?.pos === 'MB');
  return {
    order: order.every(Boolean) ? order : null,
    libero: lib ? { id: lib.id, replaces: mbs, servesFor: null } : { id: null, replaces: [], servesFor: null },
  };
}

// Swap the sample team for the coach's own (keeps opponents, settings and plan).
export function replaceSampleTeam(name, roster) {
  update(() => {
    const t = team();
    const players = roster.map((r) => ({ id: uid('p'), name: r.name, num: r.num, pos: r.pos, sets: 0 }));
    const { order, libero } = autoLineup(players);
    Object.assign(t, {
      name: name || t.name, short: (name || t.name).slice(0, 10).toUpperCase(), demo: false,
      players, order, libero, subs: [], history: [], observed: null, rallies: [], fitted: null,
      calibration: { so: 0, bp: 0 }, rotationSource: 'model',
    });
    t.baseline = { order: order.slice(), libero: structuredClone(libero), subs: [] };
  });
}

export function setupBanner() {
  const t = team();
  if (!t.demo) return '';
  return `<section class="panel setup-banner">
    <div><strong>You're looking at a sample team.</strong> Put in your own players to see your lineups, rotations and match odds.</div>
    <div class="row"><button class="btn btn-primary" data-action="open-setup">Set up my team</button><a class="btn" href="#data">Upload a Hudl / DataVolley file</a></div>
  </section>`;
}

export function openSetup() {
  const t = team();
  const dlg = document.getElementById('dialog');
  dlg.innerHTML = `<form method="dialog" class="dlg setup" id="setup-form">
    <h2>Set up your team</h2>
    <p class="note">Takes about a minute. You can add stats later, or upload a match file and PointIQ fills them in.</p>
    ${t.demo ? '' : '<div class="alert">This replaces your current roster and its stats. Use <b>Back up data</b> first if you want to keep them.</div>'}
    <label class="field"><span>Team name</span><input id="setup-name" value="${t.demo ? '' : esc(t.name)}" placeholder="e.g. Point Loma Women's Volleyball" required></label>
    <label class="field"><span>Your players: one per line, jersey number, name, position</span>
      <textarea id="setup-roster" rows="9" placeholder="${esc(EXAMPLE)}"></textarea></label>
    <p class="note">Paste straight from a spreadsheet or roster page. Positions: S, OH, MB, OPP, L, DS. You need at least 6 players who aren't liberos.</p>
    <div id="setup-preview" class="setup-preview"></div>
    <div class="row">
      <button class="btn btn-primary" type="submit">Build my lineup</button>
      <button class="btn" value="close" formnovalidate>Cancel</button>
    </div>
    <p class="note">Have a DataVolley (.dvw) file from Hudl / VolleyMetrics instead? <a href="#data" data-action="close-setup">Upload it</a> and PointIQ reads your roster, lineup and stats from it.</p>
  </form>`;
  dlg.showModal();
  const ta = dlg.querySelector('#setup-roster');
  const preview = dlg.querySelector('#setup-preview');
  const draw = () => {
    const r = parseRoster(ta.value);
    if (!r.length) { preview.innerHTML = ''; return; }
    preview.innerHTML = `<table class="tbl"><thead><tr><th>#</th><th>Name</th><th>Pos</th></tr></thead><tbody>${r.map((p) => `<tr><td>${esc(p.num)}</td><td>${esc(p.name)}</td><td>${p.pos}</td></tr>`).join('')}</tbody></table>
      <p class="note">${r.length} players read.${r.filter((p) => p.pos !== 'L').length < 6 ? ' <b>Add at least 6 non-libero players.</b>' : ''}</p>`;
  };
  ta.addEventListener('input', draw);
  dlg.querySelector('[data-action="close-setup"]').addEventListener('click', () => dlg.close());
  dlg.querySelector('#setup-form').addEventListener('submit', (ev) => {
    if (ev.submitter?.value === 'close') return;
    ev.preventDefault();
    const roster = parseRoster(ta.value);
    if (roster.filter((p) => p.pos !== 'L').length < 6) { toast('Add at least 6 players who aren\'t liberos', 'warn'); return; }
    replaceSampleTeam(dlg.querySelector('#setup-name').value.trim(), roster);
    dlg.close();
    location.hash = '#lineup';
    toast('Your lineup is ready. Change the serving order or libero below.');
  });
}

