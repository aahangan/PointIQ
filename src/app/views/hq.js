// Agent HQ: the founder's command center for the one-person company.
// Every agent drafts; nothing goes out until it's approved here.

import { esc, pct, toast } from '../ui.js';
import { cloud, api } from '../cloud.js';

let tab = 'today';
let cache = {};
let busy = '';
let mock = { persona: 'head coach of a D1 women\'s volleyball program', turns: [], review: null };
let callReview = null;
let brainKind = 'voice_rule';

const TABS = [['today', 'Today'], ['review', 'Review queue'], ['pipeline', 'Pipeline'], ['onboarding', 'Onboarding'], ['marketing', 'Marketing'], ['sales', 'Sales'], ['brain', 'Brain']];
const KIND_LABEL = { email_reply: 'Inbox reply', followup: 'Follow-up', outreach: 'Ask-for-advice outreach', welcome: 'Welcome email', nudge: 'Onboarding nudge', referral: 'Referral ask', answer: 'Customer answer', content: 'Short-video script', call_brief: 'Call brief', rebook: 'No-show rebook' };
const AGENT_LABEL = { inbox: 'Inbox agent', delivery: 'Delivery agent', marketing: 'Marketing agent', sales: 'Sales agent', handoff: 'Friday handoff', autopilot: 'Autopilot (email + calls)' };
const rerender = () => document.dispatchEvent(new Event('pointiq:rerender'));
const ago = (t) => { if (!t) return 'never'; const m = Math.round((Date.now() / 1000 - t) / 60); return m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`; };

async function load(what, path) {
  try { cache[what] = await api(path); } catch (e) { toast(e.message, 'err'); cache[what] = null; }
  rerender();
}
function need(what, path) { if (!(what in cache)) { cache[what] = undefined; load(what, path); } return cache[what]; }
const refresh = (...keys) => { for (const k of keys) delete cache[k]; rerender(); };

export default {
  id: 'hq',
  title: 'Agent HQ',
  render(root) {
    if (!cloud.enabled || !cloud.me?.user?.admin) {
      root.innerHTML = `<header class="page-head"><div><h1>Agent HQ</h1></div></header><section class="panel"><p>Agent HQ runs on PointIQ Cloud for the founder account (set <code>POINTIQ_ADMIN_EMAILS</code> to your email).</p></section>`;
      return;
    }
    const dash = need('dash', '/api/hq/dashboard');
    root.innerHTML = `
      <header class="page-head"><div><p class="eyebrow">One founder · four agents · one brain</p><h1>Agent HQ</h1></div>
        <div class="row"><button class="btn btn-primary" data-action="run" data-agent="all"${busy ? ' disabled' : ''}>${busy === 'all' ? 'Running…' : 'Run all agents now'}</button></div></header>
      <div class="report-tabs" role="tablist">${TABS.map(([k, l]) => `<button role="tab" aria-selected="${tab === k}" class="report-tab${tab === k ? ' on' : ''}" data-action="tab" data-t="${k}">${l}${k === 'review' && dash?.pending_total ? ` <span class="badge bad">${dash.pending_total}</span>` : ''}</button>`).join('')}</div>
      ${dash === undefined ? '<section class="panel"><p class="note">Loading…</p></section>' : dash === null ? '' : VIEW[tab](dash)}`;
  },
  actions: {
    tab: (el) => { tab = el.dataset.t; rerender(); },
    run: async (el) => {
      busy = el.dataset.agent; rerender();
      try { const r = await api('/api/hq/run', { method: 'POST', body: { agent: el.dataset.agent } }); cache = {}; toast(`${el.dataset.agent === 'all' ? 'All agents' : AGENT_LABEL[el.dataset.agent]} ran — ${Object.values(r).reduce((s, x) => s + Object.values(x).filter((v) => typeof v === 'number').reduce((a, b) => a + b, 0), 0)} actions`); }
      catch (e) { toast(e.message, 'err'); }
      busy = ''; rerender();
    },
    decide: async (el) => {
      const id = el.dataset.id, action = el.dataset.a;
      const body = document.getElementById(`draft-${id}`)?.value;
      try {
        const r = await api(`/api/hq/drafts/${id}`, { method: 'POST', body: { action, body } });
        if (r.status === 'approved' && body && el.dataset.to) {
          navigator.clipboard?.writeText(body).catch(() => {});
          toast(`Approved and copied — paste into your email to ${el.dataset.to}`);
        } else toast(r.status === 'sent' ? 'Sent' : r.status === 'rejected' ? 'Rejected' : 'Approved');
        if (r.learned?.length) setTimeout(() => toast(`Learned: ${r.learned[0]}`), 1600);
        refresh('drafts', 'dash', 'accounts', 'brain');
      } catch (e) { toast(e.message, 'err'); }
    },
    'import-csv': async () => {
      try { const r = await api('/api/hq/accounts/import', { method: 'POST', body: { csv: document.getElementById('acc-csv').value } }); toast(`Imported ${r.imported} accounts`); refresh('accounts', 'dash'); }
      catch (e) { toast(e.message, 'err'); }
    },
    'add-contact': async (el) => {
      const id = el.dataset.id, v = (k) => document.getElementById(`${k}-${id}`).value.trim();
      if (!v('ce')) return toast('Enter an email from their public staff directory', 'warn');
      try { await api(`/api/hq/accounts/${id}`, { method: 'PATCH', body: { contact: { name: v('cn'), role: v('cr'), email: v('ce') } } }); toast('Contact added — the marketing agent will draft outreach on its next run'); refresh('accounts'); }
      catch (e) { toast(e.message, 'err'); }
    },
    'start-deal': async (el) => { try { await api(`/api/hq/accounts/${el.dataset.id}`, { method: 'PATCH', body: { start_deal: true } }); toast('Deal started'); refresh('accounts', 'deals', 'dash'); } catch (e) { toast(e.message, 'err'); } },
    'save-deal': async (el) => {
      const id = el.dataset.id, v = (k) => document.getElementById(`${k}-${id}`).value;
      const list = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean);
      try { await api(`/api/hq/deals/${id}`, { method: 'PATCH', body: { pains: list(v('dp')), commitments: list(v('dc')), next_step: v('dn') } }); toast('Deal saved'); refresh('deals', 'dash'); }
      catch (e) { toast(e.message, 'err'); }
    },
    'log-call': async () => {
      const transcript = document.getElementById('call-t').value, deal = document.getElementById('call-deal').value;
      try { callReview = await api('/api/hq/calls', { method: 'POST', body: { transcript, deal_id: deal ? Number(deal) : null, kind: 'discovery' } }); refresh('deals', 'dash'); }
      catch (e) { toast(e.message, 'err'); }
    },
    'mock-say': async () => {
      const input = document.getElementById('mock-in');
      const text = input?.value.trim();
      if (text) mock.turns.push({ role: 'me', text });
      busy = 'mock'; rerender();
      try { const r = await api('/api/hq/mock', { method: 'POST', body: { persona: mock.persona, transcript: mock.turns } }); mock.turns.push({ role: 'buyer', text: r.text }); }
      catch (e) { toast(e.message, 'err'); }
      busy = ''; rerender();
      setTimeout(() => document.getElementById('mock-in')?.focus(), 30);
    },
    'mock-review': async () => {
      const t = mock.turns.map((x) => `${x.role === 'me' ? 'Me' : 'Coach'}: ${x.text}`).join('\n');
      try { mock.review = await api('/api/hq/calls', { method: 'POST', body: { transcript: t, kind: 'mock' } }); rerender(); } catch (e) { toast(e.message, 'err'); }
    },
    'mock-reset': () => { mock = { ...mock, turns: [], review: null }; rerender(); },
    'brain-add': async () => {
      try { await api('/api/hq/brain', { method: 'POST', body: { kind: brainKind, text: document.getElementById('brain-text').value } }); toast('Saved to the brain'); refresh('brain'); }
      catch (e) { toast(e.message, 'err'); }
    },
  },
  changes: {
    setting: async (el) => {
      const value = el.type === 'checkbox' ? (el.checked ? 'on' : 'off') : el.value;
      try { await api('/api/hq/settings', { method: 'PATCH', body: { [el.dataset.k]: value } }); toast('Saved'); refresh('dash'); }
      catch (e) { toast(e.message, 'err'); }
    },
    'acc-status': async (el) => {
      const reason = el.value === 'not_fit' ? (document.getElementById(`why-${el.dataset.id}`)?.value || 'not a fit') : undefined;
      try { await api(`/api/hq/accounts/${el.dataset.id}`, { method: 'PATCH', body: { status: el.value, reason } }); refresh('accounts', 'dash'); } catch (e) { toast(e.message, 'err'); }
    },
    'deal-stage': async (el) => { try { await api(`/api/hq/deals/${el.dataset.id}`, { method: 'PATCH', body: { stage: el.value } }); refresh('deals', 'dash'); } catch (e) { toast(e.message, 'err'); } },
    persona: (el) => { mock.persona = el.value; },
    'brain-kind': (el) => { brainKind = el.value; delete cache.brain; rerender(); },
  },
  onKey(ev) {
    if (ev.key === 'Enter' && ev.target.id === 'mock-in' && !ev.shiftKey) { ev.preventDefault(); document.querySelector('[data-action="mock-say"]')?.click(); }
  },
};

// ---------------------------------------------------------------- tabs
const VIEW = {
  today(d) {
    const s = d.sales;
    const red = d.onboarding.filter((b) => b.health === 'red');
    return `
      <section class="panel">
        <div class="kpis">
          <div><span>Drafts waiting for you</span><b>${d.pending_total}</b></div>
          <div><span>Customers stuck (red)</span><b>${red.length}</b></div>
          <div><span>Open questions</span><b>${d.questions_open}</b></div>
          <div><span>Open deals</span><b>${s.open_deals}</b></div>
          <div><span>Pipeline value</span><b>$${Math.round(s.pipeline_value).toLocaleString()}</b></div>
          <div><span>Win rate</span><b>${s.win_rate == null ? '—' : pct(s.win_rate, 0)}</b></div>
        </div>
        ${d.pending_total ? `<button class="btn btn-primary" data-action="tab" data-t="review">Review ${d.pending_total} draft${d.pending_total === 1 ? '' : 's'}</button>` : '<p class="note">Inbox zero. Nothing waiting for review.</p>'}
      </section>
      ${automationPanel(d)}
      <section class="split">
        <div class="panel"><h2 class="panel-title">Agents</h2>
          <table class="tbl"><thead><tr><th>Agent</th><th>Last run</th><th>What it did</th><th></th></tr></thead><tbody>
          ${Object.keys(AGENT_LABEL).map((k) => { const r = d.last_runs[k]; return `<tr><td><b>${AGENT_LABEL[k]}</b><div class="sub">${esc(d.schedule[k])}</div></td><td>${r ? `${r.ok ? '<span class="badge ok">OK</span>' : '<span class="badge bad">Failed</span>'} ${ago(r.at)}` : 'never'}</td><td><small>${r ? esc(summary(r.summary)) : ''}</small></td><td><button class="btn btn-sm" data-action="run" data-agent="${k}"${busy ? ' disabled' : ''}>Run</button></td></tr>`; }).join('')}
          </tbody></table></div>
        <div class="panel"><h2 class="panel-title">Connections</h2>
          <ul class="report-list">
            <li>${d.model ? '<span class="badge ok">On</span>' : '<span class="badge">Off</span>'} <b>Writing model</b> — ${d.model ? 'agents draft in your voice' : 'agents use the playbook templates (set ANTHROPIC_API_KEY and AGENT_MODEL)'}</li>
            <li>${d.email ? '<span class="badge ok">On</span>' : '<span class="badge">Off</span>'} <b>Email sending</b> — ${d.email ? '“Send” delivers from your mailbox' : 'approve copies the text; send from your own mail (set SMTP_* to send from here)'}</li>
            <li>${d.slack ? '<span class="badge ok">On</span>' : '<span class="badge">Off</span>'} <b>Slack digest</b> — ${d.slack ? 'you get a DM after every run' : 'set SLACK_WEBHOOK_URL to get the digest in Slack'}</li>
          </ul>
          <p class="note">Review mode is always on: agents draft, you approve. Every edit you make teaches them your voice.</p></div>
      </section>`;
  },

  review() {
    const drafts = need('drafts', '/api/hq/drafts?status=pending');
    if (drafts === undefined) return '<section class="panel"><p class="note">Loading drafts…</p></section>';
    if (!drafts?.length) return '<section class="panel"><p>Nothing to review. Run the agents, or check back after the next scheduled run.</p></section>';
    return drafts.map((d) => `
      <section class="panel draft">
        <div class="panel-head"><div><span class="badge">${esc(KIND_LABEL[d.kind] || d.kind)}</span> <small>${esc(AGENT_LABEL[d.agent] || d.agent)} · ${ago(d.created_at)} · ${esc(d.note)}</small></div></div>
        ${d.to_addr ? `<p class="note">To <b>${esc(d.to_addr)}</b> — ${esc(d.subject)}</p>` : `<p class="note"><b>${esc(d.subject)}</b></p>`}
        <textarea id="draft-${d.id}" rows="${Math.min(18, Math.max(5, d.body.split('\n').length + 1))}" aria-label="Draft text">${esc(d.body)}</textarea>
        <div class="row">
          ${d.to_addr ? `<button class="btn btn-primary" data-action="decide" data-a="send" data-id="${d.id}" data-to="${esc(d.to_addr)}">Approve &amp; send</button>` : `<button class="btn btn-primary" data-action="decide" data-a="approve" data-id="${d.id}">Approve</button>`}
          <button class="btn btn-ghost" data-action="decide" data-a="reject" data-id="${d.id}">Reject</button>
          <span class="note">Edit anything before approving: the agent compares your version with its draft and learns.</span>
        </div>
      </section>`).join('');
  },

  pipeline() {
    const accounts = need('accounts', '/api/hq/accounts');
    const deals = need('deals', '/api/hq/deals');
    const statuses = ['new', 'queued', 'contacted', 'replied', 'call', 'trial', 'customer', 'lost', 'not_fit'];
    const stages = ['lead', 'advice_requested', 'call_booked', 'demo', 'trial', 'won', 'lost'];
    return `
      <section class="panel"><h2 class="panel-title">Deals</h2>
        ${deals?.length ? deals.map((d) => `<details class="deal"><summary><b>${esc(d.account || '—')}</b> <small>${esc(d.contact || '')} ${esc(d.email || '')}</small> <span class="badge">${esc(d.stage)}</span> <small>score ${Math.round(d.score)} · $${Math.round(d.value).toLocaleString()}</small></summary>
          <div class="form-grid">
            <label class="field"><span>Stage</span><select data-on-change="deal-stage" data-id="${d.id}">${stages.map((s) => `<option${s === d.stage ? ' selected' : ''}>${s}</option>`).join('')}</select></label>
            <label class="field"><span>Next step</span><input id="dn-${d.id}" value="${esc(d.next_step)}"></label>
            <label class="field"><span>Their pains (one per line)</span><textarea id="dp-${d.id}" rows="3">${esc(d.pains.join('\n'))}</textarea></label>
            <label class="field"><span>What we promised (one per line)</span><textarea id="dc-${d.id}" rows="3">${esc(d.commitments.join('\n'))}</textarea></label>
          </div><button class="btn btn-sm" data-action="save-deal" data-id="${d.id}">Save</button>
          <p class="note">Pains and promises carry over to onboarding automatically, so the customer never repeats themselves.</p></details>`).join('') : '<p class="note">No deals yet. Website demo requests and accounts you start deals for show up here.</p>'}
      </section>
      <section class="panel"><h2 class="panel-title">Target accounts</h2>
        <p class="note">The marketing agent picks the 10 best-fit accounts each morning and drafts ask-for-advice emails for the ones with a contact. Add coaches’ emails from their schools’ public staff directories.</p>
        ${accounts?.length ? `<div class="scroll-x"><table class="tbl"><thead><tr><th>Account</th><th>Segment</th><th class="num">Fit</th><th>Status</th><th>Contact</th><th></th></tr></thead><tbody>
          ${accounts.slice(0, 120).map((a) => `<tr><td><b>${esc(a.name)}</b><div class="sub">${esc(a.region)} ${esc(a.notes)}</div></td><td>${esc(a.segment)}</td><td class="num">${Math.round(a.fit_score)}</td>
            <td><select data-on-change="acc-status" data-id="${a.id}">${statuses.map((s) => `<option${s === a.status ? ' selected' : ''}>${s}</option>`).join('')}</select></td>
            <td>${a.email ? `${esc(a.contact || '')} <small>${esc(a.email)}</small>` : `<div class="mini-form"><input id="cn-${a.id}" placeholder="Name"><input id="cr-${a.id}" placeholder="Role"><input id="ce-${a.id}" type="email" placeholder="Email"><button class="btn btn-sm" data-action="add-contact" data-id="${a.id}">Add</button></div>`}</td>
            <td>${['contacted', 'replied'].includes(a.status) ? `<button class="btn btn-sm" data-action="start-deal" data-id="${a.id}">Start deal</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="note">No accounts yet — import the starter list below.</p>'}
        <details><summary>Import accounts (CSV)</summary><p class="note">Columns: name, segment (college-d1, college-d2, college-d3, naia, juco, hs, club), region, website, notes, and optional contact_name, contact_role, contact_email. A starter list of 42 Southern California programs is in <code>go-to-market/target-accounts.csv</code>.</p>
          <textarea id="acc-csv" rows="6" placeholder="name,segment,region&#10;Westview High School,hs,San Diego"></textarea><button class="btn" data-action="import-csv">Import</button></details>
      </section>`;
  },

  onboarding(d) {
    const color = { green: 'ok', yellow: '', red: 'bad' };
    return `<section class="panel"><h2 class="panel-title">Customer onboarding</h2>
      <p class="note">Every new account from signup to first win (a report built from their own data). Green under 2 days in a stage, yellow 2–5, red over 5. The delivery agent drafts a nudge at 2 days and a referral ask at first win.</p>
      ${d.onboarding.length ? `<table class="tbl"><thead><tr><th>Team</th><th>Stage</th><th class="num">Days in stage</th><th>Health</th><th>Notes from sales / intake</th></tr></thead><tbody>
      ${d.onboarding.map((b) => `<tr><td><b>${esc(b.name)}</b></td><td>${esc(b.stage.replace('_', ' '))}</td><td class="num">${b.days_in_stage}</td><td><span class="badge ${color[b.health]}">${b.health}</span></td><td><small>${esc([...(b.notes || []), ...(b.intake ? [`Goal: ${b.intake.goal}`, `Next match: ${b.intake.next_match}`] : [])].join(' · '))}</small></td></tr>`).join('')}
      </tbody></table>` : '<p class="note">No customers yet.</p>'}
      ${(d.last_runs.delivery?.summary?.recurring_questions || []).length ? `<p class="note">Customers keep asking about: <b>${esc(d.last_runs.delivery.summary.recurring_questions.join(', '))}</b>. Fix onboarding so they stop needing to ask.</p>` : ''}
    </section>`;
  },

  marketing(d) {
    const f = d.funnel, m = d.last_runs.marketing?.summary || {};
    const steps = [['new', 'Untouched'], ['queued', 'Picked today'], ['contacted', 'Contacted'], ['replied', 'Replied'], ['call', 'On a call'], ['trial', 'Trial'], ['customer', 'Customer']];
    const max = Math.max(1, ...steps.map(([k]) => f[k]));
    return `<section class="panel"><div class="panel-head"><h2 class="panel-title">Funnel</h2><button class="btn btn-sm" data-action="run" data-agent="marketing">Find today’s 10 leads</button></div>
      <div class="funnel">${steps.map(([k, l]) => `<div><span>${l}</span><i style="--w:${(100 * f[k]) / max}%"></i><b>${f[k]}</b></div>`).join('')}</div>
      ${m.best_segments ? `<p class="note">Best-converting segments so far: <b>${esc(m.best_segments.join(', '))}</b>. The agent shifts its daily picks toward what converts, and away from accounts you mark “not_fit”.</p>` : ''}
      ${m.need_contact_lookup?.length ? `<p class="note">Today’s picks without a contact (add one in Pipeline): ${esc(m.need_contact_lookup.join(', '))}.</p>` : ''}
    </section>
    <section class="panel"><h2 class="panel-title">Content engine</h2><p>Every Monday the marketing agent turns the objections the sales agent saved on Friday, plus the pain list, into short-video scripts in your voice. They land in the review queue. Pull out your phone, record, post.</p>
      <button class="btn" data-action="tab" data-t="review">See scripts in the review queue</button></section>`;
  },

  sales(d) {
    const s = d.sales;
    const deals = need('deals', '/api/hq/deals') || [];
    const turns = mock.turns.map((t) => `<div class="chat ${t.role}"><b>${t.role === 'me' ? 'You' : 'Coach'}</b> ${esc(t.text)}</div>`).join('');
    return `<section class="panel"><div class="kpis"><div><span>Win rate</span><b>${s.win_rate == null ? '—' : pct(s.win_rate, 0)}</b></div><div><span>Won / lost</span><b>${s.won} / ${s.lost}</b></div><div><span>Data hygiene</span><b>${s.data_hygiene == null ? '—' : pct(s.data_hygiene, 0)}</b></div><div><span>Pipeline</span><b>$${Math.round(s.pipeline_value).toLocaleString()}</b></div></div>
      <p class="note">Data hygiene: share of worked deals with their pains and next step recorded, so delivery inherits what the buyer told you.</p></section>
    <section class="split">
      <div class="panel"><h2 class="panel-title">Practice: mock sales call</h2>
        <p class="note">The agent plays your ideal buyer. Sell to it, then get a review: talk vs listen, which steps you skipped, how to handle the objections you fumbled.</p>
        <label class="field"><span>Buyer</span><select data-on-change="persona">${['head coach of a D1 women\'s volleyball program', 'director of operations at a D2 program', 'club director running 25 teams', 'high-school varsity head coach'].map((p) => `<option${p === mock.persona ? ' selected' : ''}>${p}</option>`).join('')}</select></label>
        <div class="chatbox">${turns || '<p class="note">Say hello to start the call.</p>'}</div>
        <div class="invite-box"><input id="mock-in" placeholder="Your line…" aria-label="Your line"><button class="btn btn-primary" data-action="mock-say"${busy === 'mock' ? ' disabled' : ''}>${busy === 'mock' ? '…' : 'Say'}</button></div>
        <div class="row"><button class="btn" data-action="mock-review"${mock.turns.length < 4 ? ' disabled' : ''}>End call and review</button><button class="btn btn-ghost" data-action="mock-reset">Start over</button></div>
        ${mock.review ? reviewHTML(mock.review) : ''}
      </div>
      <div class="panel"><h2 class="panel-title">Review a real call</h2>
        <p class="note">Paste the transcript (lines starting “Me:” and “Coach:”) or your notes. Objections go into the shared brain, and the marketing agent turns the top ones into content.</p>
        <label class="field"><span>Deal</span><select id="call-deal"><option value="">—</option>${deals.map((x) => `<option value="${x.id}">${esc(x.account || '')} (${esc(x.stage)})</option>`).join('')}</select></label>
        <textarea id="call-t" rows="8" placeholder="Me: Thanks for making time…&#10;Coach: …"></textarea>
        <button class="btn btn-primary" data-action="log-call">Review call</button>
        ${callReview ? reviewHTML(callReview) : ''}
      </div>
    </section>`;
  },

  brain() {
    const kinds = need('brainKinds', '/api/hq/brain') || [];
    const entries = need('brain', `/api/hq/brain?kind=${encodeURIComponent(brainKind)}`) || [];
    return `<section class="panel"><h2 class="panel-title">The shared brain</h2>
      <p class="note">Everything the agents know about your business, in one place: the playbook you started with, plus what they learned from your edits, calls, customers and lead feedback. Every agent reads it.</p>
      <div class="row"><label class="field"><span>Show</span><select data-on-change="brain-kind">${kinds.map((k) => `<option value="${esc(k.kind)}"${k.kind === brainKind ? ' selected' : ''}>${esc(k.kind)} (${k.n})</option>`).join('')}</select></label></div>
      <table class="tbl"><thead><tr><th>Entry</th><th>Source</th><th class="num">Weight</th></tr></thead><tbody>
      ${entries.map((e) => `<tr><td>${esc(e.text).replace(/\n/g, '<br>')}</td><td><small>${esc(e.source)}</small></td><td class="num">${e.weight.toFixed(0)}</td></tr>`).join('')}
      </tbody></table>
      <div class="form-row"><label class="field"><span>Teach the agents something (${esc(brainKind)})</span><input id="brain-text" placeholder="e.g. Never email coaches on match days"></label><button class="btn" data-action="brain-add">Save</button></div>
    </section>`;
  },
};

function automationPanel(d) {
  const s = d.settings;
  const emailReady = d.email && d.footer;
  const emailState = s.autopilot_email !== 'on' ? 'Off — every draft waits for your approval.'
    : !d.email ? 'Waiting for email setup (SMTP_* on Render).' : !d.footer ? 'Waiting for MAIL_FOOTER (your business name and mailing address — required by law).'
    : `On — due drafts send automatically after ${s.hold_minutes} minutes, weekdays ${s.send_window.replace('-', ':00–')}:00, up to ${s.daily_send_cap}/day. Sent today: ${d.sent_today}.`;
  const phoneState = s.auto_callback !== 'on' ? 'Off.' : !d.phone ? 'Waiting for Twilio setup (TWILIO_* and FOUNDER_PHONE on Render).' : 'On — leads who ask for a call are connected to your phone during business hours; calls to your PointIQ number ring you.';
  return `<section class="panel"><h2 class="panel-title">Automation</h2>
    <div class="auto-grid">
      <div><label class="toggle"><input type="checkbox" data-on-change="setting" data-k="autopilot_email"${s.autopilot_email === 'on' ? ' checked' : ''}> <b>Send outreach and follow-ups automatically</b></label>
        <p class="note">${esc(emailState)}</p>
        <div class="form-row">
          <label class="field"><span>Veto window</span><select data-on-change="setting" data-k="hold_minutes">${[15, 30, 60, 120, 240].map((m) => `<option value="${m}"${String(m) === s.hold_minutes ? ' selected' : ''}>${m} min</option>`).join('')}</select></label>
          <label class="field"><span>Daily cap</span><select data-on-change="setting" data-k="daily_send_cap">${[10, 25, 40, 60].map((m) => `<option${String(m) === s.daily_send_cap ? ' selected' : ''}>${m}</option>`).join('')}</select></label>
          <label class="field"><span>Hours (weekdays)</span><select data-on-change="setting" data-k="send_window">${['7-17', '8-17', '9-16', '8-19'].map((w) => `<option value="${w}"${w === s.send_window ? ' selected' : ''}>${w.replace('-', ':00–')}:00</option>`).join('')}</select></label>
        </div>
        <p class="note">Auto-sends: ${esc(s.autopilot_kinds.replace(/,/g, ', '))}. Replies to people who wrote to you and support answers always wait for you. Drafts with [placeholders] wait for you. Opt-outs are honored automatically.</p></div>
      <div><label class="toggle"><input type="checkbox" data-on-change="setting" data-k="auto_callback"${s.auto_callback === 'on' ? ' checked' : ''}> <b>Call back leads who ask for a call</b></label>
        <p class="note">${esc(phoneState)}</p>
        ${d.callbacks.length ? `<table class="tbl"><thead><tr><th>Lead</th><th>Status</th><th class="num">Tries</th></tr></thead><tbody>${d.callbacks.map((c) => `<tr><td>${esc(c.name)} <small>${esc(c.org)}</small></td><td>${esc(c.status)}</td><td class="num">${c.attempts}</td></tr>`).join('')}</tbody></table>` : '<p class="note">No call requests yet.</p>'}
      </div>
    </div>
    ${emailReady ? '' : '<p class="note">Until email is set up, approving a draft copies it for you to send from your own mail.</p>'}
  </section>`;
}

function summary(s) {
  return Object.entries(s || {}).filter(([, v]) => typeof v === 'number' && v).map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`).join(' · ') || 'nothing new';
}

function reviewHTML(r) {
  return `<div class="call-review"><div class="kpis"><div><span>Steps covered</span><b>${r.score}%</b></div><div><span>You talked</span><b>${pct(r.talk_ratio, 0)}</b></div></div>
    <ul class="report-list">${r.steps.map((s) => `<li>${s.done ? '✓' : '✗'} ${esc(s.label)}</li>`).join('')}</ul>
    ${r.tips.length ? `<h3 class="panel-title">Coaching</h3><ul class="report-list">${r.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p>Clean call. Every step covered.</p>'}</div>`;
}
