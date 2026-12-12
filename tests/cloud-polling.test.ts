import {test} from 'node:test';
import assert from 'node:assert/strict';
import {remoteSnapshotReader} from '../src/cloud/remoteSnapshot';
import {emptySnapshot, type Snapshot} from '../src/cloud/merge';

test('unchanged workspaces download their body once, then poll only the revision', async () => {
  const reads: boolean[] = [], body = emptySnapshot();
  const reader = remoteSnapshotReader(async full => {reads.push(full); return full ? {revision: 1, body} : {revision: 1};}, v => v as Snapshot);
  for (let i = 0; i < 60; i++) assert.deepEqual(await reader.read(), {revision: 1, snapshot: body});
  assert.equal(reads.filter(Boolean).length, 1);
  assert.equal(reads.filter(v => !v).length, 59);
});

test('remote edits fetch a full body and use its actual revision even if it changes during the probe', async () => {
  let row = {revision: 1, body: emptySnapshot()};
  const reader = remoteSnapshotReader(async full => full ? row : (row = {revision: 3, body: {...emptySnapshot(), prefs: {palette: {work: '#abcdef'}}}}, {revision: 2}), v => v as Snapshot);
  await reader.read();
  assert.deepEqual(await reader.read(), {revision: 3, snapshot: row.body});
});

test('acknowledged commits reuse their body, failed commits do not hide competing edits', async () => {
  let revision = 1, body = emptySnapshot(), fullReads = 0;
  const reader = remoteSnapshotReader(async full => {if (full) fullReads++; return full ? {revision, body} : {revision};}, v => v as Snapshot);
  await reader.read();
  revision = 2;
  body = {...body, persona: {name: '몽글'}};
  reader.committed(revision, body);
  assert.deepEqual((await reader.read()).snapshot, body);
  assert.equal(fullReads, 1);
  // A rejected CAS is not acknowledged; the next read must discover the winner.
  revision = 3;
  body = {...body, persona: {name: '퐁이'}};
  assert.deepEqual(await reader.read(), {revision, snapshot: body});
  assert.equal(fullReads, 2);
});

test('failed reads preserve the previous cache and separate sessions never share it', async () => {
  let revision = 1, fail = false, fullReads = 0;
  const body = emptySnapshot();
  const fetch = async (full: boolean) => {if (fail) throw Error('offline'); if (full) fullReads++; return full ? {revision, body} : {revision};};
  const reader = remoteSnapshotReader(fetch, v => v as Snapshot);
  await reader.read(); fail = true; revision = 2;
  await assert.rejects(reader.read(), /offline/);
  fail = false;
  assert.equal((await reader.read()).revision, 2);
  assert.equal(fullReads, 2);
  await remoteSnapshotReader(fetch, v => v as Snapshot).read();
  assert.equal(fullReads, 3);
});

test('empty accounts stay empty until a first commit appears; invalid bodies are never cached', async () => {
  let row: {revision: number; body?: unknown} | null = null, reads = 0;
  const reader = remoteSnapshotReader(async full => {if (full) reads++; return full ? row : row && {revision: row.revision};}, v => {if (v === 'invalid') throw Error('invalid body'); return v as Snapshot;});
  assert.equal((await reader.read()).revision, 0);
  assert.equal((await reader.read()).revision, 0);
  assert.equal(reads, 1);
  row = {revision: 1, body: 'invalid'};
  await assert.rejects(reader.read(), /invalid body/);
  row = {revision: 1, body: emptySnapshot()};
  assert.deepEqual(await reader.read(), {revision: 1, snapshot: row.body});
  assert.equal(reads, 3);
});
