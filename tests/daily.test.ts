import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank, inMonthView, validate} from '../src/domain';
import {cleanProfile, dueSlot, emptyProfile, nextRun, profileForAgent} from '../src/profile';
import {dailyItems, hasSleepRecord, isDailyPlan, skipDaily, sleepReply, SLEEP_CHECK, SLEEP_QUESTION} from '../src/daily';
import {entriesOf, summarize} from '../src/insights';
import type {ChatEntry} from '../src/chatStore';

const day = '2026-12-09', tomorrow = '2026-12-10', yesterday = '2026-12-08';
const message = (text: string): ChatEntry => ({id:'1', role:'agent', text, at: Date.parse(day + 'T07:45:00+09:00')});
const history = [{...message(SLEEP_QUESTION), routine: `sleep-check@${day} 07:30`, proactive: true}];

test('virtual plans have stable IDs and do not backfill past days or count towards statistics', () => {
  const p = emptyProfile();
  const rows = dailyItems([], p, [yesterday, day, day, tomorrow], day);
  validate(rows);
  assert.equal(rows.length, 8);
  assert.deepEqual(rows, dailyItems([], p, [day, tomorrow], day));
  assert.equal(rows.filter(isDailyPlan).length, 8);
  assert.equal(rows.filter(inMonthView).length, 0);
  assert.equal(entriesOf(rows).length, 0);
  const breakfast = rows.find(x => x.title === '아침 식사')!;
  const moved = {...breakfast, date: tomorrow, time: '08:10', updatedAt: new Date().toISOString()};
  const movedList = dailyItems([moved], p, [day, tomorrow], day);
  assert.equal(movedList.filter(x => x.title === '아침 식사').length, 1);
  assert.equal(movedList.find(x => x.id === moved.id)?.time, '08:10');
  const skipped = cleanProfile(skipDaily(p, breakfast));
  assert.equal(dailyItems([], skipped, [day, tomorrow], day).length, 7);
  assert.equal(dailyItems([], skipDaily(skipped, breakfast, false), [day, tomorrow], day).length, 8);
});

test('manual entries suppress corresponding plans, while an unrelated morning meeting does not', () => {
  const p = emptyProfile();
  const items = [{...blank(day, '12:15'), title:'동료와 점심 약속'}, {...blank(day, '01:30'), title: '취침'}, {...blank(day, '09:00'), title:'아침 회의'}];
  assert.deepEqual(dailyItems(items, p, [day], day).filter(isDailyPlan).map(x => x.title), ['아침 식사', '저녁 식사']);
  p.daily.slots.dinner.on = false;
  assert.equal(dailyItems(items, p, [day], day).filter(isDailyPlan).length, 1);
  p.daily.slots.sleep.start = '23:30';
  const night = dailyItems([], cleanProfile(p), [day], day).filter(x => x.title === '수면' || x.title === '취침');
  assert.deepEqual(night.map(x => [x.time, x.duration]), [['23:30',30],['00:00',450]]);
  assert.equal(profileForAgent(p).daily_schedule.includes('저녁 식사 18:30–19:30'), false);
  assert.equal(cleanProfile({daily:{slots:{sleep:{start:'xx',end:'x'}},skipped:['bad']}}).daily.slots.sleep.end, '07:30');
});

test('legacy profiles get one morning check-in, with wake catch-up and no repeat after a time change or deletion', () => {
  const p = cleanProfile({routines: []});
  const check = p.routines.find(r => r.id === SLEEP_CHECK)!;
  assert.equal(dueSlot(check, day, 449), undefined);
  assert.equal(dueSlot(check, day, 690), day + ' 07:30');
  assert.equal(dueSlot({...check, lastRun: day + ' 06:00'}, day, 690), undefined);
  assert.equal(dueSlot(check, day, 1200), undefined);
  assert.equal(dueSlot({...check,on:false}, day, 450), undefined);
  assert.ok(!cleanProfile({...p, routines: []}).routines.some(x => x.id === SLEEP_CHECK));
});

test('sleep check-in records a night across midnight once, including a short fragment, and corrections replace it', () => {
  const reply = sleepReply('어제 밤 11시 50분에 자고 아침 7시 20분에 일어났어요', [], history, day)!;
  const items = reply.next!;
  validate(items);
  assert.deepEqual(items.map(x => [x.date,x.time,x.duration,x.done]), [[yesterday,'23:50',10,true],[day,'00:00',440,true]]);
  assert.equal(hasSleepRecord(items,day), true);
  assert.equal(hasSleepRecord(items,tomorrow), false);
  assert.equal(reply.undo!.added.length,2);
  assert.deepEqual(summarize(entriesOf(items),[day],day).sleep, {nights:1,average:450,bedtime:1430});
  assert.equal(sleepReply('23:50~07:20', items, history, day)!.next, undefined);
  const changed = sleepReply('새벽 1시 반에 자고 8시에 일어났어', items, [], day)!;
  assert.deepEqual(changed.next!.map(x => [x.date,x.time,x.duration]), [[day,'01:30',390]]);
  assert.deepEqual(changed.undo!.previous,items);
  assert.equal(dailyItems(changed.next!,emptyProfile(),[day],day).filter(x=>x.title==='수면').length,1);
  const manual = {...blank(day,'00:30'),title:'수면',done:true};
  assert.equal(sleepReply('01:00–08:00',[manual],history,day)!.next,undefined);
});

