import { getState, update, subscribe, team, can, resetDemo, replaceState, adoptState } from './store.js';
import { planByKey, minPlanFor, FEATURE_LABEL } from '../engine/plans.js';
import { esc, lockPanel, toast } from './ui.js';
import { cloud, detect, refreshMe, loadTeam, login, signup, onSync, currentOrg, api } from './cloud.js';
import overview from './views/overview.js';
import scout from './views/scout.js';
import lineup from './views/lineup.js';
import match from './views/match.js';
import bench from './views/bench.js';
import live from './views/live.js';
import reports from './views/reports.js';
import practice from './views/practice.js';
import roster from './views/roster.js';
import data from './views/data.js';
import seasons from './views/seasons.js';
import model from './views/model.js';
import recruit from './views/recruit.js';
import plans from './views/plans.js';
import account, { namedFresh } from './views/account.js';
import club from './views/club.js';
import { helpButton, openHelp } from './onboard.js';
import { setupBanner, openSetup } from './setup.js';

const VIEWS = [overview, scout, lineup, match, bench, live, reports, practice, roster, data, seasons, model, club, recruit, plans, account];
const GROUPS = [
  ['Match day', ['overview', 'scout', 'lineup', 'match', 'bench', 'live']],
  ['Get better', ['reports', 'practice']],
  ['Team data', ['roster', 'data', 'seasons', 'model']],
  ['Club directors', ['club']],
  ['Recruiting', ['recruit']],
  ['Account', ['plans', 'account', 'hq']],
];
const byId = Object.fromEntries(VIEWS.map((v) => [v.id, v]));
let current = 'overview';
let ready = false;
let pendingInvite = null;
let authMode = 'signup';

const SYNC_LABEL = { saving: 'Saving…', saved: 'All changes saved', offline: 'Offline — will retry', conflict: 'Updated from your staff' };

// The founder's screen comes from a separate add-on, so load it only where it is installed.
let addonAsked = false;
function loadAddon() {
  if (addonAsked || !cloud.addon || !cloud.me?.user?.admin) return;
  addonAsked = true;
  import('./views/hq.js').then((m) => { byId.hq = m.default; if (location.hash === '#hq') route(); else render(); }, (e) => console.warn('Add-on screen not loaded', e));
}

function nav() {
  const s = getState();
  const org = cloud.enabled && cloud.me ? currentOrg() : null;
  const planName = org ? org.plan_name : planByKey(s.plan).name;
  loadAddon();
  const visible = (id) => !!byId[id] && (id !== 'hq' || !!cloud.me?.user?.admin); // founder only, and only with the add-on
  const links = GROUPS.map(([g, ids]) => `<div class="nav-group"><div class="nav-label">${g}</div>${ids.filter(visible).map((id) => {
    const v = byId[id];
    const locked = v.feature && !can(v.feature);
    return `<a href="#${id}" class="nav-link${current === id ? ' active' : ''}" ${current === id ? 'aria-current="page"' : ''}>${esc(v.title)}${locked ? '<span class="nav-lock" title="Upgrade to unlock">PRO</span>' : ''}</a>`;
  }).join('')}</div>`).join('') + (cloud.enabled ? '' : '<div class="nav-group"><div class="nav-label">For clubs</div><a href="club/report.html" class="nav-link">Parent reports</a></div>');
  const t = team();
  const trial = org && org.status === 'trialing' && !org.interval ? Math.max(0, Math.ceil((org.period_end * 1000 - Date.now()) / 86400000)) : null;
  document.getElementById('rail').innerHTML = `
    <a class="brand" href="#overview" aria-label="PointIQ home"><span class="brand-mark" aria-hidden="true"></span><span class="brand-word">Point<b>IQ</b></span></a>
    <div class="team-pill"><span class="team-dot" aria-hidden="true"></span><div><div class="team-name">${esc(org ? org.teams.find((x) => x.id === cloud.teamId)?.name || t.name : t.name)}</div><div class="team-sub">${org ? esc(org.name) : t.demo ? 'Demo data' : 'Your team'} · <a href="#plans" class="plan-chip">${esc(planName)}</a></div></div></div>
    ${trial != null ? `<a class="trial-pill" href="#plans">${trial} day${trial === 1 ? '' : 's'} left in trial · Choose plan</a>` : ''}
    <nav aria-label="Main">${links}</nav>
    <div class="rail-foot">
      ${org ? `<span class="sync sync-${cloud.status}">${SYNC_LABEL[cloud.status] || 'Synced to cloud'}</span>` : ''}
      <button class="btn btn-ghost btn-sm" data-action="export-backup">Back up data</button>
      ${org ? '' : `<label class="btn btn-ghost btn-sm">Restore<input type="file" accept=".json" data-on-change="restore-backup" hidden></label>
      <button class="btn btn-ghost btn-sm" data-action="reset-demo">Reset demo</button>`}
    </div>`;
}

