// Self-update for unsigned (ad-hoc signed) Mac builds.
// The app checks the public GitHub release feed, downloads the zip for this
// architecture, checks its SHA-256 against SHA256SUMS.txt from the same
// release, unpacks and inspects it, and swaps the bundle after the app quits.
// No token is used or stored. Drafts and prereleases are never installed.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFile, spawn} = require('node:child_process');

const REPO = 'vlmbuyd/plop';
const BUNDLE_ID = 'local.daru.desktop';
const FEED = `https://api.github.com/repos/${REPO}/releases/latest`;
const ALLOWED_HOSTS = new Set(['api.github.com', 'github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']);
const MAX_BYTES = 400 * 1024 * 1024;
const SUMS = 'SHA256SUMS.txt';

// Waits for the app to exit, swaps the bundle, restores the old one on failure,
// then reopens. Paths arrive as arguments, never pasted into the script text.
const SWAP_SCRIPT = [
  'PID="$1"; APP="$2"; NEW="$3"; OPEN="$4"',
  'while kill -0 "$PID" 2>/dev/null; do sleep 0.3; done',
  'OLD="$APP.previous"; INSTALLED=0',
  'rm -rf "$OLD"',
  'if mv "$APP" "$OLD"; then',
  '  if /usr/bin/ditto "$NEW" "$APP"; then INSTALLED=1; rm -rf "$OLD"; else rm -rf "$APP"; mv "$OLD" "$APP"; fi',
  'fi',
  'if [ "$INSTALLED" = 1 ] && [ "$(basename "$APP")" = Daru.app ] && [ "$(basename "$NEW")" = plop.app ]; then',
  '  DEST="$(dirname "$APP")/plop.app"',
  '  if [ ! -e "$DEST" ]; then mv -n "$APP" "$DEST"; if [ ! -e "$APP" ]; then APP="$DEST"; fi; fi',
  'fi',
  '/usr/bin/xattr -dr com.apple.quarantine "$APP" 2>/dev/null',
  'if [ -n "$OPEN" ]; then "$OPEN" "$APP"; fi',
].join('\n');

const parseVersion = v => {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '').trim());
  return m ? m.slice(1).map(Number) : null;
};
function newer(candidate, current) {
  const a = parseVersion(candidate), b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/** Picks Daru-<version>-<arch>.zip, falling back to the universal build. */
function pickAsset(assets, version, arch) {
  const names = [`plop-${version}-${arch}.zip`, `plop-${version}-universal.zip`, `Daru-${version}-${arch}.zip`, `Daru-${version}-universal.zip`];
  for (const name of names) {
    const asset = assets.find(a => a.name === name);
    if (asset) return asset;
  }
  return undefined;
}

function readSums(text) {
  const sums = new Map();
  for (const line of String(text).split('\n')) {
    const m = /^([a-f0-9]{64})\s+\*?(\S+)\s*$/i.exec(line.trim());
    if (m) sums.set(m[2], m[1].toLowerCase());
  }
  return sums;
}

function allowedUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && ALLOWED_HOSTS.has(u.hostname);
  } catch { return false; }
}

const run = (file, args) => new Promise((resolve, reject) => {
  execFile(file, args, {timeout: 120000}, (error, stdout) => error ? reject(error) : resolve(String(stdout).trim()));
});

function retryDeadline(res, now = Date.now()) {
  const retry = res.headers.get('retry-after');
  const exhausted = res.headers.get('x-ratelimit-remaining') === '0';
  if (res.status !== 429 && !(res.status === 403 && (exhausted || retry))) return;
  const reset = exhausted ? Number(res.headers.get('x-ratelimit-reset')) * 1000 : 0;
  const delay = retry ? (Number.isFinite(Number(retry)) ? now + Number(retry) * 1000 : Date.parse(retry)) : 0;
  const deadline = Math.max(reset || 0, delay || 0);
  return Number.isFinite(deadline) && deadline > now ? deadline : now + 60000;
}

