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

test('Korean dictation revises the current words and keeps earlier ones across pauses and recognition restarts', async () => {
  const events = await run([
    {type:'partial', text:'다음 주', sequence:1, segments:[{start:0, end:1, offset:0}]},
    {type:'partial', text:'다음 달 회의', sequence:1, segments:[{start:0,end:2,offset:0}]},
    {type:'partial', text:'첫날', sequence:1, segments:[{start:5,end:6,offset:0}]},
    {type:'final', text:'첫날 오후 두 시', sequence:1, segments:[{start:5,end:8,offset:0}]},
    {type:'partial', text:'', sequence:2},
    {type:'final', text:'자료도 보내기', sequence:2},
    {type:'done', text:'자료도 보내기', audio:'/tmp/x.wav'},
  ], {transcribe: async () => '자료도 보내기'});
  assert.equal(events.filter(e => e.type === 'final').at(-1)?.text, '다음 달 회의 첫날 오후 두 시 자료도 보내기');
  assert.ok(!events.some(e => e.type === 'polished'));
});

test('sliding timestamps retain only the prefix before the overlap, including repeated words', async () => {
  const {createTranscript} = createRequire(import.meta.url)('../electron/transcript.cjs');
  const t = createTranscript();
  t.update({text:'내일 회의', segments:[{start:0,end:1,offset:0},{start:1,end:2,offset:3}]});
  assert.equal(t.update({text:'회의 준비', segments:[{start:1,end:2,offset:0},{start:2,end:3,offset:3}],complete:true}), '내일 회의 준비');
  assert.equal(t.update({text:'자료 전달', segments:[{start:0,end:2,offset:0}]}), '내일 회의 준비 자료 전달');
  assert.equal(t.update({text:'자료 전달', segments:[{start:4,end:5,offset:0}]}), '내일 회의 준비 자료 전달');
  assert.equal(t.update({text:'자료 전달', sequence:1, segments:[{start:0,end:1,offset:0}]}), '내일 회의 준비 자료 전달 자료 전달');
});

test('a pause with reset timestamps and a cumulative final preserve the previous speech request', () => {
  const {createTranscript} = createRequire(import.meta.url)('../electron/transcript.cjs');
  const t = createTranscript();
  t.update({text:'할 일 정리', sequence:1, type:'final'}, 100);
  t.update({text:'다음 달 발표 준비', sequence:2}, 300);
  assert.equal(t.update({text:'추가', sequence:2}, 2300), '할 일 정리 다음 달 발표 준비 추가');
  assert.equal(t.update({text:'다음 달 발표 준비 추가해 줘', sequence:2, type:'final'}, 2500), '할 일 정리 다음 달 발표 준비 추가해 줘');
  assert.equal(t.update({text:'늦게 온 결과', sequence:1}), '할 일 정리 다음 달 발표 준비 추가해 줘');
});

test('a long session keeps each finalized phrase exactly once and rejects a clipped polish', async () => {
  const phrases = Array.from({length: 75}, (_, i) => (i + 1) + '번째 할 일');
  const events = await run([...phrases.flatMap((text, sequence) => [
    {type:'partial', sequence, text:text.slice(0,-2)}, {type:'final', sequence, text},
  ]), {type:'done',text:phrases.at(-1), audio:'/tmp/x.wav'}], {transcribe:async () => phrases.slice(4).join(' ')});
  assert.equal(events.filter(e => e.type === 'final').at(-1)?.text, phrases.join(' '));
  assert.ok(!events.some(e => e.type === 'polished'));
});


test('noise does not append a replayed or timestamp-shifted cumulative phrase', () => {
  const {createTranscript} = createRequire(import.meta.url)('../electron/transcript.cjs');
  const t = createTranscript();
  t.update({text:'안녕하세요', sequence:1, segments:[{start:0,end:1,offset:0}]});
  assert.equal(t.update({text:'안녕하세요', sequence:1, segments:[{start:2,end:3,offset:0}]}), '안녕하세요');
  assert.equal(t.update({text:'안녕하세요 오늘 회의', sequence:1, segments:[{start:2,end:5,offset:0}]}), '안녕하세요 오늘 회의');
  t.update({text:'안녕하세요 오늘 회의',sequence:1,type:'final'});
  assert.equal(t.update({text:'안녕하세요 오늘 회의',sequence:1,type:'final'}), '안녕하세요 오늘 회의');
  // An intentional repetition in new speech remains, rather than a blanket text dedupe.
  assert.equal(t.update({text:'안녕하세요 안녕하세요',sequence:2,type:'final'}), '안녕하세요 오늘 회의 안녕하세요 안녕하세요');
});


test('cancelling while polish eligibility is pending prevents upload and late results',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'daru-cancel-'));
 let allow:(value:boolean)=>void=()=>{}, called=0;
 const events:any[]=[];
 const dictation=createDictation({app:{getPath:()=>dir,isPackaged:false},helper:new URL(import.meta.url).pathname,platform:'darwin',
  spawnHelper:()=>fakeHelper([{type:'final',text:'오늘 회의'},{type:'done',text:'오늘 회의',audio:'/tmp/x.wav'}]),
  canPolish:()=>new Promise<boolean>(r=>{allow=r}),transcribe:async()=>{called++;return '오늘 회의';}});
 try{
  await dictation.start((e:any)=>events.push(e));
  await new Promise(r=>setTimeout(r,20));
  dictation.cancel();allow(true);
  await new Promise(r=>setTimeout(r,20));
  assert.equal(called,0);assert.ok(!events.some(e=>e.type==='polished'||e.type==='polishing'));
 }finally{await rm(dir,{recursive:true,force:true});}
});

test('closing a window before helper startup cannot activate its microphone later', async()=>{
 const dir=await mkdtemp(join(tmpdir(),'daru-start-'));let spawns=0;
 const dictation=createDictation({app:{getPath:()=>dir,isPackaged:false},helper:new URL(import.meta.url).pathname,platform:'darwin',spawnHelper:()=>{spawns++;return fakeHelper([]);}});
 const send=()=>{};
 try{const starting=dictation.start(send);dictation.release(send);assert.equal((await starting).ok,false);assert.equal(spawns,0);}
 finally{await rm(dir,{recursive:true,force:true});}
});