function authScreen() {
  document.getElementById('rail').innerHTML = `<a class="brand" href="/" aria-label="PointIQ home"><span class="brand-mark" aria-hidden="true"></span><span class="brand-word">Point<b>IQ</b></span></a>`;
  const up = authMode === 'signup';
  document.getElementById('main').innerHTML = `
    <section class="auth">
      <div class="auth-card panel">
        <h1>${pendingInvite ? 'Join your staff on PointIQ' : up ? 'Start your free trial' : 'Welcome back'}</h1>
        <p class="lede">${pendingInvite ? 'Create an account or sign in to accept the invite.' : up ? `${cloud.trialDays} days of the full Program plan. No card needed.` : 'Sign in to your team.'}</p>
        <div class="seg" role="tablist"><button class="seg-btn${up ? ' on' : ''}" data-action="auth-mode" data-m="signup">Create account</button><button class="seg-btn${up ? '' : ' on'}" data-action="auth-mode" data-m="login">Sign in</button></div>
        <form id="auth-form" class="auth-form">
          ${up ? `<label class="field"><span>Your name</span><input id="a-name" autocomplete="name" required></label>` : ''}
          <label class="field"><span>Email</span><input id="a-email" type="email" autocomplete="email" required></label>
          <label class="field"><span>Password</span><input id="a-pass" type="password" autocomplete="${up ? 'new-password' : 'current-password'}" minlength="8" required></label>
          ${up && !pendingInvite ? `<label class="field"><span>Program or team name</span><input id="a-org" placeholder="Westview High Volleyball" required></label>
          <label class="field"><span>What are you running?</span><select id="a-kind"><option value="team">A high school or club team</option><option value="college">A college program</option><option value="club">A club organization (many teams)</option></select></label>` : ''}
          <button class="btn btn-primary btn-lg" type="submit">${up ? (pendingInvite ? 'Create account and join' : 'Start free trial') : 'Sign in'}</button>
          <p class="auth-err" id="auth-err" role="alert"></p>
        </form>
        <p class="note">Just looking? <a href="index.html?demo">Open the offline demo</a>.</p>
      </div>
    </section>`;
  document.getElementById('auth-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const err = document.getElementById('auth-err');
    const btn = ev.target.querySelector('button[type=submit]');
    btn.disabled = true; err.textContent = '';
    const v = (id) => document.getElementById(id)?.value.trim() || '';
    try {
      if (up) await signup({ name: v('a-name'), email: v('a-email'), password: document.getElementById('a-pass').value, org_name: v('a-org'), kind: v('a-kind') || 'team', invite: pendingInvite || undefined });
      else {
        await login(v('a-email'), document.getElementById('a-pass').value);
        if (pendingInvite) { await api('/api/invites/accept', { method: 'POST', body: { token: pendingInvite } }); await refreshMe(); }
      }
      pendingInvite = null;
      await openTeam();
      location.hash = up ? '#overview' : location.hash || '#overview';
      route();
      if (up) toast('Welcome to PointIQ. This is a sample team — replace it with yours on the Roster and Import pages.');
    } catch (e) { err.textContent = e.message; btn.disabled = false; }
  });
}

async function openTeam() {
  const state = await loadTeam();
  if (state) adoptState(state);
  else adoptState(namedFresh(), { persist: true }); // brand-new team: start from the sample so the product isn't empty
}

function render() {
  if (!ready) return;
  if (cloud.enabled && !cloud.me) return authScreen();
  const v = byId[current] || overview;
  nav();
  const main = document.getElementById('main');
  document.title = 'PointIQ';
  if (v.feature && !can(v.feature)) {
    const plan = minPlanFor(v.feature);
    main.innerHTML = `<header class="page-head"><h1>${esc(v.title)}</h1><p class="lede">${esc(v.lede || '')}</p></header>${lockPanel(v.feature, plan, FEATURE_LABEL[v.feature])}`;
    return;
  }
  let fab = document.getElementById('help-slot');
  if (!fab) { fab = document.createElement('div'); fab.id = 'help-slot'; document.body.appendChild(fab); }
  fab.innerHTML = helpButton();
  try {
    v.render(main);
    if (!['plans', 'account', 'hq', 'data', 'club'].includes(current)) main.insertAdjacentHTML('afterbegin', setupBanner());
  }
  catch (e) { console.error(e); main.innerHTML = `<div class="panel err"><strong>Couldn't draw this page.</strong><pre>${esc(e.stack || e.message)}</pre>${cloud.me ? '' : '<button class="btn" data-action="reset-demo">Reset demo data</button>'}</div>`; }
}

