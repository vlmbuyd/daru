import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank, progressByDate, progressLevel, rangeProgress, rangeTitle, shiftAnchor, streaks, visibleDates, yearDates, type Item} from '../src/domain';
import {endSwipe, idleSwipe, stepSwipe, SWIPE_QUIET} from '../src/swipe';

const task = (date: string, done: boolean, extra: Partial<Item> = {}): Item => ({...blank(date), title: '샘플', kind: 'task', done, ...extra});

test('completion counts dated tasks only, not events or notes', () => {
  const items = [
    task('2026-12-01', true), task('2026-12-01', false), task('2026-12-01', true),
    task('2026-12-01', true, {kind: 'event'}), task('2026-12-01', false, {kind: 'note'}), task('', true),
  ];
  const at = progressByDate(items);
  assert.deepEqual(at('2026-12-01'), {total: 3, done: 2, rate: 67});
  assert.deepEqual(at('2026-12-02'), {total: 0, done: 0, rate: 0});
  assert.deepEqual(rangeProgress(items, ['2026-12-01', '2026-12-02']), {total: 3, done: 2, rate: 67});
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(n => progressLevel({total: n ? 6 : 0, done: Math.max(0, n === 5 ? 6 : n - 1), rate: 0})).length, 6);
  assert.equal(progressLevel({total: 0, done: 0, rate: 0}), 0);
  assert.equal(progressLevel({total: 3, done: 0, rate: 0}), 1);
  assert.equal(progressLevel({total: 3, done: 3, rate: 100}), 5);
});

test('streaks skip empty days and leave today open', () => {
  const items = [task('2026-12-01', true), task('2026-12-03', true), task('2026-12-04', false), task('2026-12-05', true), task('2026-12-06', false)];
  const dates = yearDates('2026');
  assert.deepEqual(streaks(dates, progressByDate(items), '2026-12-06'), {current: 1, best: 2});
});

test('year view covers leap years and moves one year at a time', () => {
  assert.equal(yearDates('2026').length, 365);
  assert.equal(yearDates('2028').length, 366);
  assert.equal(visibleDates('year', '2026-06-15')[0], '2026-01-01');
  assert.equal(shiftAnchor('year', '2026-06-15', 1), '2027-06-15');
  assert.equal(shiftAnchor('year', '2028-02-29', 1), '2029-02-28');
  assert.equal(rangeTitle('year', '2026-06-15'), '2026년');
});

test('a swipe moves as many steps as it travelled, rounded, and can come back', () => {
  const s = idleSwipe(), unit = 100;
  const moves: number[] = [];
  const feed = (dx: number, t: number) => { const r = stepSwipe(s, dx, 0, t, unit); if (r.type === 'track' && r.move) moves.push(r.move); };
  // Fingers moving left (deltaX > 0): the first step comes at half a unit.
  feed(30, 0); assert.deepEqual(moves, []);
  feed(30, 16); assert.deepEqual(moves, [1]);
  // A long swipe and its momentum keep going, one step per unit.
  for (let t = 32; t <= 32 + 16 * 9; t += 16) feed(30, t);
  assert.equal(s.steps, 4); // 360px → 4 steps
  // Reversing in the same gesture walks back.
  for (let t = 200; t <= 200 + 16 * 4; t += 16) feed(-40, t);
  assert.equal(s.steps, 2);
  assert.equal(moves.reduce((a, b) => a + b, 0), 2);
  assert.equal(endSwipe(s), 0, 'a gesture that already moved adds nothing at the end');
  // Fingers moving right (deltaX < 0) go back, starting a new gesture after a pause.
  const r = stepSwipe(s, -60, 0, 1000 + SWIPE_QUIET, unit);
  assert.ok(r.type === 'track' && r.move === -1);
});

test('a short deliberate swipe still moves one step; vertical scrolling never does', () => {
  const s = idleSwipe();
  stepSwipe(s, 20, 0, 0, 200);
  stepSwipe(s, 20, 0, 16, 200);
  assert.equal(s.steps, 0);
  assert.equal(endSwipe(s), 1);
  stepSwipe(s, -10, 0, 0, 200);
  assert.equal(endSwipe(s), 0, 'a tiny touch does not move');
  const v = idleSwipe();
  assert.equal(stepSwipe(v, 2, 40, 0, 100).type, 'ignore');
  for (let t = 16; t < 300; t += 16) assert.equal(stepSwipe(v, 30, 10, t, 100).type, 'ignore');
  assert.equal(endSwipe(v), 0);
});
