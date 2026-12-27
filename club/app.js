import { DRILLS, STARTERS, CHECKS, uid, esc, score, touchIn, emptyChecks, firstLast, teamGrowth, isClear, clubSeason, noteSkills, checkDone, parsePlayers, reportData, cleanTeam, cleanState, pack, unpack, seasonNow, niceDate, sampleClub, okColor, inkOn, myBrand } from './core.js';
import { reportHTML, pips } from './report.js';
import { teamRow, signed } from './rows.js';

const KEY = 'pointiq.club.v1';
const $ = (id) => document.getElementById(id);
const main = $('main'), dlg = $('dlg');
let S = load(), drill = 'srv', loc = '', sort = 'growth', warned = false;
brand();

// An older saved sample had sent reports with no notes, so it is swapped for the current one. Real clubs are never touched.
const oldSample = (s) => s.club.sample && s.teams.some((t) => t.players.some((p) => p.copied && !p.good && !p.next));
function load() { try { const s = cleanState(JSON.parse(localStorage.getItem(KEY))); return s && !oldSample(s) ? s : sampleClub(); } catch { return sampleClub(); } }
// Someone who put their club's name on the sample report sees it here too.
function brand() { const b = myBrand(); if (b && S.club.sample) Object.assign(S.club, b); }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch { if (!warned) toast('This browser is blocking storage, so changes will be lost when you close the tab.'); warned = true; }
}
let tid;
function toast(m) { $('toast').textContent = m; clearTimeout(tid); tid = setTimeout(() => { $('toast').textContent = ''; }, 4000); }
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const teamOf = (id) => S.teams.find((t) => t.id === id);
const label = (p) => `${p.num ? `${esc(p.num)} ` : ''}${esc(p.name)}`;
const nextCheck = (t) => CHECKS.findIndex((_, i) => !checkDone(t, i));

