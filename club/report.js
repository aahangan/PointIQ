// The family report. The landing page, the app preview, the shared link and the picture all come from here.
import { DRILLS, CHECKS, esc, okColor, inkOn, niceDate, firstLast, totals } from './core.js';

const EN = {
  loc: 'en-US', skill: Object.fromEntries(DRILLS.map((d) => [d.id, [d.name, d.made, d.home]])), checks: CHECKS.map((c) => `${c} check`),
  coach: 'Coach', of: 'of', head2: (a, d1, b, d2, of) => (d1 && d2 && d1 !== d2 ? `${a} of ${of} tries made in ${d1}. ${b} in ${d2}.` : `${a} of ${of} tries made at the start. ${b} now.`),
  first: (n) => `${n}’s starting point`, stand: (n) => `Where ${n} stands this season`, none: (n) => `${n}’s first skills check is coming up`, who: 'This player',
  jump: (s, a, b) => `Biggest jump: ${s.toLowerCase()}, from ${a} to ${b}.`, tries: 'Ten tries at each skill.', same: 'Same',
  touch: 'Approach touch', up: 'up', k1: 'First check', k2: 'Gained since', good: 'What’s going well', next: 'Working on next', home: 'Try at home:',
  foot: 'Ten tries is a small sample, so a point up or down can be chance. Look at the season, not one day.', sample: 'Sample player.',
};
const ES = {
  loc: 'es-US', checks: ['Primera prueba', 'Mitad de temporada', 'Final'],
  skill: {
    srv: ['Saque', 'saques dentro de la cancha', 'Haz 20 saques contra una pared desde 15 pies (4.5 m), apuntando siempre al mismo punto. Cuenta cuántos dan en ese punto.'],
    pas: ['Recepción', 'recepciones al objetivo', 'Lanza el balón contra una pared y devuélvelo con los antebrazos 25 veces seguidas. Después de cada golpe, mantén los brazos quietos un momento.'],
    atk: ['Ataque', 'remates dentro de la cancha', 'Practica la carrera de remate sin balón, 10 veces, de lento a rápido. Termina cada una con equilibrio en los dos pies.'],
    def: ['Defensa', 'defensas jugables', 'Empieza en posición baja. Durante 2 minutos, pide que te rueden balones a la izquierda y a la derecha, y coloca los dos pies detrás de cada balón.'],
  },
  coach: 'Entrenador(a):', of: 'de', head2: (a, d1, b, d2, of) => (d1 && d2 && d1 !== d2 ? `${a} de ${of} intentos logrados en ${d1}. ${b} en ${d2}.` : `${a} de ${of} intentos logrados al inicio. ${b} ahora.`),
  first: (n) => `El punto de partida de ${n}`, stand: (n) => `Así va ${n} esta temporada`, none: (n) => `Pronto será la primera prueba de ${n}`, who: 'esta persona',
  jump: (s, a, b) => `Mayor avance: ${s.toLowerCase()}, de ${a} a ${b}.`, tries: 'Diez intentos en cada habilidad.', same: 'Igual',
  touch: 'Alcance de ataque', up: 'subió', k1: 'Primera prueba', k2: 'Avance desde entonces', good: 'Lo que va bien', next: 'Lo que sigue', home: 'Para practicar en casa:',
  foot: 'Diez intentos son pocos, así que un punto más o menos puede ser casualidad. Mira la temporada, no un solo día.', sample: 'Datos de ejemplo.',
};
export const words = (lang) => (lang === 'es' ? ES : EN);

const asTeam = (r) => ({ checks: r.dates.map((date, i) => ({ date, scores: { p: Object.fromEntries(Object.entries(r.s).map(([k, v]) => [k, v[i]])) } })) });
const ft = (n) => `${Math.floor(n / 12)}′ ${n % 12}″`;
const change = (d, L) => (d === null ? '' : d > 0 ? `+${d}` : d === 0 ? L.same : `−${-d}`);

export function pips(then, now) {
  const base = then === null ? now : Math.min(then, now);
  return `<span class="pips" aria-hidden="true">${Array.from({ length: 10 }, (_, i) => `<i class="${i < base ? 'on' : i < now ? 'new' : i < (then ?? 0) ? 'was' : ''}" style="--i:${i}"></i>`).join('')}</span>`;
}

