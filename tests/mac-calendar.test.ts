import assert from 'node:assert/strict';
import {test, type TestContext} from 'node:test';
import {createRequire} from 'node:module';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validate, type Item} from '../src/domain';
import {mergeGoogle, previewGoogle} from '../src/googleCalendar';

const {createCalendarService} = createRequire(import.meta.url)('../electron/macCalendar.cjs');
const from = '2026-12-09', to = '2026-12-10';
const google = {id: 'internal-google', title: '업무', source: 'Google 개인'};
const other = {id: 'internal-icloud', title: '여행', source: 'iCloud'};
const event = {calendar: google.id, id: 'meeting', summary: '팀 회의', instance: '',
  start: {dateTime: '2026-12-09T14:55:00Z'}, end: {dateTime: '2026-12-09T15:15:00Z'}};

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'daru-calendar-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  const calls: {op: string; ids?: string[]; request?: boolean}[] = [];
  const data = {calendars: [google, other], events: [] as object[], error: ''};
  const native = {available: true, run: async (input: string) => {
    const args = JSON.parse(input);
    calls.push(args);
    if (data.error) return JSON.stringify({error: data.error});
    return JSON.stringify(args.op === 'calendars' ? {calendars: data.calendars} : {events: data.events});
  }};
  const direct = {status: async () => ({connected: false, configured: false, pending: false, writable: false})};
  const open = (available = true) => createCalendarService({app: {getPath: () => dir}, direct, native: {...native, available}});
  return {calls, data, dir, open};
}

test('only explicit selection can request access, persist opaque IDs and read the chosen calendars', async t => {
  const {calls, data, dir, open} = await fixture(t);
  const calendar = open();
  assert.equal((await calendar.status()).connected, false);
  assert.equal(calls.length, 0);
  const choices = await calendar.choices();
  assert.deepEqual(calls.slice(), [{op: 'calendars', request: true}]);
  const selected = choices.find((x: typeof google) => x.title === google.title);
  assert.equal(selected.source, google.source);
  assert.notEqual(selected.id, google.id);
  assert.equal((await calendar.status()).connected, false);
  for (const bad of [[], [selected.id, selected.id], [google.id], ['a'.repeat(64)]])
    await assert.rejects(calendar.select(bad), /캘린더/);
  const connected = await calendar.select([selected.id]);
  assert.equal(connected.writable, false);
  assert.deepEqual(connected.macSelection, [selected.id]);
  assert.equal((await readFile(join(dir, 'mac-calendars.json'), 'utf8')), JSON.stringify([selected.id]));
  assert.ok(calls.slice(1).every(c => c.op === 'calendars' && c.request === false));
  const restored = open();
  assert.deepEqual(await restored.status(), connected);
  await assert.rejects(restored.send({}), /가져올/);
  await assert.rejects(restored.connect({}), /먼저 Mac/);
  await assert.rejects(restored.list(from, '2027-12-10'), /366/);
  await assert.rejects(restored.list('2026-02-30', to), /366/);
  data.events = [event, event, {...event, calendar: other.id}, {...event, id: 'skip', status: 'cancelled'},
    {...event, id: 'series', summary: '스터디', instance: 'first', start: {date: from}, end: {date: to}},
    {...event, id: 'series', summary: '스터디', instance: 'second', start: {date: to}, end: {date: '2026-12-11'}},
    {...event, id: 'past', start: {date: '2026-12-08'}, end: {date: from}},
  ];
  const rows: Item[] = await restored.list(from, to);
  assert.deepEqual(calls.at(-1)?.ids, [google.id]);
  assert.deepEqual(rows.map(x => [x.date, x.time, x.duration]), [[from, '23:55', 5], [to, '00:00', 15], [from, '', 60], [to, '', 60]]);
  validate(rows);
  assert.ok(rows.every(x => x.google?.readOnly && x.google.account === connected.account));
  assert.ok(!JSON.stringify(rows).includes(google.id));
  const saved = mergeGoogle([], previewGoogle([], rows));
  assert.ok(previewGoogle(saved, await restored.list(from, to)).every(r => r.action === 'unchanged'));
  assert.equal(calls.filter(c => c.request).length, 1);
});

test('missing calendars and revoked permission never broaden access or prevent a local disconnect', async t => {
  const {calls, data, open} = await fixture(t);
  const calendar = open();
  data.error = 'permission';
  await assert.rejects(calendar.choices(), /전체 접근/);
  data.error = '';
  const choices = await calendar.choices();
  await calendar.select(choices.map((x: typeof google) => x.id));
  data.calendars = [other];
  await assert.rejects(calendar.list(from, to), /찾을 수 없어요/);
  assert.ok(!calls.some(c => c.op === 'events'));
  data.error = 'permission';
  await assert.rejects(calendar.list(from, to), /개인정보/);
  assert.equal(calls.at(-1)?.request, false);
  const unavailable = open(false);
  assert.equal((await unavailable.status()).macAvailable, false);
  const count = calls.length;
  assert.equal((await unavailable.disconnect()).connected, false);
  assert.equal((await open().status()).connected, false);
  assert.equal(calls.length, count);
});

test('configured direct login remains available and prevents switching sources during a read', async t => {
  const {dir} = await fixture(t);
  let connected = false, release!: () => void;
  const direct = {
    status: async () => ({connected, configured: true, pending: false, writable: connected}),
    connect: async () => { connected = true; },
    list: async () => new Promise<void>(resolve => { release = resolve; }),
    disconnect: async () => { connected = false; return {remoteRevoked: false}; },
  };
  const service = createCalendarService({app: {getPath: () => dir}, direct, native: {available: false}});
  assert.equal((await service.connect()).writable, true);
  await assert.rejects(service.choices(), /직접 연결/);
  const reading = service.list(from, to);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await service.status()).pending, true);
  await assert.rejects(service.disconnect(), /처리 중/);
  release();
  await reading;
  assert.equal((await service.disconnect()).remoteRevoked, false);
});
