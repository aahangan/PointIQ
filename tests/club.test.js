// The club app's data rules: node --test tests/club.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleClub, teamGrowth, firstLast, checkDone, parsePlayers, reportData, cleanReport, cleanTeam, pack, unpack, emptyChecks } from '../club/core.js';
import { reportHTML } from '../club/report.js';

test('growth ignores players measured once', () => {
  const t = { players: [{ id: 'a' }, { id: 'b' }], checks: emptyChecks() };
  t.checks[0].scores = { a: { srv: 4 } };
  t.checks[1].scores = { a: { srv: 6 }, b: { srv: 10 } };
  assert.equal(teamGrowth(t).diff, 2);
  assert.equal(firstLast(t, 'b', 'srv').diff, null);
});
test('a zero score counts as measured', () => {
  const t = { players: [{ id: 'a' }], checks: emptyChecks() };
  t.checks[0].scores = { a: { srv: 0 } };
  assert.ok(checkDone(t, 0));
  assert.equal(firstLast(t, 'a', 'srv').now, 0);
});
test('rosters paste in the usual shapes', () => {
  const r = parsePlayers('Number\tName\n7 Maya L.\n#12 Jordan K.\nAva B., 3\n9\tNia S.\tOH\nZoe P.\n\n');
  assert.deepEqual(r.map((p) => [p.num, p.name]), [['7', 'Maya L.'], ['12', 'Jordan K.'], ['3', 'Ava B.'], ['9', 'Nia S.'], ['', 'Zoe P.']]);
});
test('a family link round-trips and holds one player only', async () => {
  const s = sampleClub(), t = s.teams[0], r = reportData(s.club, t, t.players[0]);
  const link = await pack(r);
  assert.deepEqual(cleanReport(await unpack(link)), r);
  assert.ok(!JSON.stringify(r).includes(t.players[1].name));
  assert.ok(link.length < 1500, `link is ${link.length} characters`);
});
test('a team link round-trips', async () => {
  const t = cleanTeam(sampleClub().teams[0]);
  assert.deepEqual(cleanTeam((await unpack(await pack({ team: t }))).team), t);
});
test('hostile or broken links cannot inject markup', async () => {
  const r = cleanReport({ k: 'report', name: '<img src=x onerror=alert(1)>', club: '"><script>', color: 'red;}</style>', s: { srv: ['<b>', 99, -4] }, focus: '__proto__', dates: ['<i>'] });
  const h = reportHTML(r);
  assert.ok(!/<img|<script|<\/style|<i>/.test(h));
  assert.deepEqual(r.s.srv, [null, 10, 0]);
  assert.equal(await unpack('not-a-link'), null);
});

import { totals, growthSE, isClear, clubSeason, noteSkills, STARTERS } from '../club/core.js';
test('totals compare only checks with the same skills', () => {
  assert.deepEqual(totals({ srv: [4, null, 8], pas: [4, 5, 6] }), { of: 20, cols: [{ i: 0, v: 8 }, { i: 2, v: 14 }] });
  assert.deepEqual(totals({ srv: [null, null, null] }), { of: 0, cols: [] });
  assert.deepEqual(totals({ srv: [4, 6, null], pas: [5, null, null] }), { of: 10, cols: [{ i: 0, v: 4 }, { i: 1, v: 6 }] });
});
test('luck alone rarely counts as a clear gain', () => {
  let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let hits = 0; const N = 2000;
  for (let k = 0; k < N; k++) {
    const t = { players: Array.from({ length: 10 }, (_, i) => ({ id: `p${i}` })), checks: emptyChecks() };
    for (const c of [0, 1]) for (const p of t.players) t.checks[c].scores[p.id] = Object.fromEntries(['srv', 'pas', 'atk', 'def'].map((id) => [id, Array.from({ length: 10 }, () => rnd() < 0.5).filter(Boolean).length]));
    if (isClear(t, teamGrowth(t).diff)) hits++;
  }
  assert.ok(hits / N > 0.02 && hits / N < 0.07, `false alarms: ${hits / N}`);
});
test('one player, unmeasured teams and the club summary do not break', () => {
  const t = { players: [{ id: 'a' }], checks: emptyChecks() };
  assert.equal(growthSE(t), null); assert.equal(isClear(t, null), false);
  assert.equal(clubSeason([t]).n, 0); assert.deepEqual(noteSkills(t, 'a'), { good: [], next: [] });
  const c = clubSeason(sampleClub().teams); assert.equal(c.n, 60); assert.ok(c.up <= 60);
});
test('sent sample reports have notes, and the Spanish report has no English labels', () => {
  const s = sampleClub();
  for (const t of s.teams) for (const p of t.players) if (p.copied) assert.ok(p.good && p.next, p.name);
  const h = reportHTML({ ...reportData(s.club, s.teams[0], s.teams[0].players[0]), good: '', next: '' }, 'es');
  assert.ok(!/Serving|Passing|Attacking|Defense|Approach|First check|Try at home|Coach /.test(h));
  assert.ok(Object.values(STARTERS).every((x) => x.good.length === 2 && x.next.length === 2));
});
test('the menu marks one page and links to all four', async () => {
  const { siteMenu } = await import('../club/rows.js');
  for (const on of ['report', 'coach', 'director', 'match']) { const h = siteMenu(on); assert.equal(h.match(/aria-current/g).length, 1); assert.equal(h.match(/<a href/g).length, 4); }
});
test('hidden parts stay hidden, so a family never sees the demo box', async () => {
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(new URL('../club/club.css', import.meta.url), 'utf8'), /\[hidden\]\{display:none!important\}/);
});
test('a saved club comes back after a reload, and only an old sample is replaced', async () => {
  const { openSaved } = await import('../club/core.js');
  const c = sampleClub(); c.club = { name: 'Real Club', color: '#123456', sample: false }; c.teams = [c.teams[0]];
  Object.assign(c.teams[0].players[0], { copied: true, good: '', next: '' });
  const s = openSaved(JSON.stringify(c)); assert.equal(s.club.name, 'Real Club'); assert.equal(s.teams.length, 1); assert.equal(s.teams[0].players.length, c.teams[0].players.length);
  const old = sampleClub(); old.teams.length = 2; Object.assign(old.teams[0].players[0], { copied: true, good: '', next: '' });
  assert.equal(openSaved(JSON.stringify(old)).teams.length, 6);
  for (const bad of [null, '', '{', '{}']) assert.ok(openSaved(bad).club.sample);
});