/* ---------- screens ---------- */
function clubView() {
  const locs = [...new Set(S.teams.map((t) => t.loc).filter(Boolean))].sort();
  if (!locs.includes(loc)) loc = '';
  const list = S.teams.filter((t) => !loc || t.loc === loc).map((t) => ({ t, g: teamGrowth(t).diff }));
  list.sort(sort === 'name' ? (a, b) => a.t.name.localeCompare(b.t.name, 'en', { numeric: true }) : (a, b) => (b.g ?? -99) - (a.g ?? -99));
  const rated = list.filter((x) => x.g !== null), up = rated.filter((x) => x.g > 0 && isClear(x.t, x.g)).length;
  const flat = rated.filter((x) => !(x.g > 0 && isClear(x.t, x.g)));
  main.innerHTML = `<h1>${!list.length ? 'Add your first team' : !rated.length ? 'Growth shows here after a second skills check' : !up ? 'No clear gains yet' : `${up} of ${rated.length} ${rated.length === 1 ? 'team is' : 'teams are'} clearly improving`}</h1>
    <p class="sub">${rated.length ? 'Average number made out of ten, across four skills. “Clear” means the change is bigger than luck usually explains. Teams that start low have more room to grow.' : 'Each team runs three short skills checks a season.'}</p>
    <div class="tools">${locs.length > 1 ? `<select id="loc" aria-label="Location"><option value="">All locations</option>${locs.map((l) => `<option ${l === loc ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>` : ''}
      ${list.length > 1 ? `<select id="sort" aria-label="Sort teams"><option value="growth">Most improved first</option><option value="name" ${sort === 'name' ? 'selected' : ''}>By team name</option></select>` : ''}
      <button class="btn gap ${list.length ? '' : 'main'}" data-do="new">Add a team</button>${rated.length ? '<a class="btn main" href="#season">Season summary</a>' : ''}</div>
    <div>${list.map(({ t }) => teamRow(t, `#team/${t.id}`)).join('')}</div>
    ${flat.length ? `<section class="look"><h2>Where to look first</h2>${flat.map(({ t }) => lookAt(t)).join('')}</section>` : ''}
    ${rated.length ? `<section class="skills"><h2>What each team is getting better at</h2><p class="sub">Change per player since the first check. Orange is a clear gain. Gray is too close to call.</p>
    <div class="tbl"><table class="heat"><thead><tr><th>Team</th>${DRILLS.map((d) => `<th>${d.name}</th>`).join('')}</tr></thead><tbody>${rated.map(({ t }) => `<tr><td><a href="#team/${t.id}">${esc(t.name)}</a></td>${teamGrowth(t).per.map((x) => `<td><span class="${isClear(t, x.diff, [x.id]) ? (x.diff > 0 ? 'hot' : 'low') : ''}">${signed(x.diff)}</span></td>`).join('')}</tr>`).join('')}</tbody></table></div></section>` : ''}`;
}

// Points at a practice to watch. It never calls a coach good or bad: one flat number can't show that.
function lookAt(t) {
  const g = teamGrowth(t), x = g.per.filter((v) => v.n).sort((a, b) => a.now - b.now)[0], d = DRILLS.find((v) => v.id === x.id);
  return `<p><a href="#team/${t.id}">${esc(t.name)}</a> went from ${g.then.toFixed(1)} to ${g.now.toFixed(1)}, ${isClear(t, g.diff) ? 'a clear drop' : 'too small a change to call'}. ${d.name} is the lowest score now, at ${x.now.toFixed(1)}, so that’s a good practice to watch first.</p>`;
}

function seasonView() {
  const c = clubSeason(S.teams), season = S.teams[0]?.season || seasonNow();
  main.innerHTML = `<a class="back noprint" href="#">All teams</a><div class="tools noprint" style="margin-top:8px"><p class="sub" style="margin:0">One page for your board, your tryout table or a parent meeting. It names no players, teams or coaches.</p><button class="btn main gap" data-do="printpage">Print or save as PDF</button></div>
    <article class="season" style="--club:${S.club.color};--on:${inkOn(S.club.color)}"><header><div>${esc(S.club.name)} · ${esc(season)}</div>
    <h1>${c.n ? `${c.up} of ${c.n} players make more than they did at their first check` : 'This fills in after a second skills check'}</h1></header>
    <div class="s-body">${c.per.filter((x) => x.diff !== null).map((x) => { const d = DRILLS.find((v) => v.id === x.id), lo = Math.min(x.then, x.now); return `<div class="s-row"><div><b>${d.name}</b><small>${d.made}</small></div><div class="track"><i style="left:0;width:${lo * 10}%"></i><i class="${x.diff >= 0 ? 'g' : 'd'}" style="left:${lo * 10}%;width:${Math.abs(x.diff) * 10}%"></i></div><div class="s-num">${x.then.toFixed(1)} to <b>${x.now.toFixed(1)}</b></div></div>`; }).join('')}
    <footer>${S.teams.length} ${S.teams.length === 1 ? 'team' : 'teams'}. Scores are out of ten. Each player gets ten tries at each skill, up to three times a season. Averages use players checked at least twice. If nothing had really changed, about half of players would still score higher by luck. Some improvement comes with age and time, not coaching alone.${S.club.sample ? ' <b>Made-up club.</b>' : ''}</footer></div></article>`;
}

function teamView(t) {
  const g = teamGrowth(t), nx = nextCheck(t);
  const best = g.per.filter((x) => x.n).sort((a, b) => b.diff - a.diff);
  const nm = (id) => DRILLS.find((d) => d.id === id).name;
  const h = g.diff === null ? (checkDone(t, 0) ? 'Starting point is in' : 'Ready for the first skills check')
    : best[0].diff > 0 && isClear(t, best[0].diff, [best[0].id]) ? `${nm(best[0].id)} improved most, by ${best[0].diff.toFixed(1)} per player` : 'No clear growth yet';
  const cell = (p, id) => { const x = firstLast(t, p.id, id); return x.now === null ? '–' : `${x.now}${x.diff ? `<span class="${x.diff > 0 ? 'up' : 'dn'}">${signed(x.diff, id === 'touch' && x.diff % 1 ? 1 : 0)}</span>` : ''}`; };
  main.innerHTML = `<a class="back" href="#">All teams</a><h1>${esc(t.name)}: ${h}</h1>
    <p class="sub">${[t.coach && `Coach ${t.coach}`, t.loc, t.season, `${t.players.length} players`].filter(Boolean).map(esc).join(', ')}</p>
    <div class="stage">${CHECKS.map((c, i) => `<a href="#check/${t.id}/${i}" class="${i === nx ? 'due' : ''}"><b>${c} check</b><span>${checkDone(t, i) ? `Done${t.checks[i].date ? ` ${niceDate(t.checks[i].date)}` : ''}` : i === nx ? 'Up next' : 'Not yet'}</span></a>`).join('')}</div>
    <div class="tbl"><table><thead><tr><th>Player</th>${DRILLS.map((d) => `<th>${d.name}</th>`).join('')}<th>Touch (in)</th><th>Report</th></tr></thead><tbody>
    ${t.players.map((p) => `<tr><td><a href="#player/${t.id}/${p.id}">${label(p)}</a></td>${DRILLS.map((d) => `<td>${cell(p, d.id)}</td>`).join('')}<td>${cell(p, 'touch')}</td><td>${p.copied ? 'Sent' : p.good || p.next ? 'Written' : 'Needs a note'}</td></tr>`).join('')}</tbody></table></div>
    <div class="tools" style="margin-top:22px"><button class="btn main" data-do="send" data-t="${t.id}">Copy link for my director</button><button class="btn" data-do="printall" data-t="${t.id}">Print all reports</button><button class="btn" data-do="edit" data-t="${t.id}">Edit team</button></div>`;
}

function checkView(t, i) {
  const c = t.checks[i], d = DRILLS.find((x) => x.id === drill);
  if (!c.date) c.date = '';
  main.innerHTML = `<a class="back" href="#team/${t.id}">${esc(t.name)}</a><h1>${CHECKS[i]} skills check</h1>
    <div class="tools" style="margin-top:14px"><label for="cdate"><b>Date</b></label><input type="date" id="cdate" value="${c.date || today()}"></div>
    <div class="seg" role="group" aria-label="Skill">${[...DRILLS, { id: 'touch', name: 'Touch' }].map((x) => `<button data-do="drill" data-d="${x.id}" aria-pressed="${x.id === drill}">${x.name}</button>`).join('')}</div>
    <p class="how">${d ? `${d.how} Tap the number made. For zero, tap the first dot twice. Leave absent players blank.` : 'Approach touch in inches, best of three. This one is optional.'}</p>
    ${t.players.map((p) => { const v = c.scores[p.id]?.[drill] ?? null; return d
      ? `<div class="try" data-p="${p.id}"><b>${label(p)}</b><div class="slide">${pips(null, v ?? 0)}<input type="range" min="0" max="10" step="1" value="${v ?? 0}" aria-label="${esc(p.name)}, ${d.name}"></div><output>${v ?? '–'}</output><button class="x" data-do="clear" aria-label="Clear ${esc(p.name)}">×</button></div>`
      : `<div class="try t" data-p="${p.id}"><b>${label(p)}</b><input type="number" inputmode="decimal" min="48" max="160" step="0.5" value="${v ?? ''}" aria-label="${esc(p.name)}, approach touch in inches"></div>`; }).join('')}
    <div class="tools" style="margin-top:22px">${drill === 'touch' ? '' : `<button class="btn main" data-do="nextdrill">Next: ${[...DRILLS.map((x) => x.name), 'Touch'][DRILLS.indexOf(d) + 1]}</button>`}<a class="btn ${drill === 'touch' ? 'main' : ''}" href="#team/${t.id}">Finish check</a></div>`;
  const put = (pid, v) => { (c.scores[pid] ||= {})[drill] = v; if (!c.date) c.date = $('cdate').value || today(); t.players.find((p) => p.id === pid).copied = false; save(); };
  $('cdate').onchange = (e) => { c.date = e.target.value; save(); };
  main.querySelectorAll('.try').forEach((row) => {
    const inp = row.querySelector('input'), pid = row.dataset.p;
    if (!d) { inp.onchange = () => { const v = touchIn(inp.value); if (inp.value && v === null) { toast('Enter a touch between 48 and 160 inches.'); inp.value = ''; } put(pid, v); }; return; }
    const show = (v) => { row.querySelector('.pips').outerHTML = pips(null, v ?? 0); row.querySelector('output').textContent = v ?? '–'; };
    // Read the finger position directly: a slider sitting at 0 fires no event when 0 is tapped.
    const at = (e) => { const r = inp.getBoundingClientRect(); return score(Math.max(0, Math.min(10, Math.ceil(((e.clientX - r.left) / r.width) * 10 - 0.02)))); };
    inp.oninput = () => { const v = score(inp.value); put(pid, v); show(v); };
    let was = null;
    inp.onpointerdown = () => { was = c.scores[pid]?.[drill] ?? null; };
    inp.onclick = (e) => { if (!e.detail) return; let v = at(e); if (v === 1 && was === 1) v = 0; inp.value = v; put(pid, v); show(v); };
    row.querySelector('.x').onclick = () => { inp.value = 0; put(pid, null); show(null); };
  });
}

function playerView(t, p) {
  const i = t.players.indexOf(p), nx = t.players[i + 1], sk = noteSkills(t, p.id), phone = !!navigator.share && matchMedia('(pointer:coarse)').matches;
  const chips = (k) => (sk[k].length ? `<div class="chips" role="group" aria-label="Ideas">${sk[k].flatMap((id) => STARTERS[id][k].map((s) => `<button type="button" class="chip" data-do="idea" data-k="${k}" data-s="${id}">${s}</button>`)).join('')}</div>` : '');
  const F = [['good', 'What’s going well', 'One specific thing you saw. “Calls every ball now” beats “great attitude.”'], ['next', 'Working on next', 'One thing to focus on before the next check.']];
  main.innerHTML = `<a class="back" href="#team/${t.id}">${esc(t.name)}</a><div class="two"><div><h1>${esc(p.name)}</h1><p class="sub">Write your own two sentences, or tap one that’s true and edit it. Ideas come from this player’s scores.</p>
    ${F.map(([k, l, h]) => `<label class="field" for="f-${k}">${l}<small>${h}</small><textarea id="f-${k}" rows="3" maxlength="600">${esc(p[k])}</textarea></label>${chips(k)}`).join('')}
    <label class="field" for="f-focus">Add a drill to try at home<select id="f-focus"><option value="">No drill</option>${DRILLS.map((d) => `<option value="${d.id}" ${p.focus === d.id ? 'selected' : ''}>${d.name}</option>`).join('')}</select></label>
    <div class="tools"><button class="btn main" data-do="share">${phone ? 'Send to family' : 'Copy family link'}</button><button class="btn" data-do="print">Print</button>${nx ? `<a class="btn" href="#player/${t.id}/${nx.id}">Next: ${esc(nx.name)}</a>` : ''}</div>
    <p class="sub">The link holds this player’s report only. Anyone who has it can open it, and a sent link doesn’t update, so copy a new one after each check.</p></div><div id="prev"></div></div>`;
  const draw = () => { $('prev').innerHTML = reportHTML(reportData(S.club, t, p)); };
  ['good', 'next', 'focus'].forEach((k) => { $(`f-${k}`).oninput = (e) => { p[k] = e.target.value; p.copied = false; save(); draw(); }; });
  draw();
  acts.idea = (b) => {
    const k = b.dataset.k, f = $(`f-${k}`);
    f.value = [f.value.trim(), b.textContent].filter(Boolean).join(' ').slice(0, 600); b.disabled = true;
    if (k === 'next' && !p.focus) { $('f-focus').value = p.focus = b.dataset.s; }
    f.dispatchEvent(new Event('input'));
  };
  acts.share = async () => {
    const url = `${base()}report.html#${await pack(reportData(S.club, t, p))}`;
    if (phone) { try { await navigator.share({ text: `${p.name.split(' ')[0]}’s progress report from ${S.club.name}`, url }); p.copied = true; save(); return; } catch (e) { if (e.name === 'AbortError') return; } }
    if (await copy(url, `${p.name}’s link is copied. Paste it into a text or email.`)) { p.copied = true; save(); }
  };
  acts.print = () => printReports([reportData(S.club, t, p)]);
}

