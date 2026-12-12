import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readFile, rm} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {spawn, execFile} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const {createSelfUpdater, newer, pickAsset, readSums, allowedUrl, SWAP_SCRIPT} = require('../electron/selfUpdate.cjs');
const {createUpdates} = require('../electron/updates.cjs');

const HASH = 'a'.repeat(64);
const release = (tag: string, extra: object = {}) => ({
  tag_name: tag, draft: false, prerelease: false,
  assets: [
    {name: `Daru-${tag.slice(1)}-arm64.zip`, size: 1000, browser_download_url: `https://github.com/vlmbuyd/daru/releases/download/${tag}/Daru-${tag.slice(1)}-arm64.zip`},
    {name: 'SHA256SUMS.txt', size: 100, browser_download_url: `https://github.com/vlmbuyd/daru/releases/download/${tag}/SHA256SUMS.txt`},
  ],
  ...extra,
});

function fakeIo(over: Record<string, unknown> = {}) {
  const calls = {swap: 0, download: 0};
  const io = {
    json: async () => release('v0.3.0'),
    text: async () => `${HASH}  Daru-0.3.0-arm64.zip\n`,
    download: async () => { calls.download++; return HASH; },
    unzip: async () => {},
    plist: async (_app: string, key: string) => key === 'CFBundleIdentifier' ? 'local.daru.desktop' : '0.3.0',
    verifySignature: async () => {},
    swapAfterExit: () => { calls.swap++; },
    ...over,
  };
  return {io, calls};
}

async function updater(over: Record<string, unknown> = {}) {
  const work = await mkdtemp(join(tmpdir(), 'daru-self-'));
  const {io, calls} = fakeIo(over);
  let quit = 0;
  const u = createSelfUpdater({version: '0.2.0', bundle: '/Applications/Daru.app', workDir: work, arch: 'arm64', pid: 1, quit: () => quit++, io});
  return {u, calls, quits: () => quit, work};
}

test('version, asset and checksum helpers', () => {
  assert.ok(newer('v0.2.1', '0.2.0'));
  assert.ok(newer('1.0.0', '0.9.9'));
  assert.ok(!newer('v0.2.0', '0.2.0'));
  assert.ok(!newer('v0.1.9', '0.2.0'));
  assert.ok(!newer('nightly', '0.2.0'));
  assert.equal(pickAsset([{name: 'Daru-1.0.0-universal.zip'}], '1.0.0', 'arm64').name, 'Daru-1.0.0-universal.zip');
  assert.equal(readSums(`${HASH}  Daru-1.zip\nbad line`).get('Daru-1.zip'), HASH);
  assert.ok(allowedUrl('https://objects.githubusercontent.com/x'));
  assert.ok(!allowedUrl('http://github.com/x'));
  assert.ok(!allowedUrl('https://evil.example/x'));
});

test('a newer verified release is staged, then installs on request', async () => {
  const {u, calls, quits, work} = await updater();
  assert.equal(u.install(), false, 'nothing to install yet');
  const s = await u.check();
  assert.equal(s.phase, 'ready');
  assert.equal(s.nextVersion, '0.3.0');
  assert.equal(u.install(), true);
  assert.equal(calls.swap, 1);
  assert.equal(quits(), 1);
  await rm(work, {recursive: true, force: true});
});

test('current, draft and prerelease releases are not installed', async () => {
  for (const r of [release('v0.2.0'), release('v0.3.0', {draft: true}), release('v0.3.0', {prerelease: true}), null]) {
    const {u, calls, work} = await updater({json: async () => r});
    assert.equal((await u.check()).phase, 'current');
    assert.equal(calls.download, 0);
    await rm(work, {recursive: true, force: true});
  }
});

test('checksum, bundle id, version or signature problems stop the install', async () => {
  const cases = [
    {download: async () => 'b'.repeat(64)},
    {text: async () => `${HASH}  other.zip`},
    {plist: async (_a: string, key: string) => key === 'CFBundleIdentifier' ? 'com.other.app' : '0.3.0'},
    {plist: async (_a: string, key: string) => key === 'CFBundleIdentifier' ? 'local.daru.desktop' : '0.2.9'},
    {verifySignature: async () => { throw Error('invalid signature'); }},
    {json: async () => release('v0.3.0', {assets: []})},
  ];
  for (const over of cases) {
    const {u, calls, work} = await updater(over);
    const s = await u.check();
    assert.equal(s.phase, 'error', JSON.stringify(Object.keys(over)));
    assert.ok(s.message);
    assert.equal(u.install(), false);
    assert.equal(calls.swap, 0);
    await rm(work, {recursive: true, force: true});
  }
});

