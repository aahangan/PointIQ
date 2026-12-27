import { getState, update, team, opponent, can } from '../store.js';
import { esc, toast } from '../ui.js';
import { summarizeReport } from '../../engine/scout.js';
import { scoutReportHTML } from '../reportviews.js';
import { cloud, share } from '../cloud.js';
import { shareDialog } from './sharing.js';
import { simulateDVW } from '../../engine/dvwsim.js';
import { parseDVW } from '../../engine/importers.js';
import { reportFromDVW, mergeReports } from '../../engine/scout.js';
import { demoDVWTeams } from '../demo.js';

export default {
  id: 'scout',
  title: 'Scouting report',
  feature: 'scout-report',
  lede: 'Who to serve and who to block in every one of their rotations.',
  render(root) {
    const s = getState();
    const opp = opponent();
    const withReports = s.opponents.filter((o) => o.report);
    const sum = opp?.report ? summarizeReport(opp.report) : null;
    root.innerHTML = `
      <header class="page-head"><div><p class="eyebrow">${esc(team().name)} · opponent scouting</p><h1>Scouting report</h1></div>
        <div class="row no-print">
          <select data-on-change="pick" aria-label="Opponent">${s.opponents.map((o) => `<option value="${o.id}"${o.id === s.activeOpponent ? ' selected' : ''}>${esc(o.name)}${o.report ? ` (${o.report.matches} match${o.report.matches === 1 ? '' : 'es'})` : ''}</option>`).join('')}</select>
          ${sum ? `<button class="btn" data-action="print">Print</button>${can('share-links') ? '<button class="btn btn-primary" data-action="share">Share with staff</button>' : ''}` : ''}
        </div></header>
      ${sum ? `<section class="panel">${scoutReportHTML(sum, opp.name.replace(/^Opponent:\s*/, ''))}</section>
        <p class="note no-print">Add more of their matches on the <a href="#data">Import</a> page — reports from several matches merge automatically, and serve targets get more reliable with every file.</p>`
      : `<section class="panel"><p>Drop one or more of <b>${esc(opp?.name || 'your opponent')}</b>’s DataVolley (.dvw) files on the <a href="#data">Import</a> page. PointIQ builds the report: their side-out and serving in each rotation, the passer to serve in each rotation, the hitter they set most, and their most dangerous servers.</p>
          <div class="row"><a class="btn btn-primary" href="#data">Import their match</a><button class="btn" data-action="demo">See a sample report</button></div>
          ${withReports.length ? `<p class="note">Opponents with reports: ${withReports.map((o) => esc(o.name)).join(', ')}.</p>` : ''}</section>`}`;
  },
  actions: {
    print: () => window.print(),
    demo: () => {
      const { home, visiting } = demoDVWTeams();
      let rep = null;
      for (const seed of [11, 12, 13]) rep = mergeReports(rep, reportFromDVW(parseDVW(simulateDVW({ home, visiting, seed }).text), 'visiting'));
      update((s) => {
        let o = s.opponents.find((x) => x.name === 'Coastal State (sample scout)');
        if (!o) { o = { id: 'opp-scout-demo', name: 'Coastal State (sample scout)', source: 'demo', so: [0.63, 0.57, 0.6, 0.55, 0.61, 0.59], bp: [0.41, 0.36, 0.43, 0.38, 0.4, 0.37] }; s.opponents.push(o); }
        o.report = rep; s.activeOpponent = o.id;
      });
      toast('Sample report built from 3 simulated matches');
    },
    share: async () => {
      const opp = opponent();
      if (!opp?.report) return;
      if (!cloud.enabled || !cloud.me) return shareDialog(null, 'Share links need a PointIQ account. In the demo, use Print to save this report as a PDF and send that.');
      try { const r = await share('scout', `Scouting report: ${opp.name}`, { opponent: opp.name, summary: summarizeReport(opp.report) }); shareDialog(r.url); }
      catch (e) { toast(e.message, 'err'); }
    },
  },
  changes: {
    pick: (el) => update((s) => { s.activeOpponent = el.value; }),
  },
};
