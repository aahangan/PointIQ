import { update, team, activeProfile, can } from '../store.js';
import { esc, toast } from '../ui.js';
import { matchReportHTML } from '../reportviews.js';
import { matchTitle } from '../matches.js';
import { cloud, share } from '../cloud.js';
import { shareDialog } from './sharing.js';

let open = null;

export default {
  id: 'reports',
  title: 'Match reports',
  feature: 'match-reports',
  lede: 'A report for every tracked match, ready to share with players and staff.',
  render(root) {
    const t = team();
    const matches = t.matches || [];
    const sel = matches.find((m) => m.id === open) || matches[0];
    root.innerHTML = `
      <header class="page-head"><div><p class="eyebrow">${esc(t.name)} · ${matches.length} match${matches.length === 1 ? '' : 'es'}</p><h1>Match reports</h1></div>
        ${sel ? `<div class="row no-print"><button class="btn" data-action="print">Print</button>${can('share-links') ? `<button class="btn btn-primary" data-action="share">Share with team</button>` : ''}</div>` : ''}</header>
      ${matches.length ? `
        <div class="report-tabs no-print" role="tablist">${matches.slice(0, 12).map((m) => `<button role="tab" aria-selected="${m.id === sel.id}" class="report-tab${m.id === sel.id ? ' on' : ''}" data-action="open" data-id="${m.id}"><b>${m.result}</b> ${esc(m.opponent)} <small>${m.setsUs}–${m.setsThem} · ${esc(m.date)}</small></button>`).join('')}</div>
        <section class="panel">${matchReportHTML(sel, { season: activeProfile(t).profile })}</section>
        <p class="no-print"><button class="btn btn-ghost btn-sm danger" data-action="del" data-id="${sel.id}">Delete this report</button></p>`
      : `<section class="panel"><p>Reports appear here after you track a match in the <a href="#live">Live tracker</a> and save it: set scores, the win-probability chart, every rotation's side-out and serving numbers against your season, the turning points, and the runs.</p><a class="btn btn-primary" href="#live">Track a match</a></section>`}`;
  },
  actions: {
    open: (el) => { open = el.dataset.id; document.dispatchEvent(new Event('pointiq:rerender')); },
    print: () => window.print(),
    del: (el) => { update(() => { const t = team(); t.matches = (t.matches || []).filter((m) => m.id !== el.dataset.id); }); open = null; toast('Report deleted'); },
    share: async () => {
      const t = team();
      const m = (t.matches || []).find((x) => x.id === open) || (t.matches || [])[0];
      if (!m) return;
      if (!cloud.enabled || !cloud.me) return shareDialog(null, 'Share links need a PointIQ account. In the demo, use Print to save this report as a PDF and send that.');
      try { const r = await share('match', matchTitle(m), { match: m, season: activeProfile(t).profile }); shareDialog(r.url); }
      catch (e) { toast(e.message, 'err'); }
    },
  },
};
