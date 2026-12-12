// Voice dictation: runs the bundled daru-dictation helper (the Mac's own speech
// recognizer) and forwards its live text to the window that asked. When ChatGPT
// is connected and the person keeps "다듬기" on, the saved recording is sent to
// ChatGPT's transcription model once and its text replaces the live one.
const {createTranscript, coversRecording} = require('./transcript.cjs');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {randomUUID} = require('node:crypto');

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
  let generation = 0, pendingStop = false, pendingSend = null;
  const workDir = path.join(app.getPath('temp'), 'daru-dictation');

  function status() {
    if (platform !== 'darwin') return {available: false, reason: 'Mac에서만 받아쓰기를 쓸 수 있어요.'};
    return fs.existsSync(helper) ? {available: true} : {available: false, reason: '받아쓰기 도구를 찾지 못했어요.'};
  }

  /** Starts listening for one window; events go to `send`. */
  async function start(send, {polish = true} = {}) {
    if (!status().available) return {ok: false, message: status().reason};
    const request = ++generation;
    pendingSend = send;
    pendingStop = false;
    if (current) stop(current, 'cancel');
    current = null;
    await fsp.mkdir(workDir, {recursive: true, mode: 0o700});
    if (request !== generation) return {ok: false, message: '받아쓰기를 취소했어요.'};
    pendingSend = null;
    const audio = path.join(workDir, `rec-${randomUUID()}.wav`);
    const child = spawnHelper(helper, ['ko-KR', audio], {stdio: ['pipe', 'pipe', 'ignore']});
    const session = {child, send, audio, polish, done: false};
    current = session;
    // JSON lines may span chunks in the middle of a Korean character.
    child.stdout.setEncoding('utf8');
    const transcript = createTranscript();
    let buffer = '';
    let finished = false;
    const end = async (text, file) => {
      if (finished) return;
      finished = true;
      try {
        if (!session.cancelled && file && text && session.polish && transcribe && (await canPolish?.()) && !session.cancelled && current === session) {
          send({type: 'polishing', by: 'ChatGPT'});
          const better = await transcribe(file).catch(() => '');
          if (!session.cancelled && current === session && coversRecording(text, better)) send({type: 'polished', text: better.trim()});
        }
      } finally {
        await fsp.rm(audio, {force: true}).catch(() => {});
        if (current === session) { current = null; send({type: 'end'}); }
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
        if (finished || current !== session) continue;
        if (event.type === 'done') {
          const text = transcript.value() || event.text;
          if (!session.cancelled && text && !transcript.value()) send({type: 'final', text});
          void end(session.cancelled ? undefined : text, session.cancelled ? undefined : event.audio);
        } else if (!session.cancelled && (event.type === 'partial' || event.type === 'final')) {
          send({type: event.type, text: transcript.update(event)});
        } else if (['ready', 'level', 'error'].includes(event.type)) send(event);
      }
    });
    child.on('error', () => { if (current === session && !session.cancelled) send({type: 'error', message: '받아쓰기를 시작하지 못했어요.'}); void end(); });
    child.on('close', code => {
      // Killed by macOS (for example a missing permission) without a word.
      if (current === session && !finished && !session.cancelled && code !== 0) send({type: 'error', message: '받아쓰기가 멈췄어요. 시스템 설정 > 개인정보 보호 및 보안에서 플롭의 마이크와 음성 인식 권한을 확인해 주세요.'});
      void end();
    });
    if (pendingStop) stop(session, 'stop');
    return {ok: true};
  }

  function stop(session = current, command = 'stop') {
    if (!session) return;
    if (command === 'cancel') session.cancelled = true;
    if (session.child.exitCode !== null) return;
    try { session.child.stdin.write(command + '\n'); } catch {}
    // A helper that does not answer is stopped for good.
    setTimeout(() => { if (session.child.exitCode === null) session.child.kill(); }, command === 'cancel' ? 1500 : 6000).unref?.();
  }

  return {
    status,
    start,
    stop: () => { pendingStop = true; stop(current, 'stop'); },
    cancel: () => { generation++; pendingSend = null; stop(current, 'cancel'); },
    /** Stops a session whose window went away. */
    release(send) { if (current?.send === send || pendingSend === send) { generation++; pendingSend = null; stop(current, 'cancel'); } },
  };
}

module.exports = {createDictation, helperPath};
