import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {addDays, blank, categories, today} from '../src/domain';
import {addItems, completeItem, listItems, updateItem} from '../src/core';

const {Store} = createRequire(import.meta.url)('../electron/storage.cjs');
const BASE = '2026-12-04';

test('core rules: clear lines save, ambiguous or overlapping ones wait', () => {
  const existing = {...blank('2026-12-05', '15:00'), title: '가짜 기존 일정'};
  const clear = addItems([existing], {text: '내일 오전 10시 가짜 산책\n가짜 할 일'}, BASE);
  assert.equal(clear.saved, true);
  assert.equal(clear.next?.length, 3);

  const ambiguous = addItems([existing], {text: '내일 3시 가짜 운동'}, BASE);
  assert.equal(ambiguous.saved, false);
  assert.ok(ambiguous.message.includes('오전'));

  const overlap = addItems([existing], {text: '내일 오후 3시 가짜 회의'}, BASE);
  assert.equal(overlap.saved, false);
  const forced = addItems([existing], {text: '내일 오후 3시 가짜 회의', confirm: true}, BASE);
  assert.equal(forced.saved, true);
  assert.equal(forced.next?.find(x => x.id === existing.id)?.time, '15:00', 'existing event never moves');

  const structured = addItems([], {items: [{title: '가짜 구조화', date: '2026-12-06', time: '09:00', kind: 'event'}]}, BASE);
  assert.equal(structured.saved, true);
  assert.equal(addItems([], {items: [{title: 'x', source: 'hack'}]}).saved, false);

  const moved = updateItem([existing], existing.id, {time: '16:00'});
  assert.equal(moved.next?.[0].time, '16:00');
  assert.equal(updateItem([existing], 'missing', {time: '16:00'}).saved, false);
  assert.equal(completeItem([existing], existing.id).next?.[0].done, true);
  assert.equal(listItems([existing], {from: '2026-12-05', to: '2026-12-05'}).length, 1);
  assert.equal(listItems([existing], {from: '2026-12-06'}).length, 0);
});

test('store refuses to overwrite changes made elsewhere', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'daru-store-'));
  try {
    const app = new Store(dir), other = new Store(dir);
    await app.read();
    await other.update(() => [{...blank(), title: '가짜 MCP 항목'}]);
    assert.equal(await app.changedOutside(), true);
    await assert.rejects(app.write([]), (e: {code?: string}) => e.code === 'CONFLICT');
    assert.equal((await app.read()).length, 1);
    await app.write([]);
    assert.deepEqual(await other.read(), []);
  } finally { await rm(dir, {recursive: true, force: true}); }
});

test('MCP server speaks JSON-RPC over stdio and saves through the shared store', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'daru-mcp-'));
  const child = spawn(process.execPath, ['electron/mcp.cjs'], {env: {...process.env, DARU_DATA_DIR: dir}, stdio: ['pipe', 'pipe', 'inherit']});
  const pending = new Map<number, (v: any) => void>();
  let buffer = '';
  child.stdout.on('data', chunk => {
    buffer += chunk;
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const msg = JSON.parse(buffer.slice(0, i)); buffer = buffer.slice(i + 1);
      pending.get(msg.id)?.(msg); pending.delete(msg.id);
    }
  });
  let next = 0;
  const call = (method: string, params?: object) => new Promise<any>(resolve => {
    const id = ++next; pending.set(id, resolve);
    child.stdin.write(JSON.stringify({jsonrpc: '2.0', id, method, params}) + '\n');
  });
  try {
    const init = await call('initialize', {protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 'test', version: '0'}});
    assert.equal(init.result.protocolVersion, '2025-06-18');
    child.stdin.write(JSON.stringify({jsonrpc: '2.0', method: 'notifications/initialized'}) + '\n');
    const definitions = (await call('tools/list')).result.tools;
    const tools = definitions.map((t: {name: string}) => t.name);
    assert.deepEqual(tools, ['daru_list', 'daru_add', 'daru_update', 'daru_brief', 'daru_organize', 'daru_remember', 'daru_complete']);
    const fields = (name: string) => definitions[tools.indexOf(name)].inputSchema.properties;
    assert.deepEqual(fields('daru_add').items.items.properties.category.enum, Object.keys(categories));
    assert.deepEqual(fields('daru_update').fields.properties.category.enum, Object.keys(categories));

    const tomorrow = addDays(today(), 1);
    const add = await call('tools/call', {name: 'daru_add', arguments: {text: '내일 오전 9시 가짜 MCP 회의'}});
    assert.equal(JSON.parse(add.result.content[0].text).saved, true);
    const file = JSON.parse(await readFile(join(dir, 'records.json'), 'utf8'));
    assert.equal(file[0].date, tomorrow);
    assert.equal(file[0].time, '09:00');
    assert.equal(file[0].category, '회의');

    const wait = await call('tools/call', {name: 'daru_add', arguments: {text: '내일 3시 가짜 운동'}});
    assert.equal(JSON.parse(wait.result.content[0].text).saved, false);
    assert.equal(JSON.parse(await readFile(join(dir, 'records.json'), 'utf8')).length, 1);

    const done = await call('tools/call', {name: 'daru_complete', arguments: {id: file[0].id}});
    assert.equal(JSON.parse(done.result.content[0].text).saved, true);
    const list = await call('tools/call', {name: 'daru_list', arguments: {include_done: true, from: tomorrow, to: tomorrow}});
    assert.equal(JSON.parse(list.result.content[0].text)[0].done, true);

    assert.equal((await call('nope')).error.code, -32601);
    await writeFile(join(dir, 'records.json'), 'broken');
    const broken = await call('tools/call', {name: 'daru_add', arguments: {text: '가짜 할 일'}});
    assert.equal(broken.result.isError, true);
    assert.equal(await readFile(join(dir, 'records.json'), 'utf8'), 'broken', 'a corrupt file is left alone');
  } finally {
    child.kill();
    await rm(dir, {recursive: true, force: true});
  }
});
