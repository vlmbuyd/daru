import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runAgent} from '../src/agent';
import {addDays, blank, today, type Item} from '../src/domain';

Object.assign(globalThis, {window: {}});
const local = (input: string, items: Item[] = [], selected?: string) =>
  runAgent(input, items, {provider: 'local', model: ''}, [], '', undefined, selected);
const now = today(), tomorrow = addDays(now, 1);
const report = {...blank(now), title: '결산', deadline: true};
const meeting = {...blank(now), title: '팀 발표', monthly: true};

test('day and week questions answer without saving the request or mixing in unrelated deadlines', async () => {
  const items = [report, meeting, {...blank(now), title: '원고 제출 기한'},
    {...blank(now), title: '접수 마감', done: true}, {...blank(tomorrow), title: '다음 마감'}];
  for (const request of ['오늘 마감 있어요?', '오늘까지 마감할 거 알려줘', '오늘 마감', '오늘까지 뭐 해야 해요?']) {
    const reply = await local(request, items);
    assert.equal(reply.next, undefined, request);
    assert.equal(reply.review, undefined, request);
    assert.match(reply.text, /결산/);
    assert.match(reply.text, /원고 제출 기한/);
    assert.doesNotMatch(reply.text, /접수 마감|다음 마감|팀 발표/);
  }
  for (const request of ['이번 주 요약', '이번주에 뭐 있어요?', '이번 주 일정']) {
    const reply = await local(request, items);
    assert.equal(reply.next, undefined, request);
    assert.match(reply.text, /팀 발표/);
    assert.match(reply.text, /결산/);
  }
  const weekly = await local('이번 주 마감할 일 알려 줘', items);
  assert.match(weekly.text, /결산/);
  assert.doesNotMatch(weekly.text, /팀 발표|접수 마감/);
  assert.match((await local('오늘 마감 있어요?')).text, /없어요/);
  assert.match((await local('선택한 날 마감 알려 줘', items, tomorrow)).text, /다음 마감/);
});

test('deletion resolves particles and dates, always requesting review for one matching row', async () => {
  const other = {...blank(tomorrow), title: '결산'};
  for (const request of ['결산 삭제', '결산을 삭제해줘', '결산 지워 주세요', '삭제 결산', '오늘 결산 삭제해줘']) {
    const reply = await local(request, [report]);
    assert.equal(reply.next, undefined, request);
    assert.equal(reply.review?.[0].remove, true, request);
    assert.equal(reply.review?.[0].before, report, request);
  }
  assert.equal((await local('결산 삭제', [report, other])).review, undefined);
  assert.equal((await local('오늘 결산 삭제해줘', [report, other])).review?.[0].before, report);
  assert.equal((await local('내일 결산을 삭제해 줘', [report, other])).review?.[0].before, other);
  assert.equal((await local('오늘 결산 삭제해줘', [other])).review, undefined);
  assert.equal((await local('결산 삭제')).next, undefined);
});

test('explicit additions precede topic words and preserve normal quick input, notes and reviews', async () => {
  for (const request of ['오늘 15시 회의 일정 추가해줘', '오늘 오후 3시 회의 등록해 주세요', '오늘 15시 회의']) {
    const reply = await local(request);
    assert.equal(reply.next?.[0].title, '회의', request);
    assert.equal(reply.next?.[0].date, now);
    assert.equal(reply.next?.[0].time, '15:00');
  }
  assert.equal((await local('오늘 결산 마감')).next?.[0].deadline, true);
  assert.equal((await local('내일 15시 회의록 정리')).next?.[0].title, '회의록 정리');
  assert.equal((await local('오늘 수강 등록하기')).next?.[0].title, '수강 등록하기');
  assert.equal((await local('오늘 3시 회의 일정 추가해 줘')).review?.length, 1);
  assert.equal((await local('그날 16시 발표 추가해줘', [], tomorrow)).next?.[0].date, tomorrow);
  assert.equal((await local('메모: 오늘 마감 있어요?')).next?.[0].kind, 'note');
  assert.equal((await local('완료 결산', [report])).next?.[0].done, true);
  assert.equal((await local('수정 결산 => 비용 정리', [report])).next?.[0].title, '비용 정리');
  assert.equal((await local('수정 결산 => 항목 추가', [report])).next?.[0].title, '항목 추가');
});

test('unfinished commands and mixed questions never become new task titles', async () => {
  for (const request of ['삭제', '삭제해 줘', '추가해줘', '오늘 15시 일정 추가해줘', '수정 결산', '결산 완료해줘',
    '결산 옮겨 줘', '언제 끝나요?', '회의 시간 바꿔줘', '내일 오후 3시 발표\n결산 삭제', '오늘 마감 있어요?\n내일 회의',
    '결산 수정해', '수정 결산 추가해줘', '기록을 분류해도 돼?', '밀린 일 옮겨도 돼?']) {
    const reply = await local(request, [report]);
    assert.equal(reply.next, undefined, request);
    assert.equal(reply.review, undefined, request);
  }
});

test('subscription models still receive the unmodified request', async () => {
  const calls: string[] = [];
  window.daru = {askAgent: async (provider: string, messages: {content: string}[]) => {
    calls.push(provider + ' ' + JSON.parse(messages.at(-1)!.content).request);
    return '{"message":"모델 답변","actions":[]}';
  }} as unknown as NonNullable<Window['daru']>;
  for (const provider of ['chatgpt', 'claude'] as const) {
    const reply = await runAgent('오늘 마감 있어요?', [report], {provider, model: 'test'}, []);
    assert.equal(reply.text, '모델 답변');
  }
  assert.deepEqual(calls, ['chatgpt 오늘 마감 있어요?', 'claude 오늘 마감 있어요?']);
});
