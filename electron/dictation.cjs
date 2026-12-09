// Voice dictation: runs the bundled daru-dictation helper (the Mac's own speech
// recognizer) and forwards its live text to the window that asked. When ChatGPT
// is connected and the person keeps "다듬기" on, the saved recording is sent to
// ChatGPT's transcription model once and its text replaces the live one.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const {spawn} = require('node:child_process');

function helperPath(app) {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'daru-dictation')
    : path.join(__dirname, '..', 'native', 'build', 'daru-dictation');
}

/**
 * @param {{app: any, transcribe?: (file: string) => Promise<string>, canPolish?: () => Promise<boolean>, spawnHelper?: typeof spawn, helper?: string, platform?: string}} options
 */
function createDictation({app, transcribe, canPolish, spawnHelper = spawn, helper = helperPath(app), platform = process.platform}) {
  let current = null;
  const workDir = path.join(app.getPath('temp'), 'daru-dictation');

  function status() {
    if (platform !== 'darwin') return {available: false, reason: 'Mac에서만 받아쓰기를 쓸 수 있어요.'};
    return fs.existsSync(helper) ? {available: true} : {available: false, reason: '받아쓰기 도구를 찾지 못했어요.'};
  }

  /** Starts listening for one window; events go to `send`. */
  async function start(send, {polish = true} = {}) {
    if (!status().available) return {ok: false, message: status().reason};
    if (current) stop(current, 'cancel');
    await fsp.mkdir(workDir, {recursive: true, mode: 0o700});
    const audio = path.join(workDir, `rec-${Date.now()}.wav`);
    const child = spawnHelper(helper, ['ko-KR', audio], {stdio: ['pipe', 'pipe', 'ignore']});
    const session = {child, send, audio, polish, done: false};
    current = session;
    let buffer = '';
    let finished = false;
    const end = async (text, file) => {
      if (finished) return;
      finished = true;
      if (current === session) current = null;
      try {
        if (file && text !== undefined && session.polish && transcribe && (await canPolish?.())) {
          send({type: 'polishing', by: 'ChatGPT'});
          const better = await transcribe(file).catch(() => '');
          if (better.trim()) send({type: 'polished', text: better.trim()});
        }
      } finally {
        await fsp.rm(audio, {force: true}).catch(() => {});
        send({type: 'end'});
      }
    };
    child.stdout.on('data', chunk => {
      buffer += chunk;
      let i;
      while ((i = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, i).trim();
        buffer = buffer.slice(i + 1);
        if (!line) continue;
        let event;
        try { event = JSON.parse(line); } catch { continue; }
        if (event.type === 'done') void end(session.cancelled ? undefined : event.text, session.cancelled || !event.text ? undefined : event.audio);
        else if (['ready', 'partial', 'final', 'level', 'error'].includes(event.type)) send(event);
      }
    });
    child.on('error', () => { send({type: 'error', message: '받아쓰기를 시작하지 못했어요.'}); void end(); });
    let sawDone = false;
    child.stdout.on('data', chunk => { if (String(chunk).includes('"type":"done"')) sawDone = true; });
    child.on('close', code => {
      // Killed by macOS (for example a missing permission) without a word.
      if (!sawDone && !session.cancelled && code !== 0) send({type: 'error', message: '받아쓰기가 멈췄어요. 시스템 설정 > 개인정보 보호 및 보안에서 다루의 마이크와 음성 인식 권한을 확인해 주세요.'});
      void end();
    });
    return {ok: true};
  }

  function stop(session = current, command = 'stop') {
    if (!session || session.child.exitCode !== null) return;
    if (command === 'cancel') session.cancelled = true;
    try { session.child.stdin.write(command + '\n'); } catch {}
    // A helper that does not answer is stopped for good.
    setTimeout(() => { if (session.child.exitCode === null) session.child.kill(); }, command === 'cancel' ? 1500 : 6000).unref?.();
  }

  return {
    status,
    start,
    stop: () => stop(current, 'stop'),
    cancel: () => stop(current, 'cancel'),
    /** Stops a session whose window went away. */
    release(send) { if (current?.send === send) stop(current, 'cancel'); },
  };
}

module.exports = {createDictation, helperPath};
