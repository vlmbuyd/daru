import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LOCAL, resolveChoice, type ModelGroup} from '../src/modelChoice';
import {actionFor, DEFAULT_KEYS} from '../src/keys';

const groups: ModelGroup[] = [
  {id: 'local', label: '플롭', options: [LOCAL]},
  {id: 'claude', label: 'Claude', options: [{provider: 'claude', model: 'sonnet', label: 'Sonnet'}]},
];

test('the saved model is kept while the list loads and used once it arrives', () => {
  const saved = {provider: 'claude' as const, model: 'sonnet'};
  // Before the list loads, the choice is not replaced by 플롭.
  assert.equal(resolveChoice(saved, [groups[0]], false).provider, 'claude');
  assert.equal(resolveChoice(saved, groups, true).label, 'Sonnet');
  for (const provider of ['chatgpt', 'claude'] as const) {
    const missing = resolveChoice({provider, model: 'gone'}, groups, true);
    assert.equal(missing.provider, provider);
    assert.equal(missing.model, 'gone');
    assert.equal(missing.unavailable, true);
  }
  assert.equal(resolveChoice(LOCAL, groups, true), LOCAL);
});

test('view keys follow common calendar letters by physical key', () => {
  assert.equal(actionFor('KeyD', DEFAULT_KEYS), 'day');
  assert.equal(actionFor('KeyW', DEFAULT_KEYS), 'week');
  assert.equal(actionFor('KeyM', DEFAULT_KEYS), 'month');
  assert.equal(actionFor('KeyY', DEFAULT_KEYS), 'year');
  assert.equal(actionFor('KeyT', DEFAULT_KEYS), 'today');
  assert.equal(actionFor('KeyK', DEFAULT_KEYS), undefined);
  assert.equal(actionFor('ArrowLeft', DEFAULT_KEYS), undefined);
});
