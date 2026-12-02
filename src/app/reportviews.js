// Report layouts shared by the app and the public share page (share.html). They take plain
// data and escape every string, so a shared link can't inject markup.

import { esc, pct, eff, fx, wpLine } from './ui.js';

const R = (i) => `R${i + 1}`;
const rate = (c) => (c && c.n ? c.won / c.n : NaN);

export function matchReportHTML(m, { season = null } = {}) {
  const setLine = m.sets.map((s) => `<span class="set-chip ${s[0] > s[1] ? 'won' : 'lost'}">${s[0]}–${s[1]}</span>`).join('');
  const rotRows = m.rot.map((r, i) => {
    const so = rate(r.so), bp = rate(r.bp);
    const sso = season ? season.so[i] : NaN, sbp = season ? season.bp[i] : NaN;
    const d = (v, s) => (Number.isFinite(v) && Number.isFinite(s) ? `<small class="${v >= s ? 'up' : 'down'}">${v >= s ? '+' : '−'}${Math.abs(100 * (v - s)).toFixed(0)}</small>` : '');
    return `<tr><td><b>${R(i)}</b></td><td class="num">${r.so.n ? `${r.so.won}/${r.so.n}` : '—'}</td><td class="num">${pct(so, 0)} ${d(so, sso)}</td><td class="num">${r.bp.n ? `${r.bp.won}/${r.bp.n}` : '—'}</td><td class="num">${pct(bp, 0)} ${d(bp, sbp)}</td></tr>`;
  }).join('');
  const best = m.rot.map((r, i) => ({ i, v: rate(r.so) })).filter((x) => Number.isFinite(x.v) && m.rot[x.i].so.n >= 4).sort((a, b) => b.v - a.v);
  const swing = (s) => `<li><b>${s.delta >= 0 ? '+' : '−'}${Math.abs(100 * s.delta).toFixed(1)} pts</b> — set ${s.set} at ${s.a}–${s.b}, ${s.weWon ? 'we won' : 'they won'} the rally ${s.serving === 'us' ? 'on our serve' : 'on their serve'} in ${R(s.rot)}</li>`;
  const run = (r, who) => (r.len ? `<li>${who}: <b>${r.len} straight</b> starting at ${r.a}–${r.b} in set ${r.set} (${R(r.rot)})</li>` : '');
  return `
    <div class="report">
      <div class="report-head">
        <div class="report-result ${m.result === 'W' ? 'won' : 'lost'}">${m.result === 'W' ? 'WIN' : 'LOSS'}</div>
        <div><div class="report-title">${esc(m.team)} vs ${esc(m.opponent)}</div><div class="report-sub">${esc(m.date)} · ${m.setsUs}–${m.setsThem} · ${m.rallies} rallies</div><div class="sets">${setLine}</div></div>
      </div>
      <section class="report-block"><h3>Win probability, rally by rally</h3>${wpLine([m.preMatch ?? 0.5, ...m.series], { setBreaks: m.breaks })}</section>
      <div class="report-grid">
        <section class="report-block"><h3>Rotation by rotation</h3>
          <div class="scroll-x"><table class="tbl"><thead><tr><th></th><th class="num">Side-out</th><th class="num">%</th><th class="num">On serve</th><th class="num">%</th></tr></thead><tbody>${rotRows}</tbody></table></div>
          ${season ? '<p class="note">Small numbers compare tonight with the season estimate, in percentage points.</p>' : ''}
        </section>
        <section class="report-block"><h3>Turning points</h3><ul class="report-list">${m.swings.map(swing).join('')}</ul>
          <h3>Runs</h3><ul class="report-list">${run(m.runs.us, 'Us')}${run(m.runs.them, 'Them')}</ul>
          ${best.length ? `<h3>Takeaways</h3><ul class="report-list"><li>Best side-out rotation tonight: <b>${R(best[0].i)}</b> (${pct(best[0].v, 0)}).</li><li>Needs work: <b>${R(best[best.length - 1].i)}</b> (${pct(best[best.length - 1].v, 0)}).</li></ul>` : ''}
        </section>
      </div>
    </div>`;
}

export function scoutReportHTML(sum, opponentName) {
  const rows = sum.rots.map((r) => `<tr>
      <td><b>${R(r.rot)}</b></td>
      <td class="num">${pct(r.so, 0)} <small>${r.soN}</small></td>
      <td class="num">${pct(r.bp, 0)} <small>${r.bpN}</small></td>
      <td>${r.target ? `<b>${esc(r.target.name)}</b> <small>#${esc(r.target.num)} · ${fx(r.target.raw)} on ${r.target.n}</small>${r.targetGain > 0.004 ? ` <span class="badge ok">−${(100 * r.targetGain).toFixed(1)} SO pts</span>` : ''}` : '<small>Not enough receptions</small>'}</td>
      <td>${r.primary ? `<b>${esc(r.primary.name)}</b> <small>${pct(r.primary.share, 0)} of swings · ${eff(r.primary.eff)}</small>` : '—'}</td>
    </tr>`).join('');
  const servers = sum.topServers.slice(0, 4).map((s) => `<li><b>${esc(s.name)}</b> — ${pct(s.aceRate, 0)} aces, ${pct(s.errRate, 0)} errors on ${s.att} serves</li>`).join('');
  return `
    <div class="report">
      <div class="report-head"><div class="report-result scout">SCOUT</div>
        <div><div class="report-title">${esc(opponentName)}</div><div class="report-sub">From ${sum.matches} match${sum.matches === 1 ? '' : 'es'} of DataVolley data · team pass average ${fx(sum.teamPassAvg)} · side-out ${pct(sum.soAll, 0)}</div></div>
      </div>
      ${sum.weakest ? `<section class="report-block callout"><b>Attack plan:</b> their weakest receive rotation is <b>${R(sum.weakest.rot)}</b> (${pct(sum.weakest.so, 0)} side-out)${sum.weakest.target ? `; serve <b>${esc(sum.weakest.target.name)}</b> there` : ''}. ${sum.rots.filter((r) => r.primary && r.primary.share >= 0.45).map((r) => `In ${R(r.rot)} they set <b>${esc(r.primary.name)}</b> ${pct(r.primary.share, 0)} of the time, so commit the block.`).slice(0, 2).join(' ')}</section>` : ''}
      <section class="report-block"><h3>By rotation</h3>
        <div class="scroll-x"><table class="tbl"><thead><tr><th>Their rot.</th><th class="num">Side-out</th><th class="num">On serve</th><th>Serve target</th><th>Go-to attacker</th></tr></thead><tbody>${rows}</tbody></table></div>
        <p class="note">Serve target: their weakest passer in that rotation, adjusted for how few balls each passed. The green number estimates how much their side-out drops when that player passes instead of their average passer.</p>
      </section>
      ${servers ? `<section class="report-block"><h3>Dangerous servers</h3><ul class="report-list">${servers}</ul></section>` : ''}
    </div>`;
}
