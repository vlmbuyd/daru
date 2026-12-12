import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';

const {createUpdates} = createRequire(import.meta.url)('../electron/updates.cjs');

test('updates stay off without a packaged feed and install only after download', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'daru-update-'));
  try {
    const app = {isPackaged: true, getVersion: () => '0.1.1'};
    const disabled = createUpdates(app, () => {throw Error('unexpected updater');}, 'darwin', directory, {execPath:'/usr/local/bin/node'});
    assert.equal(disabled.status().phase, 'disabled');
    await writeFile(join(directory, 'app-update.yml'), 'provider: github');
    const updater = new EventEmitter();
    let installed = 0;
    Object.assign(updater, {
      checkForUpdates: async () => {updater.emit('update-available');},
      quitAndInstall: () => {installed++;},
    });
    const updates = createUpdates(app, () => updater, 'darwin', directory);
    assert.equal(updates.install(), false);
    assert.equal((await updates.check()).phase, 'downloading');
    updater.emit('update-downloaded', {version: '0.1.2'});
    assert.equal(updates.status().nextVersion, '0.1.2');
    assert.equal(updates.install(), true);
    assert.equal(installed, 1);
  } finally {await rm(directory, {recursive: true, force: true});}
});

test('automatic checks share an hour of cooldown across launches, while manual checks still work', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'daru-update-schedule-'));
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  try {
    const app = {isPackaged: true, getVersion: () => '0.1.1', getPath: () => directory};
    const updater = new EventEmitter();
    let checks = 0;
    Object.assign(updater, {checkForUpdates: async () => {checks++; updater.emit('update-not-available');}});
    await writeFile(join(directory, 'app-update.yml'), 'provider: github');
    const open = () => createUpdates(app, () => updater, 'darwin', directory);
    open().checkSoon();
    assert.equal(checks, 1);
    const reopened = open();
    now += 59 * 60 * 1000;
    reopened.checkSoon();
    assert.equal(checks, 1);
    now += 60 * 1000;
    reopened.checkSoon();
    assert.equal(checks, 2);
    await reopened.check();
    assert.equal(checks, 3);
  } finally {await rm(directory, {recursive: true, force: true});}
});

test('a GitHub rate limit blocks all checks across a restart until the reset', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'daru-update-limit-'));
  let now = Math.floor(Date.now() / 1000) * 1000;
  const reset = now + 15 * 60 * 1000;
  let requests = 0;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    requests++;
    const response = now < reset
      ? new Response(null, {status: 403, headers: {'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset / 1000)}})
      : new Response(null, {status: 404});
    Object.defineProperty(response, 'url', {value: url});
    return response;
  });
  try {
    const app = {isPackaged: true, getVersion: () => '0.1.1', getPath: () => directory};
    const open = () => createUpdates(app, () => null, 'darwin', directory, {bundleOf: () => '/Applications/Daru.app'});
    const result = await open().check();
    assert.equal(result.retryAt, reset);
    const reopened = open();
    assert.equal(reopened.status().retryAt, reset);
    reopened.checkSoon();
    assert.equal((await reopened.check()).retryAt, reset);
    assert.equal(requests, 1);
    now = reset;
    assert.equal((await reopened.check()).phase, 'current');
    assert.equal(requests, 2);
    assert.equal(open().status().retryAt, undefined);
  } finally {await rm(directory, {recursive: true, force: true});}
});