/* ---------- actions ---------- */
const base = () => location.href.split('#')[0].replace(/[^/]*$/, '');
async function copy(url, done) {
  try { await navigator.clipboard.writeText(url); toast(done); }
  catch { open(`<h2>Copy this link</h2><textarea id="lnk" rows="5" readonly aria-label="Link">${esc(url)}</textarea><div class="tools" style="margin-top:14px"><button class="btn main" data-do="close">Done</button></div>`); $('lnk').select(); }
  return true;
}
function printReports(list) {
  const box = document.createElement('div'); box.innerHTML = list.map((r) => reportHTML(r)).join('');
  $('top').hidden = main.hidden = true; document.body.append(box);
  const done = () => { box.remove(); $('top').hidden = main.hidden = false; };
  addEventListener('afterprint', done, { once: true }); print();
}
function open(html) { dlg.innerHTML = html; if (!dlg.open) dlg.showModal(); }

function teamForm(t) {
  const first = S.club.sample && !t;
  open(`<form id="tf"><h2>${t ? 'Edit team' : first ? 'Start with your team' : 'Add a team'}</h2>${first ? '<p>This replaces the sample club.</p>' : ''}
    ${first ? `<label class="field" for="n-club">Club name<input id="n-club" maxlength="60" required value="${esc(myBrand()?.name)}"></label>` : ''}
    <label class="field" for="n-name">Team name<input id="n-name" maxlength="60" required placeholder="14 Blue" value="${esc(t?.name)}"></label>
    <label class="field" for="n-coach">Coach<input id="n-coach" maxlength="60" value="${esc(t?.coach)}"></label>
    <label class="field" for="n-loc">Location <small>Only if your club has more than one.</small><input id="n-loc" maxlength="40" value="${esc(t?.loc)}"></label>
    <label class="field" for="n-ros">${t ? 'Add players' : 'Players'}<small>One per line, with or without a jersey number. Pasting from a spreadsheet works. First name and last initial is enough.</small><textarea id="n-ros" rows="6" placeholder="7 Maya L.&#10;12 Jordan K."></textarea></label>
    ${t ? `<div class="field">Current players<small>Uncheck anyone who has left. Their scores are deleted.</small>${t.players.map((p) => `<label class="row" style="font-weight:400;min-height:36px"><input type="checkbox" name="keep" value="${p.id}" checked>${label(p)}</label>`).join('')}</div>` : ''}
    <p class="err" id="n-err"></p><div class="tools"><button class="btn main">${t ? 'Save' : 'Create team'}</button><button type="button" class="btn" data-do="close">Cancel</button>${t ? `<button type="button" class="btn del gap" data-do="deltask">Delete team</button>` : ''}</div></form>`);
  acts.deltask = () => { open(`<h2>Delete ${esc(t.name)}?</h2><p>Its players, scores and notes are removed from this browser. This can’t be undone.</p><div class="tools"><button class="btn del" data-do="delyes">Delete team</button><button class="btn" data-do="close">Keep it</button></div>`); };
  acts.delyes = () => { S.teams = S.teams.filter((x) => x !== t); save(); dlg.close(); location.hash = ''; render(); };
  $('tf').onsubmit = (e) => {
    e.preventDefault();
    const add = parsePlayers($('n-ros').value), v = (id) => $(id).value.trim();
    const keep = t ? new Set([...dlg.querySelectorAll('[name=keep]:checked')].map((x) => x.value)) : null;
    if (!add.length && !(keep && keep.size)) { $('n-err').textContent = 'Add at least one player.'; return; }
    if (first) S = { v: 1, club: { name: v('n-club'), color: S.club.color, sample: false }, teams: [] };
    const team = t || { id: uid(), season: seasonNow(), players: [], checks: emptyChecks() };
    Object.assign(team, { name: v('n-name'), coach: v('n-coach'), loc: v('n-loc') });
    if (t) { const gone = t.players.filter((p) => !keep.has(p.id)); gone.forEach((p) => t.checks.forEach((c) => delete c.scores[p.id])); }
    team.players = [...team.players.filter((p) => !keep || keep.has(p.id)), ...add].slice(0, 40);
    if (!t) S.teams.push(team);
    save(); dlg.close(); location.hash = `#team/${team.id}`; render();
  };
}

