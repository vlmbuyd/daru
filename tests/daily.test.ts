import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank, inMonthView, validate} from '../src/domain';
import {cleanProfile, dueSlot, emptyProfile, nextRun, profileForAgent, routineNotice} from '../src/profile';
import {dailyItems, hasSleepRecord, isDailyPlan, routineIcon, skipDaily, sleepReply, SLEEP_CHECK, SLEEP_QUESTION} from '../src/daily';
import {RoutineIcon} from '../src/components/RoutineIcon';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {entriesOf, summarize} from '../src/insights';
import {routineMessage} from '../src/agent';
import {storage} from '../src/storage';
import type {ChatEntry} from '../src/chatStore';

const day = '2026-12-09', tomorrow = '2026-12-10', yesterday = '2026-12-08';
const message = (text: string): ChatEntry => ({id:'1', role:'agent', text, at: Date.parse(day + 'T07:45:00+09:00')});
const history = [{...message(SLEEP_QUESTION), routine: `sleep-check@${day} 07:30`, proactive: true}];

test('show only the rest of this Monday–Sunday week, even across New Year or a split night', () => {
  const profile = emptyProfile();
  const saturday = '2027-01-02', sunday = '2027-01-03', monday = '2027-01-04';
  const dates = ['2026-12-31', '2027-01-01', saturday, sunday, monday, '2027-01-10', '2027-01-11'];
  const current = dailyItems([], profile, dates, saturday);
  assert.deepEqual(current.map(x => x.title), ['취침', '점심 식사', '저녁 식사', '취침', '점심 식사', '저녁 식사']);
  assert.deepEqual([...new Set(current.map(x => x.date))], [saturday, sunday]);
  assert.equal(cleanProfile({daily:{slots:{breakfast:{start:'08:00',end:'08:30'}}}}).daily.slots.breakfast.on, false);
  profile.daily.slots.breakfast.on = true;
  profile.daily.slots.sleep.start = '23:30';
  const enabled = cleanProfile(profile);
  const night = dailyItems(current, enabled, dates, sunday);
  assert.deepEqual(night.map(x => x.id), ['bed','sleep','breakfast','lunch','dinner'].map(k => `daily:${sunday}:${k}`));
  const next = dailyItems(night, enabled, dates, monday);
  assert.deepEqual([...new Set(next.map(x => x.date))], [monday, '2027-01-10']);
  assert.equal(next.length, 10);
  assert.deepEqual(dailyItems(next, enabled, dates, monday), next);
});

test('rebuild stale plans without reviving skipped occurrences or removing edits, completions, appointments or repeats', () => {
  const profile = emptyProfile(), monday = '2026-12-14', tuesday = '2026-12-15';
  const plans = dailyItems([], profile, [monday, tuesday], monday);
  const [sleep, lunch, dinner, , , tueDinner] = plans;
  const edited = {...sleep, time: '01:00', updatedAt: '2026-12-09T09:00:00Z'};
  const done = {...lunch, done: true};
  const social = {...dinner, title: '민지와 저녁 식사'};
  const own = {...tueDinner, id: 'repeat:team-dinner'};
  const saved = [edited, done, social, own];
  const stale = [...saved, ...plans.slice(3)];
  const snapshot = structuredClone(stale);
  const skipped = cleanProfile(skipDaily(profile, plans[4]));
  const dates = [monday, tuesday];
  assert.deepEqual(dailyItems(stale, skipped, dates, day), saved);
  const next = dailyItems(stale, skipped, dates, monday);
  assert.deepEqual(next, [...saved, plans[3]]);
  assert.deepEqual(dailyItems(next, skipped, dates, monday), next);
  assert.deepEqual(stale, snapshot);
});

test('virtual plans have stable IDs and do not backfill past days or count towards statistics', () => {
  const p = emptyProfile();
  p.daily.slots.breakfast.on = true;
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
  p.daily.slots.breakfast.on = true;
  const items = [{...blank(day, '12:15'), title:'동료와 점심 약속'}, {...blank(day, '01:30'), title: '취침'}, {...blank(day, '09:00'), title:'아침 회의'}];
  assert.deepEqual(dailyItems(items, p, [day], day).filter(isDailyPlan).map(x => x.title), ['아침 식사', '저녁 식사']);
  p.daily.slots.dinner.on = false;
  assert.equal(dailyItems(items, p, [day], day).filter(isDailyPlan).length, 1);
  p.daily.slots.sleep.start = '23:30';
  const night = dailyItems([], cleanProfile(p), [day], day).filter(x => x.title === '취침');
  assert.deepEqual(night.map(x => [x.time, x.duration]), [['23:30',30],['00:00',450]]);
  assert.equal(profileForAgent(p).daily_schedule.includes('저녁 식사 18:30–19:30'), false);
  assert.equal(cleanProfile({daily:{slots:{sleep:{start:'xx',end:'x'}},skipped:['bad']}}).daily.slots.sleep.end, '07:30');
});