// What the report says, worked out once for both the page and the picture.
function story(r, L) {
  const t = asTeam(r), who = r.name.split(' ')[0] || L.who;
  const rows = DRILLS.map((d) => ({ id: d.id, name: L.skill[d.id][0], made: L.skill[d.id][1], ...firstLast(t, 'p', d.id) })).filter((x) => x.now !== null);
  const { of, cols } = totals(r.s), a = cols[0], b = cols[cols.length - 1];
  const month = (c) => niceDate(r.dates[c.i], L.loc, { month: 'long' });
  const grew = cols.length > 1 && b.v > a.v;
  const best = rows.filter((x) => x.diff > 0).sort((x, y) => y.diff - x.diff)[0];
  return {
    rows, of, cols, touch: firstLast(t, 'p', 'touch'), who,
    head: !rows.length ? L.none(who) : grew ? L.head2(a.v, month(a), b.v, month(b), of) : rows.some((x) => x.diff !== null) ? L.stand(who) : L.first(who),
    sub: rows.length ? [best && L.jump(best.name, best.then, best.now), L.tries].filter(Boolean).join(' ') : '',
    when: (c) => niceDate(r.dates[c.i], L.loc) || L.checks[c.i],
  };
}

// The season as a ball in flight: one point per check. The line underneath is zero, the best check is the top.
function points(cols, w, top, bottom, pad) {
  const max = Math.max(1, ...cols.map((c) => c.v));
  return cols.map((c, k) => ({ ...c, x: pad + (k * (w - 2 * pad)) / (cols.length - 1), y: bottom - (c.v / max) * (bottom - top) }));
}
// Control points for one smooth curve through every check.
const curve = (P) => P.slice(1).map((p, k) => {
  const a = P[k], before = P[k - 1] || a, after = P[k + 2] || p;
  return [a.x + (p.x - before.x) / 6, a.y + (p.y - before.y) / 6, p.x - (after.x - a.x) / 6, p.y - (after.y - a.y) / 6, p.x, p.y];
});
const BALL = 'M0 0C1-5 5-10 10-12M3 3C5-2 8-6 13-8M5 7C7 2 10-1 15-3';
function flight(st) {
  if (st.cols.length < 2) return '';
  const P = points(st.cols, 440, 44, 146, 34), end = P[P.length - 1];
  const d = `M${P[0].x} ${P[0].y}` + curve(P).map((c) => `C${c.map((v) => v.toFixed(1)).join(' ')}`).join('');
  return `<svg class="flight" viewBox="0 0 440 178" role="img" aria-label="${esc(st.cols.map((c) => `${st.when(c)}: ${c.v}/${st.of}`).join(', '))}">
    <path d="M10 150H430" stroke="currentColor" stroke-width="2" opacity=".45"/><path class="arc" pathLength="1" d="${d}" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round"/>
    ${P.map((p, k) => `${k < P.length - 1 ? `<circle cx="${p.x}" cy="${p.y}" r="6" fill="currentColor"/>` : ''}<text x="${p.x}" y="${p.y - (k === P.length - 1 ? 21 : 14)}" text-anchor="middle" class="v">${p.v}</text><text x="${p.x}" y="171" text-anchor="middle" class="d">${esc(st.when(p))}</text>`).join('')}
    <g transform="translate(${end.x} ${end.y})"><circle r="15" fill="#ffd23f" stroke="#17308f" stroke-width="1.5"/><g fill="none" stroke="#17308f" stroke-width="1.3">${[0, 120, 240].map((a) => `<path transform="rotate(${a}) scale(.9)" d="${BALL}"/>`).join('')}</g></g></svg>`;
}

export function reportHTML(r, lang = 'en') {
  const L = words(lang), st = story(r, L), { rows, touch } = st;
  const home = L.skill[r.focus]?.[2];
  return `<article class="report" lang="${lang === 'es' ? 'es' : 'en'}" style="--club:${okColor(r.color)};--on:${inkOn(r.color)}">
    <header>
      <div class="r-club">${esc(r.club)}</div>
      <div class="r-who"><h2>${esc(r.name)}</h2>${r.num ? `<b class="r-num">${esc(r.num)}</b>` : ''}</div>
      <div class="r-meta">${[r.team, r.coach && `${L.coach} ${r.coach}`, r.season].filter(Boolean).map(esc).join(' · ')}</div>
      ${flight(st)}
    </header>
    <div class="r-body">
      <h3 class="r-head">${esc(st.head)}</h3>
      ${st.sub ? `<p class="r-when">${esc(st.sub)}</p>` : ''}
      ${rows.map((x, k) => `<div class="r-row" style="--k:${k}"><div><b>${x.name}</b><span>${x.now} ${L.of} 10 ${x.made}</span></div>${pips(x.then, x.now)}<em class="${x.diff > 0 ? 'up' : ''}">${change(x.diff, L)}</em></div>`).join('')}
      ${touch.now !== null ? `<div class="r-touch"><b>${L.touch}</b><span>${ft(touch.now)}${touch.diff > 0 ? `, ${L.up} ${touch.diff}″` : ''}</span></div>` : ''}
      ${rows.some((x) => x.diff > 0) ? `<p class="r-key"><i class="on"></i> ${L.k1} <i class="new"></i> ${L.k2}</p>` : ''}
      ${r.good ? `<section><h4>${L.good}</h4><p>${esc(r.good)}</p></section>` : ''}
      ${r.next || home ? `<section><h4>${L.next}</h4>${r.next ? `<p>${esc(r.next)}</p>` : ''}${home ? `<p class="r-home"><b>${L.home}</b> ${home}</p>` : ''}</section>` : ''}
      <footer>${L.foot}${r.sample ? ` <b>${L.sample}</b>` : ''}</footer>
    </div></article>`;
}

