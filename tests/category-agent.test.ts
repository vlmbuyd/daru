import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runAgent} from '../src/agent';
import {applyCategoryOps, categoryCommand, findCategory} from '../src/categoryOps';
import {categorySet} from '../src/prefs';
import {annualItem, annualParts, nextBirthday} from '../src/birthdays';
import {blank, categoryKey, isBirthday, today, type Item} from '../src/domain';

Object.assign(globalThis, {window: {}});
const local = (input: string, items: Item[] = []) => runAgent(input, items, {provider: 'local', model: ''}, [], '');
const now = today();

test('Daru adds a category with a fitting icon, renames it and moves records by word or category', async () => {
  const added = await local('‘커피챗’ 카테고리를 추가하고 관련 아이콘도 넣어 줘');
  const set = added.categories!.next;
  const key = findCategory(set, '커피챗')!;
  assert.ok(key.startsWith('custom:'));
  assert.equal(set.categoryIcons[key], 'line:coffee');
  assert.match(added.text, /커피챗.*만들고 커피 아이콘을 붙였어요/);
  assert.deepEqual(added.categories!.previous, categorySet(), 'the reply carries the set to restore on undo');

  const rename = categoryCommand('프로젝트 분류 이름을 업무로 바꿔 줘', set);
  assert.deepEqual(rename, {ops: [{op: 'update', name: '프로젝트', new_name: '업무'}]});
  const icon = categoryCommand('공부 분류 아이콘을 📚로 바꿔 줘', set);
  assert.deepEqual(icon, {ops: [{op: 'update', name: '공부', icon: '📚'}]});
  assert.deepEqual(categoryCommand('커피챗 분류 지워 줘', set), {ops: [{op: 'delete', name: '커피챗'}]});

  const items = [{...blank(now), title: '선배 커피챗', category: '개인 약속'}, {...blank(now), title: '회의록 정리', category: '프로젝트'}];
  const moved = await local('커피챗 들어간 일정을 학습·성장으로 옮겨 줘', items);
  assert.equal(moved.next!.find(x => x.title === '선배 커피챗')!.category, '공부');
  assert.equal(moved.next!.find(x => x.title === '회의록 정리')!.category, '프로젝트');
  assert.equal(moved.undo!.previous.length, 1);
  const all = await local('프로젝트 분류 일정을 학습·성장으로 옮겨 줘', items);
  assert.equal(all.next!.find(x => x.title === '회의록 정리')!.category, '공부');
});

test('a split request makes the new category and explains how records get sorted', async () => {
  const reply = await local('카테고리를 프로젝트랑 업무로 나눠서 다시 분류해 줘');
  assert.ok(findCategory(reply.categories!.next, '업무'));
  assert.match(reply.text, /ChatGPT나 Claude/);
});

test('category changes are checked together and built-in categories are never deleted', () => {
  const set = categorySet();
  assert.match((applyCategoryOps(set, [{op: 'delete', name: '공부'}]) as {error: string}).error, /기본 분류/);
  assert.match((applyCategoryOps(set, [{op: 'create', name: '공부'}]) as {error: string}).error, /이미/);
  assert.match((applyCategoryOps(set, [{op: 'update', name: '공부', icon: 'abc'}]) as {error: string}).error, /이모지/);
  const ok = applyCategoryOps(set, [{op: 'create', name: '업무', icon: '💼'}, {op: 'update', name: '업무', color: '#123456'}]);
  assert.ok(!('error' in ok));
  if (!('error' in ok)) assert.equal(ok.set.palette[findCategory(ok.set, '업무')!], '#123456');
});

test('a model reply can create a category and use it for records in the same turn', async () => {
  const item = {...blank(now), title: '주간 업무 보고', category: '프로젝트'};
  Object.assign(globalThis, {window: {daru: {
    askAgent: async () => JSON.stringify({message: '업무 분류를 만들고 옮겼어요.',
      categories: [{op: 'create', name: '업무', icon: '💼'}],
      actions: [{op: 'update', id: item.id, fields: {category: '업무'}}]}),
  }}});
  try {
    const reply = await runAgent('업무 분류 만들고 보고 일정 옮겨 줘', [item], {provider: 'claude', model: 'x'}, [], 'Claude');
    const key = findCategory(reply.categories!.next, '업무')!;
    assert.equal(reply.next![0].category, key);
    assert.equal(categoryKey(reply.next![0].category, reply.categories!.next.palette), key);
    assert.ok(reply.changes!.some(line => /분류 추가 · 💼 업무/.test(line)));
  } finally { Object.assign(globalThis, {window: {}}); }
});

test('days to remember other than birthdays come back every year', () => {
  const day = annualItem('결혼', '기념일', '2020-05-20', []);
  assert.equal(day.title, '결혼 기념일');
  assert.ok(isBirthday(day));
  assert.equal(nextBirthday(day, '2026-06-01'), '2027-05-20');
  assert.deepEqual(annualParts(day), {name: '결혼', kind: '기념일'});
  const own = annualItem('입사일', '직접 입력', '2024-03-02', [day]);
  assert.equal(own.title, '입사일');
  assert.ok(isBirthday(own));
  assert.ok(!isBirthday({...blank('2024-03-02'), title: '입사일', kind: 'event'}), 'plain events do not repeat');
  assert.throws(() => annualItem('입사일', '직접 입력', '2025-03-02', [own]), /같은 이름/);
});
