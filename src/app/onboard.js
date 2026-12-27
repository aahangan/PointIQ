// Intake questions, the first-win checklist,
// and in-app help (answered from the FAQ instantly, or queued for the founder).
// Needs the add-on on the server; without it none of this is shown.

import { cloud, api } from './cloud.js';
import { esc, toast } from './ui.js';

let status;           // undefined = not loaded, null = unavailable
let loading = false;

export function loadOnboarding(force = false) {
  if (!cloud.addon || !cloud.me || loading || (status !== undefined && !force)) return;
  loading = true;
  api('/api/onboarding').then((s) => { status = s; }).catch(() => { status = null; })
    .finally(() => { loading = false; document.dispatchEvent(new Event('pointiq:rerender')); });
}

export function onboardingPanel() {
  if (!cloud.addon || !cloud.me) return '';
  loadOnboarding();
  if (!status || status.done) return '';
  const intakeDone = status.steps[0].done;
  const links = { data: '#data', first_win: '#scout' };
  return `<section class="panel onboarding">
    <div class="panel-head"><h2 class="panel-title">Get your first win before your next match</h2><span class="badge">${status.steps.filter((s) => s.done).length} of ${status.steps.length}</span></div>
    <ol class="checklist">${status.steps.map((s) => `<li class="${s.done ? 'done' : ''}">${s.done ? '✓' : '○'} ${s.key in links && !s.done ? `<a href="${links[s.key]}">${esc(s.label)}</a>` : esc(s.label)}</li>`).join('')}</ol>
    ${intakeDone ? '' : `<form id="intake" class="form-grid">
      <label class="field"><span>What would help most this season?</span><select name="goal"><option value="scouting">Scouting opponents faster</option><option value="lineups">Better lineup and rotation decisions</option><option value="in-match">In-match decisions and timeouts</option><option value="practice">Planning practice</option><option value="recruiting">Recruiting</option><option value="club">Consistency across our club's teams</option></select></label>
      <label class="field"><span>Level</span><select name="level"><option>High school</option><option>Club</option><option>NCAA D1</option><option>NCAA D2</option><option>NCAA D3</option><option>NAIA / JUCO</option></select></label>
      <label class="field"><span>Where do your stats come from?</span><select name="data_source"><option value="dvw">DataVolley files (Hudl / VolleyMetrics)</option><option value="solostats">SoloStats / MaxPreps CSV</option><option value="none">We don't keep stats yet</option></select></label>
      <label class="field"><span>Next match</span><input name="next_match" placeholder="e.g. Friday vs Westview"></label>
      <label class="field"><span>Staff size</span><select name="staff"><option>Just me</option><option>2–3</option><option>4+</option></select></label>
      <label class="field"><span>Best way to reach you</span><select name="contact_pref"><option>Email</option><option>Text</option></select></label>
      <button class="btn btn-primary" type="submit">Save</button></form>`}
  </section>`;
}

document.addEventListener('submit', async (ev) => {
  if (ev.target.id !== 'intake') return;
  ev.preventDefault();
  try {
    await api('/api/onboarding/intake', { method: 'POST', body: Object.fromEntries(new FormData(ev.target).entries()) });
    toast('Thanks! Next step: load your data or track your next match.');
    loadOnboarding(true);
  } catch (e) { toast(e.message, 'err'); }
});

// ---------------------------------------------------------------- help
export function helpButton() {
  return cloud.addon && cloud.me ? '<button class="help-fab" data-action="help" aria-label="Ask a question">? Ask</button>' : '';
}

export async function openHelp() {
  const dlg = document.getElementById('dialog');
  let past = [];
  try { past = await api('/api/help'); } catch { /* offline: still let them ask */ }
  dlg.innerHTML = `<form method="dialog" class="dlg" id="help-form"><h2>Ask a question</h2>
    <p class="note">Most questions get an answer right away. Anything else goes straight to the founder, usually answered the same day.</p>
    <textarea id="help-q" rows="3" placeholder="How do I import a DataVolley file?" required></textarea>
    <div id="help-a" role="status"></div>
    <div class="row"><button class="btn btn-primary" type="submit">Ask</button><button class="btn" value="close" formnovalidate>Close</button></div>
    ${past.length ? `<h3 class="panel-title">Your questions</h3><ul class="report-list">${past.map((q) => `<li><b>${esc(q.question)}</b><br>${q.answer ? esc(q.answer) : '<span class="note">Waiting for an answer</span>'}</li>`).join('')}</ul>` : ''}
  </form>`;
  dlg.showModal();
  dlg.querySelector('#help-form').addEventListener('submit', async (ev) => {
    if (ev.submitter?.value === 'close') return;
    ev.preventDefault();
    const out = dlg.querySelector('#help-a');
    try {
      const r = await api('/api/help', { method: 'POST', body: { question: dlg.querySelector('#help-q').value } });
      out.innerHTML = r.answer ? `<div class="callout panel">${esc(r.answer)}</div>` : '<p>Got it. You’ll get an answer here, usually within a day.</p>';
    } catch (e) { out.textContent = e.message; }
  });
}