// A 1080 × 1350 picture of the numbers for families to keep or post. Coach notes stay off it.
export async function reportPicture(r, lang = 'en') {
  const L = words(lang), st = story(r, L), W = 1080, H = 1350, M = 80;
  await Promise.all(['800 90px Archivo', '600 32px Archivo'].map((f) => document.fonts.load(f))).catch(() => {});
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = c.getContext('2d');
  const color = okColor(r.color), on = inkOn(r.color), F = 'Archivo, "Helvetica Neue", Arial, sans-serif';
  const txt = (s, x, y, size, weight = 600, fill = on, align = 'left', max = W - 2 * M) => {
    g.fillStyle = fill; g.textAlign = align; g.font = `${weight} ${size}px ${F}`;
    while (g.measureText(s).width > max && size > 18) g.font = `${weight} ${size -= 2}px ${F}`;
    g.fillText(s, x, y);
  };
  const dot = (x, y, rad, fill) => { g.fillStyle = fill; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill(); };
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  g.fillStyle = color; g.fillRect(0, 0, W, 740);
  txt(r.club, M, 110, 38, 650);
  txt(r.name, M, 222, 104, 850, on, 'left', r.num ? 700 : W - 2 * M);
  if (r.num) txt(r.num, W - M, 226, 150, 850, on, 'right', 220);
  txt([r.team, r.season].filter(Boolean).join(' · '), M, 282, 34);
  if (st.cols.length > 1) {
    const P = points(st.cols, W, 430, 650, 140), end = P[P.length - 1];
    g.strokeStyle = on; g.globalAlpha = 0.45; g.lineWidth = 4; g.beginPath(); g.moveTo(M, 654); g.lineTo(W - M, 654); g.stroke(); g.globalAlpha = 1;
    g.lineWidth = 8; g.lineCap = 'round'; g.beginPath(); g.moveTo(P[0].x, P[0].y);
    curve(P).forEach((c) => g.bezierCurveTo(...c)); g.stroke();
    P.forEach((p, k) => { if (k < P.length - 1) dot(p.x, p.y, 14, on); txt(String(p.v), p.x, p.y - (k === P.length - 1 ? 54 : 34), 60, 850, on, 'center'); txt(st.when(p), p.x, 704, 30, 600, on, 'center', 280); });
    g.save(); g.translate(end.x, end.y); g.scale(2.6, 2.6); dot(0, 0, 15, '#ffd23f'); g.strokeStyle = '#17308f'; g.lineWidth = 1.4; g.beginPath(); g.arc(0, 0, 15, 0, 7); g.stroke();
    for (let k = 0; k < 3; k++) { g.save(); g.rotate((k * 2 * Math.PI) / 3); g.scale(0.9, 0.9); g.stroke(new Path2D(BALL)); g.restore(); } g.restore();
  }
  txt(st.head, M, 832, 56, 800, '#131a33');
  st.rows.forEach((x, k) => {
    const y = 918 + k * 92, base = x.then === null ? x.now : Math.min(x.then, x.now);
    txt(x.name, M, y + 12, 36, 700, '#131a33', 'left', 230);
    for (let i = 0; i < 10; i++) dot(355 + i * 54, y, 21, i < base ? '#2446c8' : i < x.now ? '#f4793b' : '#e6e9f3');
    txt(change(x.diff, L), W - M, y + 14, 40, 800, x.diff > 0 ? '#b8410a' : '#59617c', 'right', 110);
  });
  txt(L.tries + (r.sample ? ` ${L.sample}` : ''), M, 1292, 28, 500, '#59617c');
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}
