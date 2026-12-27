import { esc, teamGrowth, isClear, checkDone, CHECKS } from './core.js';

// The menu across the sample pages. Real family links and real clubs never show it.
const PLACES = [['report', 'report.html', 'Parent report'], ['coach', 'app.html#team/s0', 'Coach view'], ['director', 'app.html#', 'Director view'], ['match', '../index.html', 'Match tools']];
export const siteMenu = (on) => `<nav class="menu noprint" aria-label="PointIQ"><a class="logo" href="./">PointIQ</a><div>${PLACES.map(([id, href, label]) => `<a href="${href}"${id === on ? ' aria-current="page"' : ''}>${label}</a>`).join('')}</div></nav>`;

export const signed = (n, d = 1) => (n === null ? '–' : Math.abs(n) < 0.05 ? '0' : `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(d)}`);

// One team on the club page: where it started, where it is now, and how many checks are in.
export function teamRow(t, href) {
  const g = teamGrowth(t), done = CHECKS.map((_, i) => checkDone(t, i)), n = done.filter(Boolean).length, sent = t.players.filter((p) => p.copied).length;
  const tag = href ? 'a' : 'div';
  const lo = g.diff === null ? 0 : Math.min(g.then, g.now), w = Math.abs(g.diff ?? 0);
  return `<${tag} class="team" ${href ? `href="${href}"` : ''}>
    <div><b>${esc(t.name)}</b><small>${[t.coach, t.loc].filter(Boolean).map(esc).join(', ')}</small></div>
    <div class="grow">${g.diff === null ? '<span class="sm">Growth shows after a second check</span>' : `<div class="track"><i style="left:0;width:${lo * 10}%"></i><i class="${g.diff >= 0 ? 'g' : 'd'}" style="left:${lo * 10}%;width:${w * 10}%"></i></div><small>${g.then.toFixed(1)} at the start, ${g.now.toFixed(1)} now</small>`}</div>
    <div><span class="big">${signed(g.diff)}</span><small style="display:block">${g.diff === null ? 'not yet' : isClear(t, g.diff) ? (g.diff > 0 ? 'clear gain' : 'clear drop') : 'too close to call'}</small></div>
    <div class="rep"><div class="checks">${done.map((d) => `<i class="${d ? 'on' : ''}"></i>`).join('')}</div><small>${n} of 3 checks in<br>${sent} of ${t.players.length} reports sent</small></div>
  </${tag}>`;
}
