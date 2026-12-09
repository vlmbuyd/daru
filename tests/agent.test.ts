import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';
import {blank, type Item} from '../src/domain';
import {backlog, classify, organize, plan, urgency, urgencyLabel, AGENT_RULES} from '../src/rules';
const {createClaude, transcript, friendlyError} = createRequire(import.meta.url)('../electron/claude.cjs');

const NOW = '2026-12-09';
const make = (title: string, date: string, extra: Partial<Item> = {}): Item => ({...blank(date), title, kind: 'task', ...extra});

test('classify learns from the person’s own history and keywords', () => {
  const history = [
    make('knot 디자인 리뷰', '2026-12-01', {category: '프로젝트'}),
    make('knot 회의록', '2026-12-02', {category: '프로젝트'}),
    make('knot QA', '2026-12-03', {category: '프로젝트'}),
  ];
  assert.equal(classify('knot 배포 확인', history), '프로젝트');
  assert.equal(classify('HTTP 네트워크 공부 (1-1~1-8)'), '공부');
  assert.equal(classify('이력서 다듬기'), '취업');
  assert.equal(classify('점심 약속'), '생활·식사');
  assert.equal(classify('ㅁㄴㅇㄹ'), undefined, 'unsure stays uncategorized');
});

test('organize only touches uncategorized records, never an explicit 미분류', () => {
  const a = make('HTTP 네트워크 공부', NOW);
  const b = make('알 수 없는 일', NOW);
  const c = make('네트워크 공부 복습', NOW, {category: '미분류'});
  const changes = organize([a, b, c]);
  assert.deepEqual(changes.map(x => [x.item.title, x.category]), [['HTTP 네트워크 공부', '공부']]);
});

test('backlog ranks slipped tasks by urgency and skips routines and done', () => {
  const old = make('블로그 퇴고', '2026-12-01');
  const deadline = make('KCD 지원', '2026-12-08', {category: '취업', deadline: true});
  const done = make('끝난 일', '2026-12-05', {done: true});
  const routine = make('취침', '2026-12-07', {routine: true});
  const list = backlog([old, deadline, done, routine], NOW);
  assert.deepEqual(list.map(x => x.title), ['KCD 지원', '블로그 퇴고']);
  assert.equal(urgencyLabel(urgency(deadline, NOW)), '높음');
});

test('plan finds the current and next items of the day', () => {
  const a = make('오전 공부', NOW, {time: '09:00', duration: 120});
  const b = make('오후 회의', NOW, {kind: 'event', time: '14:00', duration: 60});
  const p = plan([a, b], NOW, 10 * 60);
  assert.equal(p.current?.title, '오전 공부');
  assert.equal(p.next?.title, '오후 회의');
  assert.equal(p.open.length, 2);
});

test('every AI gets the same rules', () => {
  for (const phrase of ['공부', '취업', '프로젝트', '생활·식사', 'JSON']) assert.ok(AGENT_RULES.includes(phrase), phrase);
});

test('Claude Code runner: transcript, errors, and a JSON result', async () => {
  assert.match(transcript([{role: 'user', content: '안녕'}, {role: 'assistant', content: '네'}, {role: 'user', content: '브리핑'}]), /이전 대화:[\s\S]*지금 요청:\n브리핑$/);
  assert.match(friendlyError('Invalid API key · Please run /login'), /로그인이 필요해요/);
  assert.match(friendlyError('429 rate limited'), /사용 한도/);

  const calls: string[][] = [];
  let stdin = '';
  const spawnImpl = (_bin: string, args: string[]) => {
    calls.push(args);
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(), stderr: new EventEmitter(), kill() {},
      stdin: {end(text: string) {
        stdin = text;
        setImmediate(() => { child.stdout.emit('data', JSON.stringify({result: '{"message":"좋아요","actions":[]}'})); child.emit('close', 0); });
      }},
    });
    return child;
  };
  const claude = createClaude({spawnImpl, home: '/nowhere', exists: (f: string) => f === '/opt/homebrew/bin/claude'});
  assert.deepEqual((await claude.status()).available, true);
  const reply = await claude.ask([{role: 'user', content: '오늘 브리핑'}], 'sonnet', 'RULES');
  assert.equal(reply, '{"message":"좋아요","actions":[]}');
  assert.equal(stdin, '지금 요청:\n오늘 브리핑');
  assert.ok(calls[0].includes('--no-session-persistence') && calls[0].includes('RULES'));
  await assert.rejects(claude.ask([{role: 'user', content: 'x'}], 'gpt-5', 'RULES'), /모델/);
});
