import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {ShortcutController} = createRequire(import.meta.url)('../electron/shortcut.cjs');

test('global shortcut registers, preserves old on conflict, changes and disables', () => {
  const keys = new Map<string, () => void>();
  let opened = 0;
  const native = {
    register: (key: string, fn: () => void) => { if (key === 'Control+Alt+X') return false; keys.set(key, fn); return true; },
    unregister: (key: string) => keys.delete(key),
  };
  const c = new ShortcutController(native, () => opened++);
  assert.equal(c.set('Alt+Space').ok, true, 'one modifier is enough with Space');
  keys.get(c.current)!();
  assert.equal(opened, 1);
  assert.equal(c.set('Shift+K').ok, false, 'Shift alone is a capital letter');
  assert.equal(c.set('Alt+K').ok, true, 'Option with a letter works');
  assert.ok(keys.has('Alt+K'));
  assert.equal(c.set('Alt+Space').ok, true);
  assert.equal(c.set('Control+Alt+X').ok, false);
  assert.ok(keys.has('Alt+Space'));
  assert.equal(c.set('Control+Alt+Q').ok, true);
  assert.equal(keys.size, 1);
  assert.equal(c.set('a').ok, false);
  assert.equal(c.set('Space').ok, false);
  c.set('');
  assert.equal(keys.size, 0);
});
