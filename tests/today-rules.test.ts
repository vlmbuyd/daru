import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank, categories, retunedColors, swipeLabel, type Item} from '../src/domain';
import {overdue} from '../src/rules';
import {pageTarget, PAGE_AT, SWIPE_MIN} from '../src/swipe';

const day = '2026-12-09'; // Wednesday
const item = (over: Partial<Item>): Item => ({...blank(day, ''), title: '일', ...over});

test('the swipe hint counts from today, not from where the view was', () => {
  // 월–수 shown (anchor Monday), today Wednesday: one day back shows Sunday, 3 days ago.
  assert.equal(swipeLabel('5day', '2026-12-07', -1, -1, false, 3, day), '3일 전');
  assert.equal(swipeLabel('5day', '2026-12-07', 1, 1, false, 3, day), '1일 뒤');
  assert.equal(swipeLabel('day', day, -1, -1, false, 1, day), '1일 전');
  assert.equal(swipeLabel('day', '2026-12-08', 1, 1, false, 1, day), '오늘');
  assert.equal(swipeLabel('week', day, 7, 1, true, 7, day), '1주 뒤');
  assert.equal(swipeLabel('week', '2026-12-01', 7, 1, true, 7, day), '이번 주');
  assert.equal(swipeLabel('month', '2026-10-01', 1, 1, false, 42, day), '1달 전');
  assert.equal(swipeLabel('month', '2026-11-01', 1, 1, false, 42, day), '이번 달');
  assert.equal(swipeLabel('year', '2024-03-01', 1, 1, false, 365, day), '1년 전');
});

test('월간 and 연간 turn at most one page per swipe', () => {
  assert.equal(pageTarget(SWIPE_MIN - 1), 0);
  assert.equal(pageTarget(SWIPE_MIN), 1);
  assert.equal(pageTarget(-5000), -1, 'a long flick still turns one page');
  assert.ok(PAGE_AT > SWIPE_MIN);
});

test('the evening wrap-up asks only about things whose time is over', () => {
  const movie = item({title: '영화 보기', kind: 'event', time: '22:00', duration: 120});
  const lunch = item({title: '자소서', kind: 'task', time: '11:00', duration: 60});
  const loose = item({title: '청소', kind: 'task'});
  const late = item({title: '청년주택 알아보기', kind: 'task', date: '2026-12-08'});
  const {all} = overdue([movie, lunch, loose, late], day, 22 * 60 + 30);
  assert.deepEqual(all.map(x => x.title).sort(), ['자소서', '청년주택 알아보기', '청소'].sort());
});

test('old default and swatch colors move to the shared tone', () => {
  for (const color of Object.values(retunedColors)) assert.match(color, /^#[0-9A-F]{6}$/);
  assert.equal(retunedColors['#829BC9'], categories.공부);
});
