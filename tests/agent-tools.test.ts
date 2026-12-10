import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runAgent} from '../src/agent';
import {applyAppOps, lookup} from '../src/agentTools';
import {replyObject, readSuggestion} from '../src/modelActions';
import {emptyProfile} from '../src/profile';
import {addDays, blank, today, type Item} from '../src/domain';

Object.assign(globalThis, {window: {}});
const now = today();
const claude = {provider: 'claude' as const, model: 'x'};
function withModel(answer: (history: {role: string; content: string}[], round: number) => string) {
  let round = 0;
  const seen: {role: string; content: string}[][] = [];
  Object.assign(globalThis, {window: {daru: {askAgent: async (_p: string, history: {role: string; content: string}[]) => {
    seen.push(history); return answer(history, ++round);
  }}}});
  return seen;
}
const reset = () => Object.assign(globalThis, {window: {}});

test('a sentence before the JSON never reaches the chat, and its actions still apply', async () => {
  const leaked = '예안님, 할 일을 추가했어요.{"message":"예안님, 초록에게 DM해서 이력서를 받아보는 할 일을 내일까지로 추가했어요.","actions":[{"op":"create","fields":{"title":"초록에게 DM해서 이력서 받아보기","kind":"task","date":"' + addDays(now, 1) + '","time":"","deadline":true,"priority":"높음","category":"취업"}}]}';
  assert.equal(replyObject(leaked)?.message, '예안님, 초록에게 DM해서 이력서를 받아보는 할 일을 내일까지로 추가했어요.');
  assert.equal(replyObject('```json\n{"message":"hi"}\n```')?.message, 'hi');
  assert.equal(replyObject('그냥 문장이에요 {괄호}도 있어요'), undefined);
  assert.equal(readSuggestion('그냥 문장이에요', []).text, '그냥 문장이에요');
  withModel(() => leaked);
  try {
    const reply = await runAgent('초록에게 DM해서 이력서 받기 내일까지', [], claude, [], 'Claude');
    assert.doesNotMatch(reply.text, /[{}"]|actions/);
    assert.equal(reply.next?.length, 1);
    assert.equal(reply.next![0].title, '초록에게 DM해서 이력서 받아보기');
  } finally { reset(); }
});

test('the model looks old records up across the whole history, then answers and edits them by id', async () => {
  const old = {...blank(addDays(now, -70)), title: '카카오 면접 준비', category: '취업', done: true};
  const filler = Array.from({length: 30}, (_, i) => ({...blank(addDays(now, -i)), title: '일정 ' + i}));
  const seen = withModel((history, round) => {
    if (round === 1) {
      assert.ok(!history.at(-1)!.content.includes(old.id), 'the old record is not in the first request');
      return JSON.stringify({lookup: [{text: '면접', from: addDays(now, -90), to: addDays(now, -60)}]});
    }
    const results = JSON.parse(history.at(-1)!.content).lookup_results;
    assert.equal(results[0].total, 1);
    assert.equal(results[0].records[0].id, old.id);
    return JSON.stringify({message: '두 달쯤 전에 카카오 면접 준비를 마쳤어요. 중요로 표시해 둘게요.', actions: [{op: 'update', id: old.id, fields: {priority: '높음'}}]});
  });
  try {
    const reply = await runAgent('예전에 회사 대비했던 거 언제였지? 중요 표시해 줘', [old, ...filler], claude, [], 'Claude');
    assert.equal(seen.length, 2);
    assert.match(reply.text, /카카오 면접/);
    assert.equal(reply.next!.find(x => x.id === old.id)!.priority, '높음');
  } finally { reset(); }
});

test('lookups stop after three rounds and every message stays within what the model bridges accept', async () => {
  const many = Array.from({length: 900}, (_, i) => ({...blank(addDays(now, -(i % 400))), title: '아주 긴 제목의 공부 기록 ' + i + ' '.repeat(40) + '알고리즘', category: '공부'}));
  const seen = withModel(() => JSON.stringify({lookup: [{text: '알고리즘', limit: 120}]}));
  try {
    const reply = await runAgent('알고리즘 공부 기록 전부 찾아 줘', many, claude, [], 'Claude');
    assert.equal(reply.error, true);
    assert.equal(seen.length, 4);
    for (const history of seen) for (const m of history) assert.ok(m.content.length <= 30000, String(m.content.length));
    assert.ok(seen.at(-1)!.length <= 21);
  } finally { reset(); }
});

test('lookup matches words, periods, categories and status', () => {
  const items: Item[] = [
    {...blank('2026-09-03'), title: '포트폴리오 README 다듬기', category: '취업', done: true},
    {...blank('2026-10-10'), title: '포폴 피드백 받기', category: '취업'},
    {...blank('2026-10-12'), title: '알고리즘 스터디', category: '공부', priority: '높음'},
  ];
  assert.equal(lookup(items, {text: '포트폴리오 readme'}).total, 1);
  assert.equal(lookup(items, {text: '포폴 포트폴리오'}).match, 'any');
  assert.equal(lookup(items, {from: '2026-10-01', to: '2026-10-31'}).total, 2);
  assert.equal(lookup(items, {category: '취업', done: false}).records[0].title, '포폴 피드백 받기');
  assert.equal(lookup(items, {important: true}).total, 1);
  assert.equal(lookup(items, {}).total, 0);
  assert.deepEqual(lookup(items, {from: '2026-09-01', order: 'asc'}).records.map(x => x.date), ['2026-09-03', '2026-10-10', '2026-10-12']);
});

test('Daru changes daily times, routines and memory, and opens screens, all or nothing', async () => {
  const p = {...emptyProfile(), memory: [{id: 'm1', text: '아침형 인간', source: 'me' as const, at: ''}]};
  const ok = applyAppOps(p, [
    {op: 'daily', slot: 'lunch', start: '12:30', end: '13:30'},
    {op: 'routine_add', title: '밤 10시 내일 일정', repeat: 'daily', time: '22:00', action: 'upcoming'},
    {op: 'routine_update', id: 'weekly-review', on: true},
    {op: 'forget', id: 'm1'},
    {op: 'open', view: 'month', date: '2026-10-01'},
  ]);
  assert.ok(!('error' in ok));
  if ('error' in ok) return;
  assert.deepEqual(ok.profile.daily.slots.lunch, {on: true, start: '12:30', end: '13:30'});
  assert.ok(ok.profile.routines.some(r => r.title === '밤 10시 내일 일정' && r.time === '22:00'));
  assert.equal(ok.profile.routines.find(r => r.id === 'weekly-review')!.on, true);
  assert.equal(ok.profile.memory.length, 0);
  assert.deepEqual(ok.open, {view: 'month', date: '2026-10-01'});
  assert.equal(ok.lines.length, 5);
  for (const bad of [
    [{op: 'daily', slot: 'nap', start: '13:00'}], [{op: 'daily', slot: 'lunch', start: '25:00'}],
    [{op: 'routine_add', title: '알림', repeat: 'daily', time: '09:00', action: 'remind'}],
    [{op: 'routine_add', title: '주간', repeat: 'weekly', time: '09:00', action: 'brief'}],
    [{op: 'routine_delete', id: 'nope'}], [{op: 'open', view: 'admin'}], [{op: 'shell'}],
    [{op: 'daily', slot: 'lunch', start: '12:30', end: '13:30'}, {op: 'forget', id: 'nope'}],
  ]) assert.ok('error' in applyAppOps(p, bad), JSON.stringify(bad));

  withModel(() => JSON.stringify({message: '점심을 12시 30분으로 옮겼어요.', app: [{op: 'daily', slot: 'lunch', start: '12:30', end: '13:30'}]}));
  try {
    const reply = await runAgent('점심 시간 12시 반으로 바꿔 줘', [], claude, [], 'Claude', p);
    assert.equal(reply.app?.ops.length, 1);
    assert.deepEqual(reply.changes, ['점심 식사 · 12:30–13:30']);
  } finally { reset(); }
});
