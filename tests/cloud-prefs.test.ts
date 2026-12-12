import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sharedPrefs, applySharedPrefs} from '../src/cloud/sharedPrefs';

test('only shared category preferences leave the device, including older remote snapshots', () => {
  const local = {panelWidth: 280, sound: false, taskLayout: 'list', morning: {time: '09:00'}, palette: {work:'#123456'}, categoryLabels: {work:'일'}, token: 'not-a-real-secret'};
  const remote = {panelWidth: 600, sound: true, taskLayout: 'time', palette: {work:'#abcdef'}, categoryLabels: {work:'프로젝트'}};
  assert.deepEqual(sharedPrefs(local), {palette: local.palette, categoryLabels: local.categoryLabels});
  assert.deepEqual(applySharedPrefs(local, remote), {...local, palette: remote.palette, categoryLabels: remote.categoryLabels});
  assert.deepEqual(sharedPrefs(applySharedPrefs(local, remote)), sharedPrefs(remote));
});
