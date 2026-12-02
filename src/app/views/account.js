import { esc, toast } from '../ui.js';
import { cloud, api, currentOrg, isOwner, refreshMe, logout, billingPortal, loadTeam } from '../cloud.js';
import { adoptState, freshState } from '../store.js';

let members = null, overview = null, metrics = null, inviteLink = '', busy = false;
const rerender = () => document.dispatchEvent(new Event('pointiq:rerender'));
const daysLeft = (ts) => Math.max(0, Math.ceil((ts * 1000 - Date.now()) / 86400000));
const ROLE_HELP = { owner: 'Billing and staff', coach: 'Edit everything', analyst: 'Edit data and models', athlete: 'View only' };

async function loadExtras() {
  const org = currentOrg();
  if (!org || busy) return;
  busy = true;
  try {
    members = await api(`/api/orgs/${org.id}/members`);
    overview = org.features.includes('org-admin') ? await api(`/api/orgs/${org.id}/overview`).catch(() => null) : null;
    metrics = cloud.me.user.admin ? await api('/api/admin/metrics').catch(() => null) : null;
  } catch (e) { toast(e.message, 'err'); }
  busy = false;
  rerender();
}

export default {
  id: 'account',
  title: 'Account',
  render(root) {
    if (!cloud.enabled || !cloud.me) {
      root.innerHTML = `
        <header class="page-head"><div><p class="eyebrow">PointIQ Cloud</p><h1>Account</h1></div></header>
        <section class="panel"><p>You’re using the <b>offline demo</b>: everything stays in this browser and plans can be switched freely to try features.</p>
          <p>With a PointIQ Cloud account your whole staff signs in to the same team, data syncs between laptops and phones, reports can be shared by link, and billing runs through Stripe.</p>
          <p class="note">Run the hosted version with <code>python -m pointiq_cloud</code> from the <code>model/</code> folder, or open your team’s PointIQ address.</p></section>`;
      return;
    }
    const org = currentOrg();
    if (!members && !busy) loadExtras();
    const trial = org.status === 'trialing' && !org.interval;
    const status = org.plan === 'starter' && org.subscribed_plan && org.status !== 'active'
      ? `Your ${esc(org.subscribed_plan === 'program' ? 'trial' : 'plan')} ended — you’re on Starter. Choose a plan to unlock everything again.`
      : trial ? `Free trial of <b>${esc(org.plan_name)}</b>: <b>${daysLeft(org.period_end)} days left</b>.`
      : org.status === 'active' ? `<b>${esc(org.plan_name)}</b>, billed ${esc(org.interval || 'annually')}.`
      : org.interval === 'season' ? `<b>${esc(org.plan_name)}</b> season pass until ${new Date(org.period_end * 1000).toLocaleDateString()}.`
      : org.status === 'past_due' ? `Payment failed — update your card to keep <b>${esc(org.plan_name)}</b>.` : `<b>${esc(org.plan_name)}</b>`;
    root.innerHTML = `
      <header class="page-head"><div><p class="eyebrow">${esc(cloud.me.user.email)}</p><h1>Account</h1></div><button class="btn" data-action="logout">Sign out</button></header>

      <section class="split">
        <div class="panel">
          <h2 class="panel-title">${esc(org.name)}</h2>
          <p>${status}</p>
          <div class="row">
            ${isOwner() ? `<a class="btn btn-primary" href="#plans">${org.status === 'active' ? 'Change plan' : 'Choose a plan'}</a>${org.has_billing ? '<button class="btn" data-action="portal">Billing &amp; invoices</button>' : ''}` : '<span class="note">Only the account owner manages billing.</span>'}
          </div>
          ${isOwner() ? `<label class="field wide"><span>Program or club name</span><input value="${esc(org.name)}" data-on-change="rename"></label>` : ''}
          <p class="note">${org.seats_used} of ${org.limits.seats} staff seats · ${org.teams.length} of ${org.limits.teams} team${org.limits.teams === 1 ? '' : 's'}</p>
        </div>
        <div class="panel">
          <h2 class="panel-title">Teams</h2>
          <ul class="team-list">${org.teams.map((t) => `<li class="${t.id === cloud.teamId ? 'on' : ''}"><span>${esc(t.name)}</span>${t.id === cloud.teamId ? '<span class="badge ok">Open</span>' : `<button class="btn btn-sm" data-action="switch" data-id="${t.id}">Open</button>`}</li>`).join('')}</ul>
          ${org.role !== 'athlete' ? `<div class="form-row"><label class="field"><span>New team</span><input id="new-team" placeholder="JV, Freshman, 16 Elite…"></label><button class="btn" data-action="add-team">Add team</button></div>` : ''}
        </div>
      </section>

      <section class="panel">
        <div class="panel-head"><h2 class="panel-title">Staff</h2></div>
        ${members ? `<table class="tbl"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th></th></tr></thead><tbody>
          ${members.members.map((m) => `<tr><td>${esc(m.name || '—')}</td><td>${esc(m.email)}</td><td>${isOwner() && m.id !== cloud.me.user.id ? `<select data-on-change="role" data-id="${m.id}">${['coach', 'analyst', 'athlete', 'owner'].map((r) => `<option value="${r}"${r === m.role ? ' selected' : ''}>${r[0].toUpperCase() + r.slice(1)}</option>`).join('')}</select>` : esc(m.role)}</td><td>${isOwner() && m.id !== cloud.me.user.id ? `<button class="btn btn-ghost btn-sm" data-action="remove" data-id="${m.id}">Remove</button>` : ''}</td></tr>`).join('')}
        </tbody></table>` : '<p class="note">Loading staff…</p>'}
        ${['owner', 'coach'].includes(org.role) ? `<div class="form-row"><label class="field"><span>Invite as</span><select id="invite-role">${['coach', 'analyst', 'athlete'].map((r) => `<option value="${r}">${r[0].toUpperCase() + r.slice(1)} — ${ROLE_HELP[r]}</option>`).join('')}</select></label><label class="field"><span>Email (optional)</span><input id="invite-email" type="email" placeholder="assistant@school.edu"></label><button class="btn btn-primary" data-action="invite">Create invite link</button></div>
          ${inviteLink ? `<div class="invite-box"><input readonly value="${esc(inviteLink)}" id="invite-link" aria-label="Invite link"><button class="btn btn-sm" data-action="copy-invite">Copy</button></div><p class="note">Send this link to your staff member. It works once.</p>` : ''}` : ''}
      </section>

      ${overview ? `<section class="panel"><h2 class="panel-title">Director dashboard</h2>
        <table class="tbl"><thead><tr><th>Team</th><th class="num">Matches tracked</th><th class="num">Record</th><th class="num">Rallies logged</th><th class="num">Roster</th><th>Last active</th></tr></thead><tbody>
        ${overview.teams.map((t) => `<tr><td>${esc(t.name)}</td><td class="num">${t.matches}</td><td class="num">${t.wins}–${t.matches - t.wins}</td><td class="num">${t.rallies.toLocaleString()}</td><td class="num">${t.players}</td><td>${new Date(t.updated_at * 1000).toLocaleDateString()}</td></tr>`).join('')}
        </tbody></table><p class="note">Which coaches are using PointIQ, and how their teams are doing.</p></section>` : ''}

      ${metrics ? `<section class="panel"><h2 class="panel-title">Founder dashboard</h2>
        <div class="kpis"><div><span>MRR</span><b>$${metrics.mrr.toLocaleString()}</b></div><div><span>ARR</span><b>$${metrics.arr.toLocaleString()}</b></div><div><span>Paying orgs</span><b>${metrics.paying_orgs}</b></div><div><span>Active trials</span><b>${metrics.active_trials}</b></div><div><span>Signups (7d)</span><b>${metrics.signups_7d}</b></div><div><span>Checkouts started (7d)</span><b>${metrics.checkouts_started_7d}</b></div><div><span>Reports shared (7d)</span><b>${metrics.shares_7d}</b></div></div>
        <h3 class="panel-title">Demo requests</h3>
        ${metrics.leads.length ? `<div class="scroll-x"><table class="tbl"><thead><tr><th>When</th><th>Name</th><th>Email</th><th>Program</th><th>Level</th><th class="num">Teams</th><th>Message</th></tr></thead><tbody>${metrics.leads.map((l) => `<tr><td>${new Date(l.created_at * 1000).toLocaleDateString()}</td><td>${esc(l.name)}</td><td>${esc(l.email)}</td><td>${esc(l.org)}</td><td>${esc(l.level)}</td><td class="num">${l.teams ?? ''}</td><td>${esc(l.message)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="note">No demo requests yet.</p>'}
      </section>` : ''}`;
  },
  actions: {
    logout: async () => { await logout(); members = overview = metrics = null; location.hash = ''; location.reload(); },
    portal: async () => { try { await billingPortal(); } catch (e) { toast(e.message, 'err'); } },
    switch: async (el) => {
      try { const st = await loadTeam(Number(el.dataset.id)); adoptState(st || namedFresh()); toast('Team opened'); location.hash = '#overview'; }
      catch (e) { toast(e.message, 'err'); }
    },
    'add-team': async () => {
      const name = document.getElementById('new-team').value.trim();
      try { await api(`/api/orgs/${cloud.orgId}/teams`, { method: 'POST', body: { name } }); await refreshMe(); toast('Team added'); rerender(); }
      catch (e) { toast(e.message, 'err'); if (e.data?.upgrade) location.hash = '#plans'; }
    },
    invite: async () => {
      try {
        const r = await api(`/api/orgs/${cloud.orgId}/invites`, { method: 'POST', body: { role: document.getElementById('invite-role').value, email: document.getElementById('invite-email').value } });
        inviteLink = r.link; rerender();
      } catch (e) { toast(e.message, 'err'); }
    },
    'copy-invite': () => { const i = document.getElementById('invite-link'); navigator.clipboard?.writeText(i.value).then(() => toast('Invite link copied'), () => { i.select(); }); },
    remove: async (el) => { try { await api(`/api/orgs/${cloud.orgId}/members/${el.dataset.id}`, { method: 'DELETE' }); members = null; await refreshMe(); rerender(); } catch (e) { toast(e.message, 'err'); } },
  },
  changes: {
    rename: async (el) => { try { await api(`/api/orgs/${cloud.orgId}`, { method: 'PATCH', body: { name: el.value } }); await refreshMe(); toast('Saved'); rerender(); } catch (e) { toast(e.message, 'err'); } },
    role: async (el) => { try { await api(`/api/orgs/${cloud.orgId}/members/${el.dataset.id}`, { method: 'PATCH', body: { role: el.value } }); members = null; rerender(); } catch (e) { toast(e.message, 'err'); } },
  },
};

// A brand-new team starts from the demo so coaches see a working product, renamed to their team.
export function namedFresh() {
  const s = freshState();
  const t = s.teams[0];
  const team = currentOrg()?.teams.find((x) => x.id === cloud.teamId);
  if (team) { t.name = team.name; t.short = team.name.slice(0, 10).toUpperCase(); }
  s.plan = 'starter';
  return s;
}

