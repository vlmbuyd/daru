const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const {Store} = require('./storage.cjs');

// Before the rename, Electron used package.name (daru-desktop), not productName.
// Keep the complete directory so Chromium preferences and login state stay together.
function dataDirectory(appData, override) {
  if (override) return override;
  const legacy = path.join(appData, 'daru-desktop');
  const renamed = path.join(appData, 'Daru');
  const occupied = dir => ['records.json', 'profile.json', 'Local Storage'].some(name => fs.existsSync(path.join(dir, name)));
  return occupied(legacy) ? legacy : occupied(renamed) ? renamed : legacy;
}

async function recoverRenamedRecords(dir, validate) {
  if (path.basename(dir) !== 'daru-desktop') return;
  const source = path.join(path.dirname(dir), 'Daru', 'records.json');
  const marker = path.join(dir, 'plop-path-recovery-v1.json');
  if (fs.existsSync(marker) || !fs.existsSync(source)) return;
  const incoming = JSON.parse(await fsp.readFile(source, 'utf8'));
  validate(incoming);
  const store = new Store(dir);
  await store.withLock(async () => {
    if (fs.existsSync(marker)) return;
    const current = await store.read(); validate(current);
    const backup = path.join(dir, 'path-recovery-' + Date.now());
    await fsp.mkdir(backup, {recursive: true, mode: 0o700});
    await fsp.writeFile(path.join(backup, 'original-records.json'), JSON.stringify(current), {mode: 0o600});
    await fsp.writeFile(path.join(backup, 'renamed-records.json'), JSON.stringify(incoming), {mode: 0o600});
    const merged = new Map(current.map(x => [x.id, x]));
    for (const x of incoming) {
      const old = merged.get(x.id);
      if (!old || (x.updatedAt || '') > (old.updatedAt || '')) merged.set(x.id, x);
    }
    const next = [...merged.values()]; validate(next);
    await store.put(next);
    await fsp.writeFile(marker, JSON.stringify({at: new Date().toISOString(), backup, merged: next.length}), {mode: 0o600});
  });
}
module.exports = {dataDirectory, recoverRenamedRecords};
