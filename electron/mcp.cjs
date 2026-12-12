#!/usr/bin/env node
// Local MCP server (stdio) for Claude Desktop and Claude Code.
// It reads and writes the same records.json as the Mac app, through the same
// rules (src/core.ts) and the same locked, conflict-checked store.
// Nothing is sent anywhere: the server only talks to the client that started it.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const readline = require('node:readline');
const {Store} = require('./storage.cjs');

const {dataDirectory, recoverRenamedRecords} = require('./dataDirectory.cjs');
const DATA_DIR = dataDirectory(path.join(os.homedir(), 'Library', 'Application Support'), process.env.DARU_DATA_DIR);
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const store = new Store(DATA_DIR);
const core = import('./core.mjs').then(async c => {
  if (!process.env.DARU_DATA_DIR) await recoverRenamedRecords(DATA_DIR, c.validate).catch(error => console.error('Record recovery:', error.message));
  return c;
});

const date = {type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$'};
const tools = categoryNames => [
  {
    name: 'daru_list',
    description: '플롭 일정과 할 일을 읽습니다. 기본 범위는 오늘부터 7일이고, 날짜 없는 할 일도 함께 돌려줍니다. 날짜는 Asia/Seoul 기준입니다.',
    inputSchema: {type: 'object', additionalProperties: false, properties: {
      from: date, to: date,
      include_done: {type: 'boolean', description: '완료한 항목도 포함'},
      include_undated: {type: 'boolean', description: '날짜 없는 항목 포함 (기본 true)'},
      search: {type: 'string', description: '제목이나 태그에서 찾을 말'},
    }},
    annotations: {readOnlyHint: true},
  },
  {
    name: 'daru_add',
    description: '할 일, 일정, 메모를 추가합니다. text에 사용자가 쓴 한국어 문장을 줄마다 하나씩 넣으면 빠른 입력과 같은 규칙으로 해석합니다. 분명한 줄만 있으면 바로 저장하고, 날짜나 오전/오후가 모호하거나 시간이 겹치면 아무것도 저장하지 않고 확인할 내용을 돌려줍니다. 사용자에게 확인받은 뒤 items(구조화된 값)나 confirm: true로 다시 호출하세요. 기존 일정은 절대 옮기지 않습니다.',
    inputSchema: {type: 'object', additionalProperties: false, properties: {
      text: {type: 'string', description: '한 줄에 하나씩. 예: "내일 오후 3시 스터디 #공부"'},
      items: {type: 'array', maxItems: 20, items: {type: 'object', additionalProperties: false, properties: {
        title: {type: 'string'}, kind: {enum: ['task', 'event', 'note']}, date, time: {type: 'string', pattern: '^\\d{2}:\\d{2}$'},
        duration: {type: 'integer', minimum: 15, maximum: 1440}, done: {type: 'boolean'},
        category: {enum: categoryNames, description: '생략하면 사용자의 기존 분류 패턴으로 자동 분류'}, priority: {enum: ['보통', '높음']},
        monthly: {type: 'boolean', description: '월간에 표시할지 직접 지정할 때만 사용'}, routine: {type: 'boolean'}, deadline: {type: 'boolean'},
      }, required: ['title']}},
      confirm: {type: 'boolean', description: '사용자가 경고를 보고 그대로 저장하기로 했을 때만 true'},
    }},
  },
  {
    name: 'daru_update',
    description: 'id로 항목 하나를 바꿉니다. 바꿀 수 있는 값은 title, kind, date, time, duration, done, category, priority, monthly, routine, deadline입니다. 다른 일정과 겹치면 저장하지 않고 알려 주며, 사용자가 원할 때만 confirm: true로 다시 호출하세요.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['id', 'fields'], properties: {
      id: {type: 'string'},
      fields: {type: 'object', additionalProperties: false, properties: {
        title: {type: 'string'}, kind: {enum: ['task', 'event', 'note']}, date, time: {type: 'string'},
        duration: {type: 'integer', minimum: 15, maximum: 1440}, done: {type: 'boolean'},
        category: {enum: categoryNames, description: '분류를 바꿀 때만 지정해 주세요.'}, priority: {enum: ['보통', '높음']},
        monthly: {type: 'boolean', description: '월간에 표시할지 직접 지정할 때만 사용'}, routine: {type: 'boolean'}, deadline: {type: 'boolean'},
      }},
      confirm: {type: 'boolean'},
    }},
  },
  {
    name: 'daru_brief',
    description: '사용자에 대한 메모리(about_me)와 켜 둔 루틴, 오늘 계획, 지금 하는 일과 다음 일, 우선순위 순으로 정렬한 미완료(지난 날짜에 못 끝낸) 할 일, 오늘 메모, 7일 안의 일정을 돌려줍니다. 브리핑이나 하루 계획을 세울 때 먼저 호출하세요.',
    inputSchema: {type: 'object', additionalProperties: false, properties: {date}},
    annotations: {readOnlyHint: true},
  },
  {
    name: 'daru_organize',
    description: '분류가 없는 항목을 사용자의 기존 분류 패턴(같은 [태그]나 첫 단어)과 키워드로 자동 분류합니다. 확실하지 않은 항목은 그대로 둡니다.',
    inputSchema: {type: 'object', additionalProperties: false, properties: {}},
  },
  {
    name: 'daru_remember',
    description: '사용자에 대해 기억할 사실(학습 습관, 일상 루틴, 선호, 목표 등)을 플롭 메모리에 한 줄로 저장합니다. 플롭 앱과 연결된 모든 AI가 같은 메모리를 봅니다. 사용자가 직접 알려 준 것만 저장하세요.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['text'], properties: {text: {type: 'string', maxLength: 300}}},
  },
  {
    name: 'daru_complete',
    description: 'id로 항목을 완료하거나(done 기본 true) 완료를 취소합니다.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['id'], properties: {id: {type: 'string'}, done: {type: 'boolean'}}},
  },
];

