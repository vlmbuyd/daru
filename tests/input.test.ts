import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank, categoryName, parse, rangeTitle, shiftAnchor, timeRange, tone, visibleDates} from '../src/domain';
import {applyDrafts, needsReview, OVERLAP, planInput} from '../src/commands';
import {readSuggestion} from '../src/modelActions';
import {makeScale, snap} from '../src/timeline';

const BASE = '2026-12-04'; // Friday

test('relative dates, weekdays and ranges parse without guessing', () => {
  const a = parse('모레 오후 2시부터 4시까지 스터디 #공부', BASE);
  assert.equal(a.item.date, '2026-12-06');
  assert.equal(a.item.time, '14:00');
  assert.equal(a.item.duration, 120);
  assert.equal(categoryName(a.item.category), '공부');
  assert.equal(a.item.title, '스터디');
  assert.deepEqual(a.warnings, []);

  assert.equal(parse('다음 주 화요일 저녁 7시 반 저녁 약속', BASE).item.date, '2026-12-08');
  assert.equal(parse('다음 주 화요일 저녁 7시 반 저녁 약속', BASE).item.time, '19:30');
  assert.equal(parse('3일 후 장보기', BASE).item.date, '2026-12-07');
  assert.equal(parse('중요 서류 제출!', BASE).item.priority, '높음');
});

test('ambiguous AM/PM offers choices instead of inventing a time', () => {
  const p = parse('내일 3시 운동', BASE);
  assert.equal(p.item.time, '');
  assert.ok(p.timeChoices?.includes('03:00'));
  assert.ok(p.timeChoices?.includes('15:00'));
  assert.ok(p.warnings.length);
});

test('a time without a date is placed today but flagged for review', () => {
  const p = parse('오후 4시 산책', BASE);
  assert.equal(p.item.date, BASE);
  assert.equal(p.item.time, '16:00');
  assert.ok(p.warnings.some(w => w.includes('날짜')));
});

test('multi-line input becomes drafts and saves all at once or not at all', () => {
  const existing = {...blank('2026-12-05', '15:00'), title: '기존 일정'};
  const plan = planInput([existing], '내일 오후 3시 회의\n메모: 샘플 생각\n샘플 할 일', BASE);
  assert.equal(plan.type, 'drafts');
  if (plan.type !== 'drafts') return;
  assert.equal(plan.drafts.length, 3);
  assert.ok(plan.drafts[0].warnings.includes(OVERLAP));
  assert.equal(plan.drafts[1].item.kind, 'note');
  assert.ok(needsReview(plan.drafts));

  const saved = applyDrafts([existing], plan.drafts);
  assert.equal(saved.length, 4);
  assert.equal(saved[0].time, '15:00', 'existing event is never moved');

  const broken = [...plan.drafts, {...plan.drafts[2], key: 'x', item: {...plan.drafts[2].item, id: 'bad', time: '25:00'}}];
  assert.throws(() => applyDrafts([existing], broken));
});

test('calendar ranges for each mode', () => {
  assert.deepEqual(visibleDates('day', BASE), [BASE]);
  assert.equal(visibleDates('5day', BASE).length, 5);
  assert.equal(visibleDates('week', BASE)[0], '2026-11-30');
  assert.equal(shiftAnchor('5day', BASE, 1), '2026-12-09');
  assert.equal(shiftAnchor('month', '2026-12-31', 1).slice(0, 7), '2027-01');
  assert.ok(rangeTitle('week', BASE).includes('11월 30일'));
});

test('folded timeline keeps drop position and saved time in step', () => {
  const scale = makeScale(60, {start: 0, end: 7, folded: true});
  for (const minute of [7 * 60, 9 * 60 + 15, 18 * 60 + 45, 23 * 60]) {
    assert.equal(snap(scale.minute(scale.y(minute))), minute);
  }
  assert.ok(scale.y(7 * 60) < 60 * 7, 'folded hours take less room');
  const open = makeScale(60, {start: 0, end: 7, folded: false});
  assert.equal(open.y(9 * 60), 9 * 60);
});

test('category tone keeps dark readable text on a light background', () => {
  const t = tone('#70879D');
  assert.ok(t.bg.startsWith('#') || t.bg.startsWith('rgb'));
  assert.notEqual(t.text, t.bg);
});

test('time ranges read naturally in Korean', () => {
  assert.equal(timeRange('15:00', '16:30'), '오후 3:00–4:30');
  assert.equal(timeRange('11:00', '13:00'), '오전 11:00–오후 1:00');
  assert.equal(timeRange('23:00', '24:00'), '오후 11:00–자정');
});

test('model may propose up to forty changes, only on shared items', () => {
  const shared = {...blank(BASE), title: '가상 일정'};
  const reply = JSON.stringify({message: '두 가지 제안', actions: [
    {op: 'update', id: shared.id, fields: {time: '10:00'}},
    {op: 'create', fields: {title: '가상 새 일정', date: BASE, time: '11:00', kind: 'event'}},
  ]});
  const out = readSuggestion(reply, [shared]);
  assert.equal(out.drafts?.length, 2);
  assert.equal(out.drafts?.[0].item.time, '10:00');
  assert.equal(shared.time, '', 'the original record is untouched until saved');

  const tooMany = JSON.stringify({message: '', actions: Array.from({length: 41}, (_, i) => ({op: 'create', fields: {title: `가상 ${i}`}}))});
  assert.ok((readSuggestion(tooMany, [shared]).drafts?.length ?? 0) <= 40);
});
