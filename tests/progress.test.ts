import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank, progressByDate, progressLevel, rangeProgress, rangeTitle, shiftAnchor, streaks, visibleDates, yearDates, type Item} from '../src/domain';
import {idleGesture, lockAxis, rubber, snapTarget, SWIPE_MIN, SWIPE_QUIET} from '../src/swipe';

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

test('a swipe settles on the nearest day, and a light one still moves one day', () => {
  const col = 180;
  assert.equal(snapTarget(30, col), 0, 'a brush of the fingers springs back');
  assert.equal(snapTarget(SWIPE_MIN, col), 1, 'a light swipe moves one day');
  assert.equal(snapTarget(-SWIPE_MIN, col), -1);
  assert.equal(snapTarget(col * 3.4, col), 3, 'a long swipe moves as far as it went');
  assert.equal(snapTarget(col * 3.6, col), 4);
  assert.equal(snapTarget(-col * 6.2, col), -6);
  // 주간 settles on whole weeks, at least one.
  assert.equal(snapTarget(col * 2, col, 7), 7);
  assert.equal(snapTarget(col * 11, col, 7), 14);
  assert.equal(snapTarget(-col * 2, col, 7), -7);
  // A swipe that began mid-glide toward day 1 and came back near 0 lands on 0, not −1.
  assert.equal(snapTarget(-60, col, 1, 1), 0);
  assert.equal(snapTarget(col + 50, col, 1, 1), 2, 'a light swipe from day 1 moves on to day 2');
});

test('a gesture keeps the axis it started with until the fingers rest', () => {
  const g = idleGesture();
  assert.equal(lockAxis(g, 2, 40, 0), 'y');
  for (let t = 16; t < 300; t += 16) assert.equal(lockAxis(g, 30, 10, t), 'y', 'sideways drift while scrolling never swipes');
  assert.equal(lockAxis(g, 30, 2, 300 + SWIPE_QUIET + 1), 'x');
  assert.equal(lockAxis(g, 2, 30, 320), 'x');
  assert.ok(Math.abs(rubber(10000)) <= 72 && rubber(-40) < 0);
});

import {entriesOf, focusStreak, focusByDate, hourPattern, insightsFor, peakWindow, periodOf, shiftPeriod, summarize, topTopics, weekdayPattern} from '../src/insights';

test('stats count finished timed work, split sleep and life, and find habits', () => {
  const mk = (date: string, time: string, duration: number, category: string, title: string, done = true) =>
    ({...blank(date, time), kind: 'task' as const, title, duration, category, done});
  const items = [
    mk('2026-12-07', '09:00', 120, '공부', '[TS] 학습'),
    mk('2026-12-07', '14:00', 60, '프로젝트', '[knot] 회의'),
    mk('2026-12-08', '10:00', 90, '공부', '[TS] 딥다이브'),
    mk('2026-12-08', '00:30', 420, '생활·식사', '취침'),
    mk('2026-12-08', '12:00', 60, '생활·식사', '점심 식사'),
    mk('2026-12-09', '09:30', 30, '공부', '오브젝트 학습', false),
    mk('2026-12-01', '10:00', 60, '공부', '[TS] 학습'),
  ];
  const entries = entriesOf(items);
  assert.equal(entries.length, 6, 'an unfinished item is not time spent');
  const week = periodOf('week', '2026-12-09', '2026-12-09');
  assert.equal(week.label, '이번 주');
  const cur = summarize(entries, week.dates, '2026-12-09');
  assert.equal(cur.focus, 270);
  assert.deepEqual(cur.byCategory, {공부: 210, 프로젝트: 60});
  assert.equal(cur.life, 60);
  assert.equal(cur.sleep.average, 420);
  assert.equal(cur.sleep.bedtime, 30);
  assert.equal(cur.activeDays, 2);
  assert.equal(cur.days, 3);
  const prev = summarize(entries, week.prev, '2026-12-09');
  assert.equal(prev.focus, 60);
  assert.deepEqual(topTopics(entries, week.dates).map(t => [t.topic, t.minutes]), [['TS', 210], ['knot', 60]]);
  const hours = hourPattern(entries, '2026-12-09');
  assert.equal(hours[9], 60);
  assert.equal(hours[0], 0, 'sleep is not focus');
  assert.equal(peakWindow(hours)!.start, 9);
  const byWeekday = weekdayPattern(entries, '2026-12-09')!;
  assert.equal(byWeekday[0], 180, 'the only Monday since the first record');
  assert.deepEqual(focusStreak(focusByDate(entries), '2026-12-09'), {current: 2, best: 2});
  const lines = insightsFor(week, cur, prev, byWeekday, peakWindow(hours), {current: 2});
  assert.match(lines[0], /지난주 이맘때보다 3시간 30분\(350%\) 늘었어요/);
  assert.match(lines[1], /78%는 공부였어요/);
  assert.equal(shiftPeriod('month', '2026-01-31', -1), '2025-12-01');
  assert.equal(periodOf('month', '2026-12-09', '2026-12-09').prev.length, 9);
  assert.equal(periodOf('month', '2026-11-09', '2026-12-09').prev.length, 31);
});