const text = (value, isError = false) => ({content: [{type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2)}], isError});

async function write(run) {
  let outcome;
  try {
    await store.update(items => { outcome = run(items); return outcome.saved ? outcome.next : undefined; });
  } catch (error) {
    return text(`저장하지 못했어요: ${error.message}`, true);
  }
  return text({saved: outcome.saved, message: outcome.message, items: outcome.items}, !outcome.saved && !outcome.items.length);
}

const PROFILE = path.join(DATA_DIR, 'profile.json');
async function readProfile() {
  try { return JSON.parse(await fs.promises.readFile(PROFILE, 'utf8')); } catch { return undefined; }
}
async function writeProfile(value) {
  await fs.promises.mkdir(DATA_DIR, {recursive: true});
  await fs.promises.writeFile(PROFILE + '.tmp', JSON.stringify(value), {mode: 0o600});
  await fs.promises.rename(PROFILE + '.tmp', PROFILE);
}

async function callTool(name, args = {}) {
  const c = await core;
  switch (name) {
    case 'daru_list': return text(c.listItems(await store.read(), args));
    case 'daru_add': return write(items => c.addItems(items, args));
    case 'daru_brief': {
      const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'}).formatToParts(new Date()).map(p => [p.type, p.value]));
      const items = await store.read();
      const profile = c.retireMemories(c.cleanProfile(await readProfile()),items);
      return text({...c.profileForAgent(profile), ...c.briefing(items, args.date, args.date ? -1 : Number(parts.hour) * 60 + Number(parts.minute))});
    }
    case 'daru_remember': {
      if (typeof args.text !== 'string' || !args.text.trim()) return text('text가 필요해요.', true);
      const profile = c.cleanProfile(await readProfile() ?? c.emptyProfile());
      const next = c.addMemory(profile, args.text, 'conversation');
      if (next === profile) return text('이미 기억하고 있거나 개인 기억에 해당하지 않는 내용이에요. 일정 변경과 분류 지시는 해당 도구로 처리해 주세요.');
      await writeProfile(next);
      return text({saved: true, message: '기억했어요.', about_me: c.profileForAgent(next).about_me});
    }
    case 'daru_organize': return write(items => c.organizeItems(items));
    case 'daru_update':
      if (typeof args.id !== 'string' || !args.fields) return text('id와 fields가 필요해요.', true);
      return write(items => c.updateItem(items, args.id, args.fields, args.confirm === true));
    case 'daru_complete':
      if (typeof args.id !== 'string') return text('id가 필요해요.', true);
      return write(items => c.completeItem(items, args.id, args.done !== false));
    default: return null;
  }
}

async function handle(msg) {
  const {id, method, params} = msg;
  switch (method) {
    case 'initialize': {
      const c = await core;
      const asked = params?.protocolVersion;
      return {
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: {tools: {}},
        serverInfo: {name: 'daru', version: require('../package.json').version},
        instructions: '플롭 일정 도구입니다. 저장 전 확인이 필요하다는 결과가 오면 사용자에게 보여 주고 답을 받은 뒤 다시 호출하세요. 브리핑이나 계획은 daru_brief로 시작하세요. 다음 규칙은 플롭 앱 안의 에이전트와 같아요: ' + c.AGENT_RULES.replace(/Reply ONLY with JSON[^.]*\./, '').replace(/Actions are applied immediately and the user can undo them, so /, ''),
      };
    }
    case 'ping': return {};
    case 'tools/list': return {tools: tools((await core).CATEGORY_NAMES)};
    case 'tools/call': {
      const result = await callTool(params?.name, params?.arguments);
      if (!result) throw Object.assign(Error(`알 수 없는 도구: ${params?.name}`), {code: -32602});
      return result;
    }
    default:
      if (id === undefined) return undefined; // notification
      throw Object.assign(Error(`지원하지 않는 메서드: ${method}`), {code: -32601});
  }
}

const send = obj => process.stdout.write(JSON.stringify(obj) + '\n');
const rl = readline.createInterface({input: process.stdin});
const inflight = new Set();
rl.on('line', line => {
  const job = onLine(line);
  inflight.add(job);
  job.finally(() => inflight.delete(job));
});
async function onLine(line) {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { send({jsonrpc: '2.0', id: null, error: {code: -32700, message: 'Parse error'}}); return; }
  try {
    const result = await handle(msg);
    if (msg.id !== undefined && result !== undefined) send({jsonrpc: '2.0', id: msg.id, result});
  } catch (error) {
    if (msg.id !== undefined) send({jsonrpc: '2.0', id: msg.id, error: {code: error.code || -32603, message: error.message}});
  }
}
// Finish pending saves before exiting when the client closes stdin.
rl.on('close', () => { void Promise.allSettled([...inflight]).then(() => process.exit(0)); });
