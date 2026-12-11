const { randomUUID } = require('node:crypto');
const { promises: fs } = require('node:fs');
const path = require('node:path');

// Sign-in tokens live in a file only this Mac user can read. Daru is not signed with an
// Apple developer certificate, so the Mac keychain asked for the password after every update.
// A file left from the keychain era is read once through safeStorage and then replaced.
function createSecretFile(dir, name, safeStorage) {
  const file = path.join(dir, name + '.json');
  const legacy = path.join(dir, name + '.enc');
  async function write(value) {
    await fs.mkdir(dir, { recursive: true });
    const temp = file + '.' + randomUUID();
    try {
      await fs.writeFile(temp, JSON.stringify(value), { mode: 0o600 });
      await fs.chmod(temp, 0o600);
      await fs.rename(temp, file);
    } finally { await fs.rm(temp, { force: true }); }
    await fs.rm(legacy, { force: true });
  }
  async function read() {
    try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') return undefined; }
    let bytes;
    try { bytes = await fs.readFile(legacy); } catch { return undefined; }
    try {
      if (!safeStorage?.isEncryptionAvailable?.()) return undefined;
      const saved = JSON.parse(safeStorage.decryptString(bytes));
      await write(saved);
      return saved;
    } catch { return undefined; }
  }
  async function remove() {
    await fs.rm(file, { force: true });
    await fs.rm(legacy, { force: true });
  }
  return { read, write, remove, file };
}

module.exports = { createSecretFile };
