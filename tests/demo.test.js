// The public demo has no server: nothing on it should point at one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import plans from '../src/app/views/plans.js';
import account from '../src/app/views/account.js';
import model from '../src/app/views/model.js';

const draw = (view, hostname) => {
  globalThis.location = { hostname };
  const root = {};
  view.render(root);
  delete globalThis.location;
  return root.innerHTML;
};

test('public demo: no dead links, terminal commands or buttons that need the model service', () => {
  const club = draw(plans, 'example.github.io');
  assert.ok(!club.includes('/#demo'));
  assert.ok(club.includes('href="club/report.html"'));
  assert.ok(!draw(account, 'example.github.io').includes('python'));
  const lab = draw(model, 'example.github.io');
  assert.match(lab, /available in this demo/);
  for (const a of ['check', 'demo', 'fit', 'evaluate', 'cross']) assert.ok(!lab.includes(`data-action="${a}"`), a);
  assert.ok(!lab.includes('python'));
});

test('opened on your own computer, the model lab keeps its controls', () => {
  const lab = draw(model, 'localhost');
  for (const a of ['check', 'demo', 'fit', 'evaluate', 'cross']) assert.ok(lab.includes(`data-action="${a}"`), a);
});
