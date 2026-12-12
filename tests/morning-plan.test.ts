import assert from 'node:assert/strict';
import {test} from 'node:test';
import {addDays, blank, type Item} from '../src/domain';
import {planMorning, morningConflicts, type MorningProposal} from '../src/morningPlan';
import {emptyProfile} from '../src/profile';

const day = '2027-01-01', yesterday = addDays(day, -1);
const task = (title: string, extra: Partial<Item> = {}): Item => ({...blank(day), title, ...extra});
const plan = (options: Partial<Parameters<typeof planMorning>[0]>) => planMorning({
  items: [], profile: emptyProfile(), day, now: 540, start: '09:00', selected: [], lines: '', ...options,
});
const move = (p: MorningProposal, time: string) => ({...p, item: {...p.item, time}});

test('reserve fixed entries first and put deadline work ahead of flexible tasks, preserving input order', () => {
  const items = [task('미팅', {time:'10:00', kind:'event'})];
  const snapshot = structuredClone(items);
  const lines = '블로그 작성 45분 #공부 #개인\n13:00 팀 회의 30분 #프로젝트\n강의 준비 1시간 반\n오후 12시까지 지원서 검토 1시간';
  const {proposals, errors} = plan({items, lines, now: 547, start:'08:00'});
  assert.deepEqual(errors, []);
  assert.deepEqual(proposals.map(({item:x}) => [x.title, x.time, x.duration]), [
    ['블로그 작성', '09:15', 45], ['팀 회의', '13:00', 30], ['강의 준비', '13:30', 90], ['지원서 검토', '11:00', 60],
  ]);
  assert.equal(proposals[0].item.category, '공부');
  assert.equal(proposals[0].item.tags, '개인');
  assert.equal(proposals[1].item.category, '프로젝트');
  assert.equal(proposals[1].item.kind, 'event');
  assert.equal(proposals[3].item.deadline, true);
  assert.equal(proposals[3].item.dueTime, '12:00');
  assert.equal(proposals[3].finishBy, 720);
  assert.deepEqual(morningConflicts(items, emptyProfile(), day, proposals), []);
  assert.deepEqual(items, snapshot);
});

test('honor current time, work start, routine exceptions and occupied time spanning midnight', () => {
  const profile = emptyProfile();
  const slot = (start: string, now = 0, items: Item[] = []) =>
    plan({profile, start, now, items, lines:'작업 45분'}).proposals[0].item.time;
  assert.equal(slot('00:00'), '07:30');
  profile.daily.slots.breakfast.on = true;
  assert.equal(slot('00:00'), '08:30');
  assert.equal(slot('09:01'), '09:15');
  assert.equal(slot('08:30', 547), '09:15');
  assert.equal(slot('11:45'), '13:00');
  assert.equal(slot('18:00'), '19:30');
  profile.daily.skipped.push('daily:' + day + ':lunch');
  assert.equal(slot('11:45'), '11:45');
  profile.daily.slots.sleep.on = false;
  assert.equal(slot('00:00', 0, [task('전날 행사', {date:yesterday, time:'23:45', duration:65})]), '01:00');
  assert.equal(slot('09:00', 0, [task('완료한 작업', {time:'09:00', done:true})]), '10:00');
});

test('move only selected open tasks, retain IDs and keep a timed task on its existing slot', () => {
  const prior = task('어제 작성한 원고', {date:yesterday, time:'16:00', category:'공부'});
  const fixed = task('예약 확인', {time:'08:30', duration:30});
  const urgent = task('오늘 납품', {deadline:true, dueTime:'10:00'});
  const untouched = task('다음에 마무리', {date:yesterday});
  const items = [prior, fixed, urgent, untouched], snapshot = structuredClone(items);
  const {proposals, errors} = plan({items, selected:[prior.id, fixed.id, urgent.id]});
  assert.deepEqual(errors, []);
  assert.deepEqual(proposals.map(({before, item}) => [before?.id, item.id, item.date, item.time]), [
    [prior.id, prior.id, day, '10:00'], [fixed.id, fixed.id, day, '08:30'], [urgent.id, urgent.id, day, '09:00'],
  ]);
  assert.equal(proposals[0].item.category, prior.category);
  assert.equal(proposals[2].finishBy, 600);
  assert.deepEqual(morningConflicts(items, emptyProfile(), day, proposals), []);
  assert.deepEqual(items, snapshot);
  assert.deepEqual(plan({items}), {proposals:[], errors:[]});
});