function route() {
  const hash = (location.hash || '#overview').slice(1);
  if (hash.startsWith('join-')) {
    pendingInvite = hash.slice(5);
    history.replaceState(null, '', location.pathname);
    if (cloud.me) {
      api('/api/invites/accept', { method: 'POST', body: { token: pendingInvite } }).then(refreshMe).then(openTeam).then(() => { pendingInvite = null; toast('You joined the staff'); render(); })
        .catch((e) => { pendingInvite = null; toast(e.message, 'err'); });
    } else authMode = 'signup';
  }
  current = byId[hash] ? hash : 'overview';
  render();
  document.getElementById('main').focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

const GLOBAL = {
  'set-plan': (el) => {
    if (cloud.enabled && cloud.me) { location.hash = '#plans'; return; }
    update((s) => { s.plan = el.dataset.plan; }); toast(`Switched to ${planByKey(el.dataset.plan).name} (demo — billing not connected)`);
  },
  'reset-demo': () => { resetDemo(); toast('Demo data restored'); },
  'auth-mode': (el) => { authMode = el.dataset.m; render(); },
  help: () => openHelp(),
  'open-setup': () => openSetup(),
  'export-backup': () => {
    const blob = JSON.stringify(getState(), null, 1);
    const dlg = document.getElementById('dialog');
    dlg.innerHTML = `<form method="dialog" class="dlg"><h2>Back up your data</h2><p>Copy this text into a file named <code>pointiq-backup.json</code>. Restore it later with <b>Restore</b>.</p><textarea id="backup-text" readonly rows="10">${esc(blob)}</textarea><div class="row"><button class="btn btn-primary" type="button" data-action="copy-backup">Copy</button><button class="btn" value="close">Close</button></div></form>`;
    dlg.showModal();
  },
  'copy-backup': () => {
    const ta = document.getElementById('backup-text');
    navigator.clipboard?.writeText(ta.value).then(() => toast('Copied backup'), () => { ta.select(); toast('Select-all done — press Ctrl/⌘+C', 'warn'); });
  },
};
const GLOBAL_CHANGE = {
  'restore-backup': async (el) => {
    const f = el.files[0]; if (!f) return;
    try { replaceState(JSON.parse(await f.text())); toast('Backup restored'); } catch (e) { toast(e.message, 'err'); }
  },
};

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el) return;
  const name = el.dataset.action;
  const v = byId[current];
  const fn = v?.actions?.[name] || GLOBAL[name];
  if (fn) { ev.preventDefault(); fn(el, ev); }
});
for (const type of ['change', 'input']) {
  document.addEventListener(type, (ev) => {
    const el = ev.target.closest(type === 'change' ? '[data-on-change]' : '[data-on-input]');
    if (!el) return;
    const name = type === 'change' ? el.dataset.onChange : el.dataset.onInput;
    const v = byId[current];
    const fn = (type === 'change' ? v?.changes : v?.inputs)?.[name] || (type === 'change' ? GLOBAL_CHANGE[name] : null);
    if (fn) fn(el, ev);
  });
}
document.addEventListener('keydown', (ev) => { const v = byId[current]; v?.onKey?.(ev); });

subscribe(() => render());
document.addEventListener('pointiq:rerender', () => render());
window.addEventListener('hashchange', route);
onSync(({ status, remote }) => {
  if (status === 'conflict' && remote) { adoptState(remote); toast('A staff member saved newer changes — showing their version.', 'warn'); }
  const el = document.querySelector('.sync');
  if (el) { el.className = `sync sync-${status}`; el.textContent = SYNC_LABEL[status] || 'Synced to cloud'; }
});

(async function boot() {
  if (await detect()) {
    try { if (cloud.token && (await refreshMe())) await openTeam(); }
    catch (e) { if (e.status !== 401) toast(e.message, 'err'); }
  }
  ready = true;
  route();
})();
