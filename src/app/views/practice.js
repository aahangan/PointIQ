import { getState, update, team, opponent, activeProfile } from '../store.js';
import { buildPracticePlan } from '../../engine/practice.js';
import { esc, pts } from '../ui.js';
import { summarize, matchSettings } from './common.js';

let cache = { key: '', pri: null };

function priorities(profile, opp, st) {
  const key = JSON.stringify([profile, opp?.so, opp?.bp, st.bestOf]);
  if (cache.key === key) return cache.pri;
  const base = summarize(profile, opp, st).match;
  const bump = (arr, i) => arr.map((x, k) => (k === i ? Math.min(0.97, x + 0.03) : x));
  const pri = [0, 1, 2, 3, 4, 5].map((i) => ({
    so: summarize({ so: bump(profile.so, i), bp: profile.bp }, opp, st).match - base,
    bp: summarize({ so: profile.so, bp: bump(profile.bp, i) }, opp, st).match - base,
  }));
  cache = { key, pri };
  return pri;
}

export default {
  id: 'practice',
  title: 'Practice planner',
  feature: 'practice-plan',
  lede: 'A practice built from what moves your win probability most.',
  render(root) {
    const s = getState(), t = team();
    const cfg = (s.practice ||= { minutes: 120, focus: 4 });
    const { profile } = activeProfile(t);
    const pri = priorities(profile, opponent(), matchSettings());
    const { plan, minutes, expectedGain } = buildPracticePlan({ priorities: pri, profile, minutes: cfg.minutes, focus: cfg.focus });
    let clock = 0;
    root.innerHTML = `
      <header class="page-head no-print"><div><p class="eyebrow">${esc(t.name)}</p><h1>Practice planner</h1></div>
        <div class="row">
          <label class="field"><span>Practice length</span><select data-on-change="minutes">${[60, 90, 105, 120, 150].map((m) => `<option value="${m}"${m === cfg.minutes ? ' selected' : ''}>${m} min</option>`).join('')}</select></label>
          <label class="field"><span>Focus blocks</span><select data-on-change="focus">${[2, 3, 4, 5].map((n) => `<option${n === cfg.focus ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
          <button class="btn btn-primary" data-action="print">Print plan</button>
        </div></header>
      <section class="panel practice">
        <div class="practice-head"><div><div class="bench-title">Practice plan — ${new Date().toLocaleDateString()}</div><div class="bench-sub">${minutes} minutes · focus blocks ranked by match-win value against ${esc((opponent()?.name || 'a league-average opponent').replace(/^Opponent:\s*/, ''))}</div></div>
          <div class="bench-kpis"><div><span>Value if targets are hit</span><b>≈ ${pts(expectedGain, 1)} pts</b></div></div></div>
        <ol class="plan">
          ${plan.map((b) => { const start = clock; clock += b.minutes; return `<li class="plan-block ${b.kind}">
            <div class="plan-time">${start}–${clock}′</div>
            <div class="plan-body"><div class="plan-title">${esc(b.title)}${b.kind === 'focus' ? ` <span class="badge ok">${pts(b.value, 1)} match-win pts</span>` : ''}</div>
              ${b.kind === 'focus' ? `<div class="plan-drill"><b>${esc(b.drill)}.</b> ${esc(b.how)}</div><div class="plan-meta"><span>Cue: ${esc(b.cue)}</span><span>Goal: ${esc(b.goal)}</span></div>` : `<div class="plan-drill">${esc(b.how)}</div>`}
            </div></li>`; }).join('')}
        </ol>
        <p class="note">Match-win points: how much your chance of winning the match rises if that rotation improves by 3 percentage points (from Match sim). Blocks get time in proportion to that value, with at least 10 minutes each.</p>
      </section>`;
  },
  actions: { print: () => window.print() },
  changes: {
    minutes: (el) => update((s) => { s.practice = { ...(s.practice || {}), minutes: Number(el.value) }; }),
    focus: (el) => update((s) => { s.practice = { ...(s.practice || {}), focus: Number(el.value) }; }),
  },
};