function clubForm() {
  open(`<form id="cf"><h2>Club settings</h2><label class="field" for="c-name">Club name<input id="c-name" maxlength="60" required value="${esc(S.club.name)}"></label>
    <label class="field" for="c-col">Club color<small>Used at the top of every family report.</small><input type="color" id="c-col" value="${S.club.color}"></label>
    <div class="tools"><button class="btn main">Save</button><button type="button" class="btn" data-do="close">Cancel</button></div>
    <p class="field" style="margin-top:20px">Backup<small>Everything is saved in this browser only. Clearing its data erases your teams, so download a backup after each check.</small></p>
    <div class="tools"><button type="button" class="btn" data-do="backup">Download backup</button><button type="button" class="btn" data-do="restore">Restore from file</button></div><input type="file" id="c-file" accept=".json" hidden></form>`);
  $('cf').onsubmit = (e) => { e.preventDefault(); S.club.name = $('c-name').value.trim() || S.club.name; S.club.color = okColor($('c-col').value); save(); dlg.close(); render(); };
  $('c-file').onchange = async (e) => {
    let s = null; try { s = cleanState(JSON.parse(await e.target.files[0].text())); } catch { /* reported below */ }
    if (!s) { toast('That file isn’t a PointIQ backup.'); return; }
    open(`<h2>Restore ${esc(s.club.name)}?</h2><p>This replaces everything now in this browser with ${s.teams.length} ${s.teams.length === 1 ? 'team' : 'teams'} from the file.</p><div class="tools"><button class="btn main" data-do="resyes">Restore</button><button class="btn" data-do="close">Cancel</button></div>`);
    acts.resyes = () => { S = s; save(); dlg.close(); location.hash = ''; render(); };
  };
}

