import { getState, update } from '../store.js';
import { PLANS, FEATURE_LABEL } from '../../engine/plans.js';
import { esc, toast } from '../ui.js';
import { cloud, currentOrg, isOwner, checkout } from '../cloud.js';

const PERIOD = { annual: ['/ year', 'Billed yearly'], season: ['/ season', 'One payment, 4 months'], monthly: ['/ month', 'Billed monthly'] };

export default {
  id: 'plans',
  title: 'Plans',
  render(root) {
    const s = getState();
    const bill = s.billing || 'annual';
    const live = cloud.enabled && cloud.me;
    const org = live ? currentOrg() : null;
    const curKey = live ? (org.status === 'active' || org.interval === 'season' ? org.plan : null) : s.plan;
    const allFeatures = Object.keys(FEATURE_LABEL);
    const action = (p) => {
      if (p.key === 'starter') return curKey === 'starter' || (!live && s.plan === 'starter') ? '<span class="badge ok">Current plan</span>' : '<span class="note">Always free</span>';
      if (curKey === p.key) return '<span class="badge ok">Current plan</span>';
      if (p.key === 'club') return cloud.enabled ? '<a class="btn" href="/#demo">Talk to us</a>' : '<a class="btn" href="club/report.html">See the club sample</a>';
      if (!live) return `<button class="btn ${p.key === 'program' ? 'btn-primary' : ''}" data-action="set-plan" data-plan="${p.key}">Try it (demo)</button>`;
      if (!isOwner()) return '<span class="note">Ask your account owner to upgrade.</span>';
      return `<button class="btn ${p.key === 'program' ? 'btn-primary' : ''}" data-action="buy" data-plan="${p.key}">Choose ${esc(p.name)}</button>`;
    };
    root.innerHTML = `
      <header class="page-head"><div><p class="eyebrow">PointIQ</p><h1>Plans</h1><p class="lede">Priced per program, the way athletic departments and clubs buy. Annual saves the most; high-school teams can buy a single season.</p></div>
        <div class="seg" role="group" aria-label="Billing period">${Object.keys(PERIOD).map((k) => `<button class="seg-btn${bill === k ? ' on' : ''}" data-action="bill" data-b="${k}">${k === 'monthly' ? 'Monthly' : k === 'season' ? 'Season pass' : 'Annual'}</button>`).join('')}</div>
      </header>
      ${org && org.status === 'trialing' && !org.interval ? `<div class="panel callout">You’re on a free trial of <b>${esc(org.plan_name)}</b>. Pick a plan any time; the trial keeps running until it ends.</div>` : ''}

      <section class="plans">
        ${PLANS.map((p) => {
          const price = p.annualOnly ? p.annual : p[bill];
          const per = p.annualOnly ? PERIOD.annual : PERIOD[bill];
          const save = bill === 'monthly' && p.monthly && p.annual ? Math.round(100 * (1 - p.annual / (12 * p.monthly))) : 0;
          return `<article class="panel plan${curKey === p.key ? ' current' : ''}${p.key === 'program' ? ' featured' : ''}">
            ${p.key === 'program' ? '<div class="plan-flag">Most popular with colleges</div>' : ''}
            <div class="plan-name">${esc(p.name)}</div>
            <div class="plan-who">${esc(p.who)}</div>
            <div class="plan-price">${price ? `${p.from ? '<small>from </small>' : ''}$${price.toLocaleString()}<small>${per[0]}</small>` : 'Free'}</div>
            <div class="plan-bill">${price ? (p.annualOnly ? 'Annual contract' : per[1]) : 'No card needed'}${save ? ` · save ${save}% with annual` : ''}</div>
            <p>${esc(p.blurb)}</p>
            <ul class="plan-list">${p.features.filter((f) => !PLANS[Math.max(0, PLANS.indexOf(p) - 1)].features.includes(f) || p.key === 'starter').map((f) => `<li>${esc(FEATURE_LABEL[f])}</li>`).join('')}</ul>
            ${PLANS.indexOf(p) > 0 && p.key !== 'club' ? `<p class="plan-inc">Everything in ${esc(PLANS[PLANS.indexOf(p) - 1].name)}, plus the above.</p>` : p.key === 'club' ? '<p class="plan-inc">Everything in Program for every team in the club.</p>' : ''}
            ${action(p)}
          </article>`;
        }).join('')}
      </section>

      <section class="panel">
        <h2 class="panel-title">Compare every feature</h2>
        <div class="scroll-x"><table class="tbl matrix"><thead><tr><th>Feature</th>${PLANS.map((p) => `<th class="num">${esc(p.name)}</th>`).join('')}</tr></thead><tbody>
          ${allFeatures.map((f) => `<tr><td>${esc(FEATURE_LABEL[f])}</td>${PLANS.map((p) => `<td class="num">${p.features.includes(f) ? '<span class="yes" aria-label="Included">●</span>' : '<span class="no" aria-label="Not included">—</span>'}</td>`).join('')}</tr>`).join('')}
          <tr><td>Teams</td>${PLANS.map((p) => `<td class="num">${p.key === 'club' ? '15+' : p.limits.teams}</td>`).join('')}</tr>
          <tr><td>Staff seats</td>${PLANS.map((p) => `<td class="num">${p.limits.seats}</td>`).join('')}</tr>
        </tbody></table></div>
        <p class="note">${live ? 'Payments are handled by Stripe. Cancel or change plans any time from Account → Billing.' : 'Offline demo: switching plans here just unlocks features in this browser.'} Schools can pay by invoice or purchase order on annual plans.</p>
      </section>`;
  },
  actions: {
    bill: (el) => update((s) => { s.billing = el.dataset.b; }),
    buy: async (el) => {
      const s = getState();
      el.disabled = true; el.textContent = 'Opening checkout…';
      try { await checkout(el.dataset.plan, s.billing || 'annual'); }
      catch (e) { toast(e.message, 'err'); el.disabled = false; el.textContent = 'Try again'; }
    },
  },
};
