import test from 'node:test';
import assert from 'node:assert/strict';
import { canConfirm, containersTitle, defaultChecked, imagesTitle, phraseMatches } from '../js/danger.js';

test('phrase must match exactly', () => {
  assert.equal(phraseMatches('prune containers', 'prune containers'), true);
  assert.equal(phraseMatches('Prune containers', 'prune containers'), false);
  assert.equal(phraseMatches('prune containers ', 'prune containers'), false);
  assert.equal(phraseMatches('', ''), false);
});

test('registry containers are unchecked by default', () => {
  assert.equal(defaultChecked({ inRegistry: true }), false);
  assert.equal(defaultChecked({ inRegistry: false }), true);
});

test('confirm needs phrase and, for containers, a selection', () => {
  const base = { phrase: 'prune containers', input: 'prune containers', needsSelection: true, checkedCount: 2 };
  assert.equal(canConfirm(base), true);
  assert.equal(canConfirm({ ...base, checkedCount: 0 }), false);
  assert.equal(canConfirm({ ...base, input: 'prune' }), false);
  assert.equal(canConfirm({ ...base, needsSelection: false, checkedCount: 0 }), true);
});

test('titles pluralise', () => {
  assert.equal(containersTitle(1), 'Remove 1 stopped container?');
  assert.equal(containersTitle(7), 'Remove 7 stopped containers?');
  assert.equal(imagesTitle(3), 'Remove 3 dangling images?');
});