async function importLink(str) {
  history.replaceState(null, '', '#');
  render();
  const d = await unpack(str), t = d?.k === 'team' ? cleanTeam(d.team) : null;
  if (!t) { toast('That team link is incomplete. Ask the coach to copy it again.'); return; }
  const old = teamOf(t.id);
  open(`<h2>${old ? 'Update' : 'Add'} ${esc(t.name)}?</h2><p>${esc([t.coach && `Coach ${t.coach}`, `${t.players.length} players`, `${CHECKS.filter((_, i) => checkDone(t, i)).length} of 3 checks in`].filter(Boolean).join(', '))}.${old ? ' This replaces your copy of the team.' : S.club.sample ? ' This replaces the sample club.' : ''}</p><div class="tools"><button class="btn main" data-do="impyes">${old ? 'Update' : 'Add'} team</button><button class="btn" data-do="close">Cancel</button></div>`);
  acts.impyes = () => {
    if (S.club.sample) S = { v: 1, club: { name: String(d.club || 'My club').slice(0, 60), color: okColor(d.color), sample: false }, teams: [] };
    if (old && S.teams.includes(old)) S.teams[S.teams.indexOf(old)] = t; else S.teams.push(t);
    save(); dlg.close(); render(); toast(`${t.name} is on your club page.`);
  };
}

