// The family report. The landing page, the app preview and the shared link all render this.
import { DRILLS, CHECKS, esc, inkOn, niceDate, firstLast } from './core.js';

const asTeam = (r) => ({ checks: r.dates.map((date, i) => ({ date, scores: { p: Object.fromEntries(Object.entries(r.s).map(([k, v]) => [k, v[i]])) } })) });

export function pips(then, now) {
  const base = then === null ? now : Math.min(then, now);
  return `<span class="pips" aria-hidden="true">${Array.from({ length: 10 }, (_, i) => `<i class="${i < base ? 'on' : i < now ? 'new' : i < (then ?? 0) ? 'was' : ''}"></i>`).join('')}</span>`;
}

export function reportHTML(r) {
  const t = asTeam(r);
  const rows = DRILLS.map((d) => ({ ...d, ...firstLast(t, 'p', d.id) })).filter((x) => x.now !== null);
  const touch = firstLast(t, 'p', 'touch');
  const best = rows.filter((x) => x.diff > 0).sort((a, b) => b.diff - a.diff)[0];
  const who = r.name.split(' ')[0] || 'This player';
  const head = !rows.length ? `${who}’s first skills check is coming up`
    : best ? `${best.name} went from ${best.then} to ${best.now} out of 10`
    : rows.some((x) => x.diff !== null) ? `Where ${who} stands this season` : `${who}’s starting point`;
  const used = r.dates.map((d, i) => ({ d, i })).filter(({ i }) => rows.some((x) => r.s[x.id][i] !== null));
  const when = used.length ? used.map(({ d, i }) => niceDate(d) || `${CHECKS[i]} check`) : [];
  const focus = DRILLS.find((d) => d.id === r.focus);
  return `<article class="report" style="--club:${r.color};--on:${inkOn(r.color)}">
    <header>
      <div class="r-club">${esc(r.club)}</div>
      <div class="r-who"><h2>${esc(r.name)}</h2>${r.num ? `<b class="r-num">${esc(r.num)}</b>` : ''}</div>
      <div>${[r.team, r.coach && `Coach ${r.coach}`, r.season].filter(Boolean).map(esc).join(' · ')}</div>
    </header>
    <div class="r-body">
      <h3 class="r-head">${esc(head)}</h3>
      ${when.length ? `<p class="r-when">${when.length > 1 ? `${esc(when[0])} to ${esc(when[when.length - 1])}` : esc(when[0])}. Ten tries at each skill.</p>` : ''}
      ${rows.map((x) => `<div class="r-row"><div><b>${x.name}</b><span>${x.now} of 10 ${x.made}</span></div>${pips(x.then, x.now)}<em class="${x.diff > 0 ? 'up' : ''}">${x.diff === null ? '' : x.diff > 0 ? `+${x.diff}` : x.diff === 0 ? 'Same' : `−${-x.diff}`}</em></div>`).join('')}
      ${touch.now !== null ? `<div class="r-touch"><b>Approach touch</b><span>${ft(touch.now)}${touch.diff > 0 ? `, up ${touch.diff}″` : ''}</span></div>` : ''}
      ${rows.some((x) => x.diff > 0) ? '<p class="r-key"><i class="on"></i> First check <i class="new"></i> Gained since</p>' : ''}
      ${r.good ? `<section><h4>What’s going well</h4><p>${esc(r.good)}</p></section>` : ''}
      ${r.next || focus ? `<section><h4>Working on next</h4>${r.next ? `<p>${esc(r.next)}</p>` : ''}${focus ? `<p class="r-home"><b>Try at home:</b> ${focus.home}</p>` : ''}</section>` : ''}
      <footer>Ten tries is a small sample, so a point up or down can be chance. Look at the season, not one day.${r.sample ? ' <b>Sample player.</b>' : ''}</footer>
    </div></article>`;
}
const ft = (n) => `${Math.floor(n / 12)}′ ${n % 12}″`;