test('only ordinary sleep and meals get small decorative icons', () => {
  const plans = dailyItems([], emptyProfile(), [day], day);
  assert.deepEqual(plans.map(routineIcon), ['sleep', 'meal', 'meal']);
  const item = (title: string) => ({...blank(day, '18:30'), title});
  for (const title of ['취침', '수면', '밤잠', '잠자기', '낮잠']) assert.equal(routineIcon(item(title)), 'sleep');
  for (const title of ['점심', '저녁 식사', '밥 먹기', '아침밥', '매일 점심 먹기']) assert.equal(routineIcon(item(title)), 'meal');
  for (const title of ['팀 점심 약속', '저녁 식사 예약', '친구와 저녁 식사', '회식', '아침 회의', '수면 검사', '취침 전 독서']) {
    assert.equal(routineIcon({...item(title), routine: true}), null, title);
  }
  assert.equal(routineIcon({...item('취침'), kind: 'note'}), null);
  const icon = (title: string) => renderToStaticMarkup(createElement(RoutineIcon, {item: item(title)}));
  assert.match(icon('취침'), /routine-icon-sleep/);
  assert.match(icon('저녁 식사'), /routine-icon-meal/);
  assert.match(icon('점심'), /aria-hidden="true"/);
  assert.equal(icon('저녁 식사 약속'), '');
});

