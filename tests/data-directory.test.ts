import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {blank,validate} from '../src/domain';
const {dataDirectory,recoverRenamedRecords}=createRequire(import.meta.url)('../electron/dataDirectory.cjs');

test('product rename keeps existing data, profile, credentials and Chromium storage in their original directory',async()=>{
 const root=await mkdtemp(join(tmpdir(),'plop-dir-'));
 try {
  const old=join(root,'daru-desktop'),fresh=join(root,'Daru');
  assert.equal(dataDirectory(root),old);assert.equal(dataDirectory(root,'/isolated/test'),'/isolated/test');
  await mkdir(fresh); await writeFile(join(fresh,'records.json'),'[]');assert.equal(dataDirectory(root),fresh);
  await mkdir(old);await writeFile(join(old,'records.json'),'invalid but must not silently reset');
  assert.equal(dataDirectory(root),old);
 }finally{await rm(root,{recursive:true,force:true});}
});
test('one-time recovery merges new records and newer edits, keeps backups and never resurrects later deletions',async()=>{
 const root=await mkdtemp(join(tmpdir(),'plop-merge-'));
 try {
  const old=join(root,'daru-desktop'),fresh=join(root,'Daru');await mkdir(old);await mkdir(fresh);
  const first={...blank('2026-12-12'),title:'기존 일',updatedAt:'2026-12-12T01:00:00Z'};
  const second={...blank('2026-12-12'),title:'새로 입력한 일'};
  const edited={...first,done:true,updatedAt:'2026-12-12T02:00:00Z'};
  await writeFile(join(old,'records.json'),JSON.stringify([first]));
  const incoming=JSON.stringify([edited,second]);await writeFile(join(fresh,'records.json'),incoming);
  await recoverRenamedRecords(old,validate);
  const restored=JSON.parse(await readFile(join(old,'records.json'),'utf8'));assert.equal(restored.length,2);assert.equal(restored[0].done,true);
  const marker=JSON.parse(await readFile(join(old,'plop-path-recovery-v1.json'),'utf8'));
  assert.deepEqual(JSON.parse(await readFile(join(marker.backup,'original-records.json'),'utf8')),[first]);
  assert.equal(await readFile(join(fresh,'records.json'),'utf8'),incoming);
  await writeFile(join(old,'records.json'),'[]');await recoverRenamedRecords(old,validate);
  assert.equal(await readFile(join(old,'records.json'),'utf8'),'[]');
 }finally{await rm(root,{recursive:true,force:true});}
});
test('invalid source is preserved without overwriting valid original records',async()=>{
 const root=await mkdtemp(join(tmpdir(),'plop-invalid-'));
 try {
  const old=join(root,'daru-desktop');await mkdir(old);await mkdir(join(root,'Daru'));
  await writeFile(join(old,'records.json'),'[]');await writeFile(join(root,'Daru','records.json'),'bad');
  await assert.rejects(recoverRenamedRecords(old,validate));assert.equal(await readFile(join(old,'records.json'),'utf8'),'[]');
 }finally{await rm(root,{recursive:true,force:true});}
});
