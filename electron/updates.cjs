const fs = require('node:fs');
const path = require('node:path');
const {createSelfUpdater} = require('./selfUpdate.cjs');

const AUTO_GAP = 60 * 60 * 1000;
const CHECK_EVERY = 6 * AUTO_GAP;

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
  if (!app.isPackaged || platform !== 'darwin') return off('설치한 Mac 앱에서만 업데이트해요.');
  const userData = app.getPath?.('userData');
  const scheduleFile = userData && path.join(userData, 'update-check.json');
  let lastCheck = 0;
  let retryAt = 0;
  if (scheduleFile) {
    try {
      const saved = JSON.parse(fs.readFileSync(scheduleFile, 'utf8'));
      if (Number.isFinite(saved.lastCheck) && saved.lastCheck <= Date.now()) lastCheck = saved.lastCheck;
      if (Number.isFinite(saved.retryAt)) retryAt = saved.retryAt;
    } catch {}
  }
  function saveSchedule() {
    if (!scheduleFile) return;
    try { fs.writeFileSync(scheduleFile, JSON.stringify({lastCheck, retryAt})); } catch {}
  }
  function schedule(api) {
    const check = api.check.bind(api);
    api.check = () => {
      const state = api.status();
      if (state.retryAt > Date.now() || ['checking', 'downloading', 'ready', 'installing'].includes(state.phase)) return Promise.resolve(state);
      lastCheck = Date.now();
      saveSchedule();
      return check();
    };
    function checkSoon() {
      if (Date.now() - lastCheck >= AUTO_GAP) void api.check();
    }
    return {...api, checkSoon, start() {
      setTimeout(checkSoon, 5000).unref?.();
      setInterval(checkSoon, CHECK_EVERY).unref?.();
    }};
  }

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
    return schedule(api);
  }

  const bundle = (options.bundleOf ?? bundleOf)(options.execPath ?? process.execPath);
  if (!bundle) return off('Applications 폴더처럼 쓰기 가능한 곳에 설치해야 업데이트할 수 있어요.');
  const self = (options.selfFactory ?? createSelfUpdater)({
    version: app.getVersion(),
    bundle,
    workDir: path.join(userData, 'updates'),
    arch: process.arch,
    pid: process.pid,
    quit: () => app.quit(),
    retryAt,
    onChange(state) {
      if (retryAt !== (state.retryAt ?? 0)) {
        retryAt = state.retryAt ?? 0;
        saveSchedule();
      }
      onChange(state);
    },
  });
  return schedule(self);
}

module.exports = {createUpdates, bundleOf};