test('a recorded or social meal replaces exactly its own default slot without changing other days', () => {
  const profile = emptyProfile();
  profile.daily.slots.breakfast.on = true;
  for (const [title, time] of [['저녁 식사', '18:00'], ['저녁밥', ''], ['저녁 먹기', '15:50'], ['회식', '19:00'], ['저녁 식사 약속', '19:30'], ['식사', '18:40']]) {
    const entry = {...blank(day, time), title, done: true};
    const rows = dailyItems([entry], profile, [day, tomorrow], day);
    assert.deepEqual(rows.filter(x => x.date === day && isDailyPlan(x)).map(x => x.title), ['취침', '아침 식사', '점심 식사'], title);
    assert.equal(rows.filter(x => x.date === tomorrow && x.title === '저녁 식사').length, 1);
    assert.equal(rows.filter(x => x.id === entry.id).length, 1);
  }
  const lunch = {...blank(day, '16:30'), title: '점심 식사'};
  const note = {...blank(day, '19:00'), kind: 'note' as const, title: '저녁 식사'};
  const plans = dailyItems([lunch, note], profile, [day], day).filter(isDailyPlan);
  assert.deepEqual(plans.map(x => x.title), ['취침', '아침 식사', '저녁 식사']);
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
  assert.equal(dailyItems(changed.next!,emptyProfile(),[day],day).filter(x=>x.title==='취침').length,1);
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
  const bedtime = dailyItems([], profile, [yesterday], yesterday).find(x => x.id === `daily:${yesterday}:bed`)!;
  const partial = {...bedtime, done: true, updatedAt:'2026-12-08T14:00:00Z'};
  assert.equal(hasSleepRecord([partial], day), false);
  const result = sleepReply('어제 밤 11시에 자고 자정에 일어났어요', [partial], [], day)!.next!;
  assert.equal(result.length, 1);
  validate(result);
  assert.equal(hasSleepRecord(result, day), true);
  assert.equal(hasSleepRecord(result, tomorrow), false);
  assert.deepEqual(summarize(entriesOf(result), [day], day).sleep, {nights: 1, average: 60, bedtime: 1380});
  assert.equal(dailyItems(result, profile, [day], day).some(x => x.id === `daily:${day}:sleep`), false);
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

test('midnight plans move past real appointments only on that date and keep their wake time', () => {
  const p = emptyProfile();
  const movie = {...blank(day, '00:00'), title: '영화', duration: 60};
  const sleep = (items: typeof movie[], date = day) =>
    dailyItems(items, p, [day, tomorrow], day).find(x => x.id === `daily:${date}:sleep`);
  assert.equal(sleep([movie])?.time, '01:00');
  assert.equal(sleep([movie])?.duration, 390);
  assert.equal(sleep([movie], tomorrow)?.time, '00:00');
  assert.equal(p.daily.slots.sleep.start, '00:00');
  const next = {...blank(day, '01:00'), title: '귀가', duration: 30};
  const later = {...blank(day, '03:00'), title: '공항 이동', duration: 45};
  assert.equal(sleep([later, next, movie])?.time, '01:30');
  assert.equal(sleep([later])?.time, '00:00');
  assert.equal(sleep([{...movie, done: true}])?.time, '01:00');
  assert.equal(sleep([{...movie, kind: 'note'}])?.time, '00:00');
  assert.equal(sleep([{...movie, time: ''}])?.time, '00:00');
  assert.equal(sleep([{...movie, duration: 435}])?.duration, 15);
  assert.equal(sleep([{...movie, duration: 436}]), undefined);
  assert.equal(sleep([{...movie, duration: 550}]), undefined);
  const spill = {...blank(yesterday, '23:45'), title: '영화', duration: 45};
  assert.equal(sleep([spill])?.time, '00:30');
  assert.equal(sleep([{...spill, duration: 15}])?.time, '00:00');
  const recorded = sleepReply('자정에 잤고 아침 7시에 일어났어요', [], history, day)!.next![0];
  assert.deepEqual(sleep([movie, recorded]), recorded);
  assert.equal(sleep([movie, {...recorded, id: 'manual', title:'수면'}]), undefined);
  p.daily.slots.sleep.start = '00:30';
  assert.equal(sleep([movie])?.time, '00:30');
});

test('a midnight conflict keeps the adjacent night slices and never creates a tiny new fragment', () => {
  const p = emptyProfile();
  p.daily.slots.sleep = {on:true, start:'23:50', end:'07:30'};
  const movie = {...blank(day, '00:00'), title: '영화', duration: 60};
  const rows = dailyItems([movie], p, [yesterday, day, tomorrow], yesterday);
  validate(rows);
  const parts = rows.filter(x => x.title === '취침').map(x => [x.date, x.time, x.duration]);
  assert.deepEqual(parts, [
    [yesterday, '23:50', 10], [yesterday, '00:00', 450],
    [day, '23:50', 10], [day, '01:00', 390],
    [tomorrow, '23:50', 10], [tomorrow, '00:00', 450],
  ]);
  p.daily.slots.sleep.end = '00:10';
  const short = dailyItems([movie], p, [day, tomorrow], day);
  validate(short);
  assert.equal(short.some(x => x.id === `daily:${day}:sleep`), false);
  assert.equal(short.find(x => x.id === `daily:${tomorrow}:sleep`)?.duration, 10);
});

test('legacy labels, prompts and statistics still work without changing custom names or writing on read', async t => {
  const p = emptyProfile();
  const check = p.routines.find(r => r.id === SLEEP_CHECK)!;
  assert.equal(check.title, '취침 시간 묻기');
  const oldCheck = {...check, title: '수면 시간 묻기', on: false, time: '08:50', lastRun: day + ' 08:50'};
  const custom = {...check, title: '여행 중 수면 시간 묻기'};
  assert.deepEqual(cleanProfile({...p, routines: [oldCheck]}).routines[0], {...oldCheck, title: check.title});
  assert.equal(cleanProfile({...p, routines: [custom]}).routines[0].title, custom.title);
  assert.equal(profileForAgent(p).daily_schedule[0], '취침 00:00–07:30');
  const prompt = routineMessage(check, [], day).chips[0].prompt!;
  assert.equal(prompt, '오늘 취침 기록 건너뛰기');
  for (const input of [prompt, '오늘 수면 기록 건너뛰기']) {
    assert.equal(sleepReply(input, [], [], day)?.text, '오늘은 취침 기록을 건너뛸게요.');
  }
  const reply = sleepReply('수면 기록 23:00–07:00', [], [], day)!.next!;
  assert.ok(reply.every(x => x.title === '취침' && x.source === '취침 기록'));
  assert.equal(sleepReply('수면 23:00, 기상 07:00', [], [], day)!.next![0].time, '23:00');
  const old = {...reply[1], title: '수면', source: '수면 기록'};
  const morning = p.routines.find(r => r.action === 'brief')!;
  assert.match(routineNotice(morning, [{...old, done:false}], day, 360).body, /취침/);
  const renamed = {...reply[0], title: '수면 패턴 돌아보기'};
  const manual = {...blank(day), title: '수면 검사 결과 상담'};
  const data = [old, renamed, manual];
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  t.after(() => {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  const write = t.mock.fn();
  Object.defineProperty(globalThis, 'window', {configurable: true, value: {daru: {read: async () => data, write}}});
  const read = await storage.read();
  assert.deepEqual(read, [{...old, title: '취침', source: '취침 기록'}, renamed, manual]);
  assert.equal(old.title, '수면');
  assert.equal(write.mock.callCount(), 0);
  assert.deepEqual(summarize(entriesOf([reply[0], old]), [day], day).sleep,
    summarize(entriesOf([reply[0], read[0]]), [day], day).sleep);
});
