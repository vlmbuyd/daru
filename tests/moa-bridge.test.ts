import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp, writeFile, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validate} from '../src/domain';
const require = createRequire(import.meta.url);
const {deadlineRecords,createMoaBridge} = require('../electron/moaBridge.cjs');
const now = new Date('2026-12-12T02:00:00Z');
const job = {id:'sample',company:'예시 회사',stage:'서류 작성',status:'모집 중',deadline:'2026-12-15',time:'18:00'};
test('Moa exports only near active deadlines, without leaking general tasks', () => {
  const rows=deadlineRecords({settings:{daru:true}, jobs:[job,{...job,id:'later',deadline:'2026-12-25'},{...job,id:'done',stage:'지원 완료'},{...job,id:'closed',status:'마감'}],events:[{title:'개인 할 일'}]},now);
  assert.equal(rows.length,1);validate(rows);assert.equal(rows[0].dueTime,'18:00');assert.equal(rows[0].time,'');
  assert.deepEqual(deadlineRecords({settings:{daru:false},jobs:[job]},now),[]);
});
test('Moa poll is idempotent, reflects deadline changes and respects edits, done and deletions',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'daru-moa-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const file=join(dir,'moa.json');const state={settings:{daru:true},jobs:[job]};
  await writeFile(file,JSON.stringify(state));const bridge=createMoaBridge({dataDir:dir,moaFile:file,now:()=>now});
  await Promise.all([bridge.sync(),bridge.sync()]);
  const read=async()=>JSON.parse(await readFile(join(dir,'records.json'),'utf8'));
  let rows=await read();assert.equal(rows.length,1);
  await writeFile(file,JSON.stringify({...state,jobs:[{...job,deadline:'2026-12-16'}]}));await bridge.sync();
  rows=await read();assert.equal(rows[0].date,'2026-12-16');
  rows[0].title='내가 수정한 제목';await writeFile(join(dir,'records.json'),JSON.stringify(rows));
  await bridge.sync();assert.equal((await read())[0].title,'내가 수정한 제목');
  await writeFile(join(dir,'records.json'),'[]');await bridge.sync();assert.deepEqual(await read(),[]);
});
test('withdrawn future deadlines are removed while completed reminders remain',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'daru-moa-withdraw-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=join(dir,'moa.json');await writeFile(file,JSON.stringify({settings:{daru:true},jobs:[job,{...job,id:'other'}]}));
 const bridge=createMoaBridge({dataDir:dir,moaFile:file,now:()=>now});await bridge.sync();
 const records=join(dir,'records.json');const rows=JSON.parse(await readFile(records,'utf8'));rows[0].done=true;
 await writeFile(records,JSON.stringify(rows));await writeFile(file,JSON.stringify({settings:{daru:true},jobs:[]}));
 await bridge.sync();const left=JSON.parse(await readFile(records,'utf8'));assert.equal(left.length,1);assert.equal(left[0].done,true);
});
