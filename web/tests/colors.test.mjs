import test from 'node:test';
import assert from 'node:assert/strict';
import { PALETTE, assignColor, barSegments, initials, stateCounts, statusPill } from '../js/colors.js';

// --- Fixtures ---

const running = { state: 'running', health: '', exitCode: 0, status: 'Up 1 hour' };
const stopped = { state: 'exited', health: '', exitCode: 0, status: 'Exited (0) 1 hour ago' };
const failed = { state: 'exited', health: '', exitCode: 1, status: 'Exited (1) 1 hour ago' };
const unhealthy = { state: 'running', health: 'unhealthy', exitCode: 0, status: 'Up 1 hour' };

// --- Color assignment ---

test('color assignment is stable and inside the palette', () => {
  const first = assignColor({ name: 'my-app' });
  assert.deepEqual(first, assignColor({ name: 'my-app' }));
  assert.equal(PALETTE[first.name], first.hue);
});

test('registry color overrides the hash', () => {
  assert.deepEqual(assignColor({ name: 'my-app', appColor: 'pink' }), { name: 'pink', hue: 345 });
});

test('unknown registry color is ignored', () => {
  assert.deepEqual(assignColor({ name: 'my-app', appColor: 'chartreuse' }), assignColor({ name: 'my-app' }));
});

test('standalone group is neutral', () => {
  assert.equal(assignColor({ name: 'Standalone', standalone: true, appColor: 'blue' }), null);
});

test('hash spreads names over several colors', () => {
  const used = new Set(['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa'].map((name) => assignColor({ name }).name));
  assert.ok(used.size >= 4);
});

test('initials', () => {
  assert.equal(initials('my-app'), 'MA');
  assert.equal(initials('web_portal'), 'WP');
  assert.equal(initials('blog'), 'BL');
  assert.equal(initials('x'), 'X');
});

// --- Status pill ---

test('status pill derivation', () => {
  assert.deepEqual(statusPill([]), { kind: 'notcreated', label: 'Not created', icon: 'dashed' });
  assert.equal(statusPill([running, running]).label, 'Running 2/2');
  assert.equal(statusPill([running, stopped, stopped]).label, 'Partial 1/3');
  assert.equal(statusPill([stopped, stopped]).kind, 'stopped');
  assert.equal(statusPill([running, failed, failed]).label, 'Errors 2');
  assert.equal(statusPill([running, unhealthy]).kind, 'errors');
});

test('errors win over partial', () => {
  assert.equal(statusPill([running, stopped, failed]).kind, 'errors');
});

test('state bar segments are proportional', () => {
  const counts = stateCounts([running, running, stopped, failed]);
  assert.deepEqual(counts, { running: 2, stopped: 1, error: 1, total: 4 });
  const segments = barSegments(counts);
  assert.deepEqual(segments.map((s) => s.percent), [50, 25, 25]);
  assert.deepEqual(barSegments(stateCounts([])), []);
});
