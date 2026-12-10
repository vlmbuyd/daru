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
  assert.equal(classify('점심 약속'), '개인 약속');
  assert.equal(classify('ㅁㄴㅇㄹ'), undefined, 'unsure stays uncategorized');
});

test('organize only touches uncategorized records, never an explicit 미분류', () => {
  const a = make('HTTP 네트워크 공부', NOW);
  const b = make('알 수 없는 일', NOW);
  const c = make('네트워크 공부 복습', NOW, {category: '미분류'});
  const changes = organize([a, b, c]);
  assert.deepEqual(changes.map(x => [x.item.title, x.category]), [['HTTP 네트워크 공부', '공부']]);
});

test('personal meals, meetings, preparation, everyday routines and studying remain distinct', () => {
  const groups: Record<string,string[]> = {
    '개인 약속': ['점심 약속', '민지랑 저녁', '동료와 점심 식사', '가족 모임', '친구 만나기', '부모님과 외식', '팀 회식', '데이트'],
    회의: ['주간 회의', '팀 미팅', '프로젝트 회의', '아침 스크럼', '고객사 미팅', '저녁 화상 회의', 'Team sync', '스프린트 회고'],
    프로젝트: ['기획 회의록 정리', '팀 미팅 자료 준비', '앱 업데이트 배포', '프로젝트 개발'],
    공부: ['저녁 영어 공부', '아침 강의', '자바스크립트 스터디 모임'],
    취업: ['온라인 면접', '저녁 커피챗'],
    '생활·식사': ['아침 식사', '점심', '저녁 먹기', '취침', '운동', '아침 산책'],
  };
  for (const [key, titles] of Object.entries(groups)) {
    for (const title of titles) assert.equal(classify(title), key, title);
  }
  const old = ['월요일 팀 회의','화요일 팀 회의'].map(title => make(title, NOW, {category:'프로젝트'}));
  const manual = make('기획 회의', NOW, {category:'공부'});
  const incoming = make('내일 팀 회의', NOW);
  assert.deepEqual(organize([...old, manual, incoming]), [{item:incoming, category:'회의'}]);
  assert.equal(manual.category, '공부');
  const lunches = ['민지와 점심 식사','친구와 점심 식사'].map(title => make(title, NOW, {category:'개인 약속'}));
  assert.equal(classify('점심 식사', lunches), '생활·식사');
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
  for (const phrase of ['공부', '취업', '프로젝트', '생활', '개인 약속', '회의', 'JSON', 'line:<name>', 'coffee', 'svg:<path data>']) assert.ok(AGENT_RULES.includes(phrase), phrase);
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
  const execFileImpl = (_bin: string, args: string[], options: any, done: (error: null, output: string) => void) => {
    assert.deepEqual(args, ['auth', 'status']);
    assert.equal(options.env.ANTHROPIC_API_KEY, undefined);
    assert.equal(options.env.CLAUDE_CODE_USE_BEDROCK, undefined);
    assert.equal(options.env.CLAUDE_CODE_OAUTH_TOKEN, undefined);
    done(null, JSON.stringify({authMethod: 'claude.ai'}));
  };
  const claude = createClaude({spawnImpl, execFileImpl, home: '/nowhere',
    env: {ANTHROPIC_API_KEY: 'fixture', CLAUDE_CODE_USE_BEDROCK: '1', CLAUDE_CODE_OAUTH_TOKEN: 'fixture'},
    exists: (f: string) => f === '/opt/homebrew/bin/claude'});
  assert.deepEqual((await claude.status()).available, true);
  const reply = await claude.ask([{role: 'user', content: '오늘 브리핑'}], 'sonnet', 'RULES');
  assert.equal(reply, '{"message":"좋아요","actions":[]}');
  assert.equal(stdin, '지금 요청:\n오늘 브리핑');
  assert.ok(calls[0].includes('--no-session-persistence') && calls[0].includes('RULES'));
  assert.deepEqual(JSON.parse(calls[0][calls[0].indexOf('--settings') + 1]), {forceLoginMethod: 'claudeai'});
  await assert.rejects(claude.ask([{role: 'user', content: 'x'}], 'gpt-5', 'RULES'), /모델/);
});

test('Claude Code never receives a prompt on an API, third-party, unknown or signed-out account', async () => {
  const history = [{role: 'user', content: '내일 회의'}];
  const states = ['api_key', 'api_key_helper', 'oauth_token', 'third_party', 'none', 'unknown']
    .map(authMethod => JSON.stringify({authMethod, loggedIn: true}));
  states.push('invalid JSON', '{}', JSON.stringify({authMethod: 'claude.ai', loggedIn: false}));
  let starts = 0;
  for (const output of states) {
    const claude = createClaude({
      env: {}, exists: () => true, home: '/nowhere', spawnImpl: () => { starts++; },
      execFileImpl: (_bin: string, _args: string[], _options: unknown, done: Function) => done(null, output),
    });
    await assert.rejects(claude.ask(history, 'sonnet', 'RULES'), /구독 로그인/);
  }
  assert.equal(starts, 0);
});

test('cancelling a Claude login check cannot start an inference', async () => {
  const controller = new AbortController();
  const claude = createClaude({
    env: {}, exists: () => true, home: '/nowhere', spawnImpl: () => assert.fail('cancelled'),
    execFileImpl: (_bin: string, _args: string[], options: any, done: Function) => {
      assert.equal(options.signal, controller.signal);
      controller.abort();
      done(null, JSON.stringify({authMethod: 'claude.ai'}));
    },
  });
  await assert.rejects(claude.ask([{role: 'user', content: '내일 회의'}], 'sonnet', 'RULES', controller.signal), {name: 'AbortError'});
});