test('leave explicitly conflicting or impossible commitments unscheduled with a reason', () => {
  const items = [task('기존 약속', {time:'10:00'})];
  const lines = '08:30 산책\n오전 10시 30분 회의\n12:15 검토\n23:45 일기 30분\n오전 9시까지 보고서 1시간\n저장소 정리 24시간';
  const {proposals, errors} = plan({items, lines});
  assert.deepEqual(errors, []);
  assert.deepEqual(proposals.map(p => p.item.time), ['', '', '', '', '', '']);
  assert.ok(proposals.every(p => p.reason));
  assert.match(proposals[1].reason!, /기존 약속/);
  assert.match(proposals[2].reason!, /점심 식사/);
  assert.equal(proposals[4].item.dueTime, '09:00');
  assert.equal(proposals[4].item.deadline, true);
  assert.deepEqual(morningConflicts(items, emptyProfile(), day, proposals), []);
});

test('keep deadline clocks separate from starts, including midnight, explicit ranges and exact durations', () => {
  const lines = '오후 3시까지 원고 1시간\n자정까지 초안 45분\n14:00~15:20 문서 검토\n오후 4시부터 5시까지 회의\n10:05 전화 20분';
  const {proposals, errors} = plan({lines});
  assert.deepEqual(errors, []);
  assert.deepEqual(proposals.map(({item:x}) => [x.title, x.time, x.duration, x.dueTime]), [
    ['원고', '09:00', 60, '15:00'], ['초안', '10:30', 45, '24:00'], ['문서 검토', '14:00', 80, undefined],
    ['회의', '16:00', 60, undefined], ['전화', '10:05', 20, undefined],
  ]);
  assert.deepEqual(morningConflicts([], emptyProfile(), day, proposals), []);
});

test('reject invalid, ineligible or duplicate rows without silently moving them to today', () => {
  const items = [task('완료', {done:true}), task('메모', {kind:'note'}), task('행사', {kind:'event'}),
    task('기상', {routine:true}), task('점심 식사'), task('다음 일정', {date:addDays(day, 1)}),
    task('예전 일', {date:addDays(day, -2)}), task('기록', {date:''})];
  const rejected = plan({items, selected:[...items.map(x => x.id), 'missing']});
  assert.equal(rejected.errors.length, 5);
  assert.deepEqual(rejected.proposals.map(p => p.item.title), ['메모','다음 일정','예전 일','기록']);
  assert.ok(rejected.proposals.every(p => p.item.date === day && p.item.kind === 'task'));
  for (const lines of ['내일 제출', '다음 주 정리', '2027-01-03 수업', '2027.1.3 산책', '1.3 산책', '3시 회의',
    '메모: 확인 필요', '지각 점검 5분', '1시간', '오늘', '#공부', '25:00 회의', '14:30~13:30 회의', '오후 3시까지',
    '작업 30분 45분', '2시간 후 회의', '오후 2시부터 4시까지 회의 30분']) {
    const result = plan({lines});
    assert.equal(result.errors.length, 1, lines);
    assert.deepEqual(result.proposals, [], lines);
  }
  const same = task('원고 검토');
  const dupe = plan({items:[same], selected:[same.id, same.id], lines:'원고·검토\n서류 정리\n서류정리'});
  assert.equal(dupe.errors.length, 3);
  assert.equal(dupe.proposals.length, 2);
  assert.ok(plan({start:'25:00'}).errors.length);
});

test('recheck edits against latest records, other proposals, start, routine and deadline', () => {
  const prior = task('개요 작성', {date:yesterday});
  const items = [prior, task('미팅', {time:'10:00'})];
  const {proposals:[first, second]} = plan({items, selected:[prior.id], lines:'오후 3시까지 원고 검토 1시간'});
  const check = (rows: MorningProposal[], current = items) => morningConflicts(current, emptyProfile(), day, rows);
  assert.deepEqual(check([move(first, '11:00'), move(second, '09:00')]), []);
  assert.deepEqual(check([move(first, ''), move(second, '14:00')]), []);
  for (const time of ['08:45','09:30','10:00','12:00','14:15','23:45','24:00']) {
    assert.ok(check([move(second, time)]).length, time);
  }
  assert.ok(check([move(first, '13:00'), move(second, '13:30')]).length);
  assert.ok(check([first], items.slice(1)).length);
  assert.ok(check([first], [{...prior, updatedAt:'changed'}]).length);
  assert.ok(check([second], [...items, task('원고검토')]).length);
  assert.ok(check([second], [...items, task('새 일정', {time:second.item.time})]).length);
  assert.ok(check([{...second, item:{...second.item, date:yesterday}}]).length);
  assert.ok(check([{...second, item:{...second.item, duration:0}}]).length);
});