test('updates are off outside an installed Mac app', () => {
  const app = {isPackaged: false, getVersion: () => '0.2.0', getPath: () => tmpdir(), quit() {}};
  assert.equal(createUpdates(app, () => null, 'darwin').status().phase, 'disabled');
  const packaged = {...app, isPackaged: true};
  assert.equal(createUpdates(packaged, () => null, 'darwin', tmpdir(), {bundleOf: () => null}).status().phase, 'disabled');
  const self = createUpdates(packaged, () => null, 'darwin', tmpdir(), {bundleOf: () => '/Applications/Daru.app', selfFactory: () => ({status: () => ({phase: 'idle', version: '0.2.0'}), check: async () => ({}), install: () => false})});
  assert.equal(self.status().phase, 'idle');
});

test('swap script waits for exit, replaces the bundle and reopens', {skip: process.platform !== 'darwin' && 'uses macOS ditto'}, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'daru-swap-'));
  try {
    const app = join(dir, 'Daru.app'), staged = join(dir, 'staged', 'Daru.app'), opened = join(dir, 'opened');
    await mkdir(app, {recursive: true}); await writeFile(join(app, 'v'), 'old');
    await mkdir(staged, {recursive: true}); await writeFile(join(staged, 'v'), 'new');
    const opener = join(dir, 'open.sh');
    await writeFile(opener, `#!/bin/sh\necho "$1" > "${opened}"\n`, {mode: 0o755});
    const waiter = spawn('sleep', ['0.6']);
    // Run asynchronously so the finished sleep is reaped and not left as a zombie pid.
    await new Promise<void>((resolve, reject) => execFile('/bin/sh', ['-c', SWAP_SCRIPT, 'daru-update', String(waiter.pid), app, staged, opener], {timeout: 10000}, e => e ? reject(e) : resolve()));
    assert.equal(await readFile(join(app, 'v'), 'utf8'), 'new');
    assert.equal(existsSync(`${app}.previous`), false);
    assert.equal((await readFile(opened, 'utf8')).trim(), app);
  } finally { await rm(dir, {recursive: true, force: true}); }
});

test('swap script keeps the old bundle when the copy fails', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'daru-rollback-'));
  try {
    const app = join(dir, 'Daru.app'), opened = join(dir, 'opened');
    await mkdir(app, {recursive: true}); await writeFile(join(app, 'v'), 'old');
    const opener = join(dir, 'open.sh');
    await writeFile(opener, `#!/bin/sh\necho "$1" > "${opened}"\n`, {mode: 0o755});
    await new Promise<void>((resolve, reject) => execFile('/bin/sh', ['-c', SWAP_SCRIPT, 'daru-update', '999999', app, join(dir, 'missing.app'), opener], {timeout: 10000}, e => e ? reject(e) : resolve()));
    assert.equal(await readFile(join(app, 'v'), 'utf8'), 'old');
    assert.equal(existsSync(`${app}.previous`), false);
    assert.equal((await readFile(opened, 'utf8')).trim(), app, 'the old app is reopened');
  } finally { await rm(dir, {recursive: true, force: true}); }
});

test('swap script installs without reopening when the app quits on its own', {skip: process.platform !== 'darwin' && 'uses macOS ditto'}, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'daru-quit-'));
  try {
    const app = join(dir, 'Daru.app'), staged = join(dir, 'staged', 'Daru.app');
    await mkdir(app, {recursive: true}); await writeFile(join(app, 'v'), 'old');
    await mkdir(staged, {recursive: true}); await writeFile(join(staged, 'v'), 'new');
    await new Promise<void>((resolve, reject) => execFile('/bin/sh', ['-c', SWAP_SCRIPT, 'daru-update', '999999', app, staged, ''], {timeout: 10000}, e => e ? reject(e) : resolve()));
    assert.equal(await readFile(join(app, 'v'), 'utf8'), 'new');
  } finally { await rm(dir, {recursive: true, force: true}); }
});

test('plop updates prefer the renamed bundle and still accept transition archives', async () => {
  const assets = ['Daru-0.3.0-arm64.zip','plop-0.3.0-arm64.zip'].map(name => ({name,size:1000,browser_download_url:`https://github.com/vlmbuyd/plop/releases/download/v0.3.0/${name}`}));
  assert.equal(pickAsset(assets,'0.3.0','arm64').name,'plop-0.3.0-arm64.zip');
  const {u,work}=await updater({
    json:async()=>release('v0.3.0',{assets:[...assets,{name:'SHA256SUMS.txt',size:100,browser_download_url:'https://github.com/vlmbuyd/plop/releases/download/v0.3.0/SHA256SUMS.txt'}]}),
    text:async()=>`${HASH}  plop-0.3.0-arm64.zip\n`,
    plist:async(app:string,key:string)=>{assert.ok(app.endsWith('/plop.app'));return key==='CFBundleIdentifier'?'local.daru.desktop':'0.3.0';}
  });
  try{assert.equal((await u.check()).phase,'ready');}finally{await rm(work,{recursive:true,force:true});}
});
