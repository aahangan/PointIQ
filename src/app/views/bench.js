// Match-day bench card: one printable page with everything a coach needs on the clipboard.

import { getState, team, opponent, activeProfile, playerById } from '../store.js';
import { buildRotations } from '../../engine/lineup.js';
import { summarizeReport } from '../../engine/scout.js';
import { esc, pct } from '../ui.js';
import { summarize, bestStart, matchSettings } from './common.js';

export default {
  id: 'bench',
  title: 'Bench card',
  feature: 'bench-card',
  lede: 'One printable page for the clipboard: starts, servers, serve targets and timeout triggers.',
  render(root) {
    const s = getState(), t = team(), opp = opponent();
    const st = matchSettings();
    const { profile } = activeProfile(t);
    const built = buildRotations(t);
    const sum = summarize(profile, opp, st);
    const bs = bestStart(profile, opp, st);
    const scout = opp?.report ? summarizeReport(opp.report) : null;
    const weakSO = [...profile.so.keys()].sort((a, b) => profile.so[a] - profile.so[b]).slice(0, 2);
    const weakBP = profile.bp.indexOf(Math.min(...profile.bp));
    const name = (id) => esc(playerById(t, id)?.name || '?');
    const oppName = esc((opp?.name || 'League-average opponent').replace(/^Opponent:\s*/, ''));
    const subs = (t.subs || []).map((x) => `${x.mode === 'serve' ? 'Serve' : 'Back row'}: ${name(x.inId)} for ${name(x.outId)}`);
    if (t.libero?.id) subs.unshift(`Libero ${name(t.libero.id)}${t.libero.servesFor ? ` serves for ${name(t.libero.servesFor)}` : ''}`);

    root.innerHTML = `
      <header class="page-head no-print"><div><p class="eyebrow">${esc(t.name)} vs ${oppName}</p><h1>Bench card</h1></div>
        <div class="row"><a class="btn" href="#match">Change format or opponent</a><button class="btn btn-primary" data-action="print">Print bench card</button></div></header>
      <section class="panel bench">
        <div class="bench-head">
          <div><div class="bench-title">${esc(t.name)} vs ${oppName}</div><div class="bench-sub">${new Date().toLocaleDateString()} · best of ${st.bestOf} · sets to ${st.target}, deciding set to ${st.decidingTarget}</div></div>
          <div class="bench-kpis"><div><span>Match win</span><b>${pct(sum.match, 0)}</b></div><div><span>Per set</span><b>${pct(sum.set, 0)}</b></div><div><span>Start in</span><b>R${bs.best + 1}</b></div></div>
        </div>
        <div class="bench-grid">
          <div>
            <h3>Our rotations</h3>
            <table class="tbl bench-tbl"><thead><tr><th>Rot.</th><th>Server</th><th class="num">Side-out</th><th class="num">On serve</th><th>Note</th></tr></thead><tbody>
            ${built.rotations.map((r, i) => `<tr class="${weakSO.includes(i) ? 'warn-row' : ''}"><td><b>R${i + 1}</b></td><td>${name(r.server)}</td><td class="num">${pct(profile.so[i], 0)}</td><td class="num">${pct(profile.bp[i], 0)}</td><td>${weakSO[0] === i ? 'Weakest receive — timeout trigger' : weakSO[1] === i ? 'Second-weakest receive' : weakBP === i ? 'Weakest serving rotation' : bs.best === i ? 'Best start' : ''}</td></tr>`).join('')}
            </tbody></table>
            ${subs.length ? `<h3>Personnel</h3><ul class="bench-list">${subs.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}
          </div>
          <div>
            <h3>Their rotations</h3>
            <table class="tbl bench-tbl"><thead><tr><th>Rot.</th><th class="num">Side-out</th><th>Serve</th><th>Block</th></tr></thead><tbody>
            ${[0, 1, 2, 3, 4, 5].map((i) => { const r = scout?.rots[i]; return `<tr><td><b>R${i + 1}</b></td><td class="num">${pct(r?.soN ? r.so : opp?.so?.[i], 0)}</td><td>${r?.target ? esc(r.target.name) : '—'}</td><td>${r?.primary ? `${esc(r.primary.name)} <small>${pct(r.primary.share, 0)}</small>` : '—'}</td></tr>`; }).join('')}
            </tbody></table>
            ${scout ? '' : '<p class="note">Import their DataVolley file to fill in serve targets and go-to hitters.</p>'}
            <h3>Timeout triggers</h3>
            <ul class="bench-list">
              <li>They score <b>2 straight</b> while we receive in <b>R${weakSO[0] + 1}</b> or <b>R${weakSO[1] + 1}</b>.</li>
              <li>Any <b>3-point run</b> against us in a set's last 10 points.</li>
              <li>Before we rotate into <b>R${weakSO[0] + 1}</b> late in a close set (within 2, past 20).</li>
            </ul>
          </div>
        </div>
        <p class="bench-foot">PointIQ · rotation odds from ${esc(activeProfile(t).source === 'fitted' ? 'rally-learned model' : activeProfile(t).source === 'hier' ? 'multi-season model' : activeProfile(t).source === 'observed' ? 'this season’s data' : 'player model')}</p>
      </section>`;
  },
  actions: { print: () => window.print() },
};
