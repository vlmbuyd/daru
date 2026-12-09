const fs = require('node:fs');
const path = require('node:path');
const {createSelfUpdater} = require('./selfUpdate.cjs');

// Checked shortly after launch, every three minutes, and when Daru comes to the front
// (at most every two minutes), so a new release shows up without opening settings.
const CHECK_EVERY = 3 * 60 * 1000;
const FOCUS_GAP = 2 * 60 * 1000;

/** Where the running app lives, if it is a writable .app bundle. */
function bundleOf(execPath) {
  const bundle = path.resolve(execPath, '..', '..', '..');
  if (!bundle.endsWith('.app')) return null;
  try { fs.accessSync(path.dirname(bundle), fs.constants.W_OK); return bundle; } catch { return null; }
}

/**
 * Signed builds carry app-update.yml and use electron-updater.
 * Unsigned builds use the self-updater against public GitHub releases.
 */
function createUpdates(app, updaterFactory, platform = process.platform, resources = process.resourcesPath, options = {}) {
  const onChange = options.onChange ?? (() => {});
  const off = message => ({status: () => ({phase: 'disabled', version: app.getVersion(), message}), check: async () => ({phase: 'disabled', version: app.getVersion(), message}), install: () => false, installOnQuit: () => false, checkSoon() {}, start() {}});
  let lastCheck = 0;
  const schedule = check => ({
    checkSoon() { if (Date.now() - lastCheck > FOCUS_GAP) { lastCheck = Date.now(); void check(); } },
    start() {
      setTimeout(() => { lastCheck = Date.now(); void check(); }, 5000).unref?.();
      setInterval(() => { if (Date.now() - lastCheck >= FOCUS_GAP) { lastCheck = Date.now(); void check(); } }, CHECK_EVERY).unref?.();
    },
  });
  if (!app.isPackaged || platform !== 'darwin') return off('설치한 Mac 앱에서만 업데이트해요.');

  if (fs.existsSync(path.join(resources, 'app-update.yml'))) {
    let state = {phase: 'idle', version: app.getVersion()};
    const updater = updaterFactory();
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = true;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    const set = phase => { state = {...state, phase}; onChange(state); };
    updater.on('update-available', () => set('downloading'));
    updater.on('update-not-available', () => set('current'));
    updater.on('update-downloaded', info => { state = {...state, phase: 'ready', nextVersion: info.version}; onChange(state); });
    updater.on('error', () => set('error'));
    const api = {
      status: () => state,
      async check() {
        if (['checking', 'downloading', 'ready'].includes(state.phase)) return state;
        set('checking');
        try { await updater.checkForUpdates(); } catch { set('error'); }
        return state;
      },
      install() {
        if (state.phase !== 'ready') return false;
        updater.quitAndInstall();
        return true;
      },
      // electron-updater installs on quit by itself (autoInstallOnAppQuit).
      installOnQuit: () => false,
    };
    Object.assign(api, schedule(() => api.check()));
    return api;
  }

  const bundle = (options.bundleOf ?? bundleOf)(options.execPath ?? process.execPath);
  if (!bundle) return off('Applications 폴더처럼 쓰기 가능한 곳에 설치해야 업데이트할 수 있어요.');
  const self = (options.selfFactory ?? createSelfUpdater)({
    version: app.getVersion(),
    bundle,
    workDir: path.join(app.getPath('userData'), 'updates'),
    arch: process.arch,
    pid: process.pid,
    quit: () => app.quit(),
    onChange,
  });
  return {...self, ...schedule(() => self.check())};
}

module.exports = {createUpdates, bundleOf};
