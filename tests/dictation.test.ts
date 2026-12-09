import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';

const {createDictation} = createRequire(import.meta.url)('../electron/dictation.cjs');

function fakeHelper(lines: object[], code = 0) {
  const child = Object.assign(new EventEmitter(), {stdout: new PassThrough(), stdin: new PassThrough(), exitCode: null as number | null, kill() {}});
  setTimeout(() => {
    for (const l of lines) child.stdout.write(JSON.stringify(l) + '\n');
    child.stdout.end();
    child.exitCode = code;
    child.emit('close', code);
  }, 5);
  return child;
}

async function run(lines: object[], options: {polish?: boolean; transcribe?: () => Promise<string>; code?: number} = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'daru-dict-'));
  try {
    const events: {type: string; text?: string; message?: string}[] = [];
    const dictation = createDictation({
      app: {getPath: () => dir, isPackaged: false}, helper: new URL(import.meta.url).pathname, platform: 'darwin',
      spawnHelper: () => fakeHelper(lines, options.code), transcribe: options.transcribe, canPolish: async () => true,
    });
    const done = new Promise<void>(resolve => {
      void dictation.start((e: {type: string}) => { events.push(e); if (e.type === 'end') resolve(); }, {polish: options.polish ?? true});
    });
    await done;
    return events;
  } finally { await rm(dir, {recursive: true, force: true}); }
}

test('dictation forwards live text, then ChatGPT text replaces it', async () => {
  const events = await run([{type: 'ready'}, {type: 'partial', text: '내일'}, {type: 'final', text: '내일 세 시'}, {type: 'done', text: '내일 세 시', audio: '/tmp/x.wav'}],
    {transcribe: async () => '내일 3시'});
  assert.deepEqual(events.map(e => e.type), ['ready', 'partial', 'final', 'polishing', 'polished', 'end']);
  assert.equal(events.find(e => e.type === 'polished')!.text, '내일 3시');
});

test('dictation keeps the Mac text when polishing is off or fails', async () => {
  const off = await run([{type: 'final', text: '안녕'}, {type: 'done', text: '안녕', audio: '/tmp/x.wav'}], {polish: false, transcribe: async () => '다른 말'});
  assert.deepEqual(off.map(e => e.type), ['final', 'end']);
  const failed = await run([{type: 'final', text: '안녕'}, {type: 'done', text: '안녕', audio: '/tmp/x.wav'}], {transcribe: async () => { throw Error('403'); }});
  assert.deepEqual(failed.map(e => e.type), ['final', 'polishing', 'end']);
});

test('a helper that dies silently tells the person to check permissions', async () => {
  const events = await run([], {code: 9});
  assert.match(events.find(e => e.type === 'error')!.message!, /권한/);
  assert.equal(events.at(-1)!.type, 'end');
});
