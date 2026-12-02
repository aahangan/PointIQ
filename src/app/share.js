// Public, read-only report page: /r/<token>. No login; data comes from /api/shares/<token>.
import { esc } from './ui.js';
import { matchReportHTML, scoutReportHTML } from './reportviews.js';

const root = document.getElementById('share');
const token = location.pathname.split('/').filter(Boolean).pop();

function cta(org) {
  return `<footer class="share-cta"><div><b>Made with PointIQ</b> by ${esc(org)}. Rotation analytics, live win probability and scouting reports for volleyball programs.</div><a class="btn btn-primary" href="/">See PointIQ</a></footer>`;
}

fetch(`/api/shares/${encodeURIComponent(token)}`)
  .then(async (r) => { const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || 'This report link isn’t available.'); return d; })
  .then((d) => {
    document.title = d.title;
    const body = d.kind === 'match' ? matchReportHTML(d.payload.match, { season: d.payload.season }) : scoutReportHTML(d.payload.summary, d.payload.opponent);
    root.innerHTML = `<header class="share-head"><a class="brand" href="/"><span class="brand-mark" aria-hidden="true"></span><span class="brand-word">Point<b>IQ</b></span></a><span class="note">Shared by ${esc(d.org)} · ${new Date(d.created_at * 1000).toLocaleDateString()}</span></header>
      <section class="panel">${body}</section>${cta(d.org)}`;
  })
  .catch((e) => { root.innerHTML = `<section class="panel"><h1>Report unavailable</h1><p>${esc(e.message)}</p><a class="btn" href="/">Go to PointIQ</a></section>`; });