const acts = {
  new: () => teamForm(), close: () => dlg.close(), club: clubForm,
  edit: (b) => teamForm(teamOf(b.dataset.t)),
  drill: (b) => { drill = b.dataset.d; render(); },
  nextdrill: () => { const ids = [...DRILLS.map((d) => d.id), 'touch']; drill = ids[ids.indexOf(drill) + 1]; render(); scrollTo(0, 0); },
  send: async (b) => { const t = teamOf(b.dataset.t); await copy(`${base()}app.html#import=${await pack({ k: 'team', club: S.club.name, color: S.club.color, team: t })}`, 'Team link copied. It includes every player’s scores, so send it only to your director.'); },
  printall: (b) => { const t = teamOf(b.dataset.t); printReports(t.players.map((p) => reportData(S.club, t, p))); },
  backup: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(S)], { type: 'application/json' })); a.download = `pointiq-backup-${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); },
  printpage: () => print(),
  restore: () => $('c-file').click(),
};
document.addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (b) acts[b.dataset.do]?.(b); });

/* ---------- routing ---------- */
function render() {
  const [view, a, b] = location.hash.slice(1).split('/');
  $('top').innerHTML = `<div class="bar"><div class="wrap"><a class="logo" href="./">PointIQ</a><span class="club">${esc(S.club.name)}</span><button data-do="club">Club settings</button></div></div>
    ${S.club.sample ? '<div class="note"><div class="wrap"><span><b>This is a made-up club.</b> Click anything.</span><button class="btn" data-do="new">Start with my team</button></div></div>' : ''}`;
  const t = teamOf(a), p = t?.players.find((x) => x.id === b);
  if (view === 'team' && t) teamView(t);
  else if (view === 'check' && t && CHECKS[+b]) checkView(t, +b);
  else if (view === 'player' && p) playerView(t, p);
  else if (view === 'season' && S.teams.length) seasonView();
  else clubView();
}
$('main').addEventListener('change', (e) => { if (e.target.id === 'loc') { loc = e.target.value; render(); } if (e.target.id === 'sort') { sort = e.target.value; render(); } });
function route() {
  if (dlg.open) dlg.close();
  const h = location.hash;
  if (h.startsWith('#import=')) { importLink(h.slice(8)); return; }
  if (h.startsWith('#check/')) drill = 'srv';
  render(); scrollTo(0, 0);
  if (h === '#new') { history.replaceState(null, '', '#'); teamForm(); }
}
addEventListener('hashchange', route);
route();