/** Real network and file system access; replaced in tests. */
const nodeIo = {
  async json(url) {
    const res = await fetch(url, {headers: {Accept: 'application/vnd.github+json', 'User-Agent': 'daru-updater'}, redirect: 'follow'});
    if (!allowedUrl(res.url)) throw Error('허용되지 않은 주소로 이동했어요.');
    if (res.status === 404) return null;
    if (!res.ok) {
      const error = Error(`업데이트 정보를 받지 못했어요 (${res.status}).`);
      error.retryAt = retryDeadline(res);
      throw error;
    }
    return res.json();
  },
  async text(url) {
    const res = await fetch(url, {headers: {'User-Agent': 'daru-updater'}, redirect: 'follow'});
    if (!allowedUrl(res.url) || !res.ok) throw Error('체크섬 파일을 받지 못했어요.');
    return res.text();
  },
  /** Streams to a file and returns its SHA-256. */
  async download(url, file, limit) {
    const res = await fetch(url, {headers: {'User-Agent': 'daru-updater'}, redirect: 'follow'});
    if (!allowedUrl(res.url) || !res.ok || !res.body) throw Error('새 버전을 내려받지 못했어요.');
    const hash = crypto.createHash('sha256');
    const out = fs.createWriteStream(file, {mode: 0o600});
    let size = 0;
    try {
      for await (const chunk of res.body) {
        size += chunk.length;
        if (size > limit) throw Error('내려받은 파일이 너무 커요.');
        hash.update(chunk);
        if (!out.write(chunk)) await new Promise(r => out.once('drain', r));
      }
    } finally {
      await new Promise(r => out.end(r));
    }
    return hash.digest('hex');
  },
  unzip: (zip, dest) => run('/usr/bin/ditto', ['-x', '-k', zip, dest]),
  plist: (app, key) => run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', path.join(app, 'Contents', 'Info.plist')]),
  verifySignature: app => run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]),
  swapAfterExit(pid, target, staged, reopen = true) {
    spawn('/bin/sh', ['-c', SWAP_SCRIPT, 'daru-update', String(pid), target, staged, reopen ? '/usr/bin/open' : ''], {detached: true, stdio: 'ignore'}).unref();
  },
};

/**
 * @param {{version: string, bundle: string, workDir: string, arch: string, pid: number, quit: () => void, io?: typeof nodeIo}} options
 */
function createSelfUpdater({version, bundle, workDir, arch, pid, quit, io = nodeIo, retryAt = 0, onChange = () => {}}) {
  let state = retryAt > Date.now() ? {phase: 'error', version, retryAt} : {phase: 'idle', version};
  let staged = null;
  let running = null;
  const set = patch => { state = {...state, ...patch}; onChange(state); return state; };

  async function stage(release) {
    const next = String(release.tag_name).replace(/^v/, '');
    const asset = pickAsset(release.assets || [], next, arch);
    const sumsAsset = (release.assets || []).find(a => a.name === SUMS);
    if (!asset || !sumsAsset) throw Error('이 Mac에 맞는 업데이트 파일이 릴리스에 없어요.');
    if (!allowedUrl(asset.browser_download_url) || !allowedUrl(sumsAsset.browser_download_url)) throw Error('허용되지 않은 다운로드 주소예요.');
    if (asset.size > MAX_BYTES) throw Error('업데이트 파일이 너무 커요.');

    const expected = readSums(await io.text(sumsAsset.browser_download_url)).get(asset.name);
    if (!expected) throw Error('체크섬 목록에 이 파일이 없어요.');

    const dir = path.join(workDir, next);
    await fsp.rm(dir, {recursive: true, force: true});
    await fsp.mkdir(dir, {recursive: true, mode: 0o700});
    const zip = path.join(dir, asset.name);
    set({phase: 'downloading', nextVersion: next, message: undefined});
    const actual = await io.download(asset.browser_download_url, zip, MAX_BYTES);
    if (actual !== expected) throw Error('내려받은 파일의 체크섬이 맞지 않아 설치하지 않았어요.');

    const unpacked = path.join(dir, 'app');
    await io.unzip(zip, unpacked);
    const app = path.join(unpacked, asset.name.startsWith('plop-') ? 'plop.app' : 'Daru.app');
    if ((await io.plist(app, 'CFBundleIdentifier')) !== BUNDLE_ID) throw Error('플롭 앱이 아닌 파일이라 설치하지 않았어요.');
    if ((await io.plist(app, 'CFBundleShortVersionString')) !== next) throw Error('릴리스와 앱 버전이 달라 설치하지 않았어요.');
    await io.verifySignature(app);
    await fsp.rm(zip, {force: true});
    staged = app;
    return set({phase: 'ready', nextVersion: next});
  }

  async function check() {
    if (running) return running;
    if (state.retryAt > Date.now() || state.phase === 'ready' || state.phase === 'installing') return state;
    running = (async () => {
      set({phase: 'checking', message: undefined, retryAt: undefined});
      try {
        const release = await io.json(FEED);
        if (!release || release.draft || release.prerelease || !newer(release.tag_name, version)) return set({phase: 'current'});
        return await stage(release);
      } catch (error) {
        staged = null;
        return set({phase: 'error', retryAt: error?.retryAt, message: error instanceof Error ? error.message : '업데이트를 확인하지 못했어요.'});
      } finally {
        running = null;
      }
    })();
    return running;
  }

  return {
    status: () => state,
    check,
    install() {
      if (state.phase !== 'ready' || !staged) return false;
      set({phase: 'installing'});
      io.swapAfterExit(pid, bundle, staged, true);
      quit();
      return true;
    },
    /** The app is quitting anyway: put the new version in place without reopening. */
    installOnQuit() {
      if (state.phase !== 'ready' || !staged) return false;
      set({phase: 'installing'});
      io.swapAfterExit(pid, bundle, staged, false);
      return true;
    },
  };
}

module.exports = {createSelfUpdater, newer, pickAsset, readSums, allowedUrl, REPO, SWAP_SCRIPT, nodeIo};