test('short answers only apply to the check-in, which can be skipped or answered over two messages', () => {
  assert.equal(sleepReply('11시 반, 7시', [], [], day),undefined);
  assert.equal(sleepReply('오늘 11시 반에 회의, 오후 2시에 운동', [], history, day),undefined);
  assert.equal(sleepReply('오늘 수면 기록 건너뛰기', [], history, day)!.next,undefined);
  assert.equal(sleepReply('새벽 1시~8시', [], history, day)!.next![0].duration,420);
  const first = sleepReply('밤 11시 반', [], history, day)!;
  assert.equal(first.next,undefined);
  const second = sleepReply('7시 20분', [], [message(first.text)], day)!;
  assert.equal(second.next!.reduce((m,x)=>m+x.duration,0),470);
  assert.equal(sleepReply('24:88~9:00', [], history, day)!.next, undefined);
  assert.equal(sleepReply('내일 오전 7시 기상', [], history, day), undefined);
});

test('an elapsed duration is not a clock, and conflicting answers never overwrite a record', () => {
  for (const input of [
    '밤 11시에 자고 8시간 잤어',
    '8시간 자고 아침 7시에 일어났어',
    '7시에 일어났고 8시간 잤어',
    '밤 11시에 잤고 8시간 자고 아침 7시에 일어남',
  ]) {
    const reply = sleepReply(input, [], history, day)!;
    assert.deepEqual(reply.next?.map(x => [x.date, x.time, x.duration]), [[yesterday, '23:00', 60], [day, '00:00', 420]], input);
  }
  assert.equal(sleepReply('8시간 잤어요', [], history, day)!.next, undefined);
  assert.equal(sleepReply('밤 11시에 자고 7시간 잤고 아침 7시에 일어났어요', [], history, day)!.next, undefined);
  assert.equal(sleepReply('오늘 밤 11시 취침, 아침 7시 기상', [], history, day), undefined);
  const initial = sleepReply('밤 11시에 잤어', [], [], day)!;
  const corrected = sleepReply('아니 12시에 잤어', [], [message(initial.text)], day)!;
  assert.equal(corrected.next, undefined);
  assert.match(corrected.text, /취침 시간은 00:00/);
  const anotherNotice = {...message('오늘 마감이 있어요.'), proactive: true};
  const answer = sleepReply('7시간 반', [], [message(corrected.text), anotherNotice], day)!;
  assert.deepEqual(answer.next?.map(x => [x.time, x.duration]), [['00:00', 450]]);
});

test('manual sleep slices are retained and joined exactly once on the wake date', () => {
  const bed = {...blank(yesterday, '23:00'), title: '취침', duration: 60, done: true, tags: '직접 적은 기록'};
  const wake = {...blank(day, '00:00'), title: '수면', duration: 420, done: true};
  for (const existing of [bed, wake]) {
    const items = sleepReply('밤 11시에 자고 오전 7시에 일어났어요', [existing], [], day)!.next!;
    validate(items);
    assert.equal(items.find(x => x.id === existing.id)?.tags, existing.tags);
    assert.deepEqual(summarize(entriesOf(items), [yesterday, day], day).sleep, {nights: 1, average: 480, bedtime: 1380});
    assert.equal(summarize(entriesOf(items), [yesterday], day).sleep.nights, 0);
  }
  const nap = {...blank(day, '13:00'), title: '낮잠', duration: 20, done: true};
  assert.equal(entriesOf([bed, wake, nap]).length, 2);
  const anotherBed = {...bed, id: '복수 기록'};
  assert.equal(entriesOf([bed, anotherBed, wake]).length, 3);
  assert.equal(sleepReply('23:00–07:00', [bed, anotherBed], history, day)!.next, undefined);
});

test('only a confirmed midnight wake-up suppresses the check-in without a morning slice', () => {
  const profile = emptyProfile();
  profile.daily.slots.sleep.start = '23:00';
  const bedtime = dailyItems([], profile, [yesterday], yesterday).find(x => x.title === '취침')!;
  const partial = {...bedtime, done: true, updatedAt:'2026-12-08T14:00:00Z'};
  assert.equal(hasSleepRecord([partial], day), false);
  const result = sleepReply('어제 밤 11시에 자고 자정에 일어났어요', [partial], [], day)!.next!;
  assert.equal(result.length, 1);
  validate(result);
  assert.equal(hasSleepRecord(result, day), true);
  assert.equal(hasSleepRecord(result, tomorrow), false);
  assert.deepEqual(summarize(entriesOf(result), [day], day).sleep, {nights: 1, average: 60, bedtime: 1380});
  assert.equal(dailyItems(result, profile, [day], day).some(x => x.date === day && x.title === '수면'), false);
  const updated = sleepReply('어제 밤 11시에 자고 7시에 일어났어', result, [], day)!.next!;
  assert.equal(hasSleepRecord(updated.filter(x => x.date === yesterday), day), false);
  assert.deepEqual(summarize(entriesOf(updated), [day], day).sleep, {nights: 1, average: 480, bedtime: 1380});
});

test('the next sleep question always respects the once-a-day limit', () => {
  const check = emptyProfile().routines.find(r => r.id === SLEEP_CHECK)!;
  const changed = {...check, time: '09:30', lastRun: day + ' 07:30'};
  assert.equal(nextRun(changed, day, 8 * 60), tomorrow + ' 09:30');
  const old = {...changed, repeat: 'interval' as const, every: 2, until: '13:30'};
  assert.equal(nextRun(old, day, 10 * 60), tomorrow + ' 09:30');
  assert.equal(cleanProfile({routines: [old]}).routines[0].repeat, 'daily');
});
