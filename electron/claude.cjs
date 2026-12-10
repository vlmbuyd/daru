// Claude through the Claude Code CLI already installed on this Mac.
// Daru never sees or stores Claude credentials: it runs the person's own `claude`
// command in print mode with every tool and MCP server turned off.
const {spawn, execFile} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CLAUDE_MODELS = [
  {id: 'sonnet', name: 'Claude Sonnet'},
  {id: 'opus', name: 'Claude Opus'},
  {id: 'haiku', name: 'Claude Haiku'},
];

const validHistory = history => Array.isArray(history) && history.length >= 1 && history.length <= 21
  && history.every(e => ['user', 'assistant'].includes(e?.role) && typeof e.content === 'string' && e.content.length <= 30000)
  && history[history.length - 1].role === 'user';

/** Turns a short chat history into one print-mode prompt. */
function transcript(history) {
  const earlier = history.slice(0, -1).map(e => `${e.role === 'user' ? '사용자' : '다루'}: ${e.content}`).join('\n');
  const latest = history[history.length - 1].content;
  return (earlier ? `이전 대화:\n${earlier}\n\n` : '') + `지금 요청:\n${latest}`;
}

function friendlyError(text) {
  if (/authenticat|log ?in|auth login|setup-token|credential|unauthori[sz]ed|401/i.test(text)) {
    return 'Claude Code 로그인이 필요해요. 터미널에서 claude 를 한 번 실행해 로그인한 뒤 다시 보내 주세요.';
  }
  if (/rate|limit|usage|quota|429/i.test(text)) return 'Claude 사용 한도에 걸렸어요. 잠시 후 다시 시도하거나 다른 모델을 골라 주세요.';
  return `Claude 응답을 받지 못했어요. ${String(text).slice(0, 160)}`;
}

function createClaude({spawnImpl = spawn, execFileImpl = execFile, home = os.homedir(), env = process.env, exists} = {}) {
  let found;
  const executable = exists ?? (file => { try { fs.accessSync(file, fs.constants.X_OK); return true; } catch { return false; } });

  async function locate(refresh = false) {
    if (found && !refresh) return found;
    const candidates = [
      path.join(home, '.local/bin/claude'), path.join(home, '.claude/local/claude'),
      '/opt/homebrew/bin/claude', '/usr/local/bin/claude',
    ];
    found = candidates.find(executable) ?? await new Promise(resolve => {
      // Apps opened from Finder get a short PATH, so ask a login shell once.
      execFileImpl('/bin/zsh', ['-lc', 'command -v claude'], {timeout: 5000}, (error, out) => {
        const line = String(out ?? '').trim().split('\n').pop() ?? '';
        resolve(!error && line.startsWith('/') && executable(line) ? line : undefined);
      });
    });
    return found;
  }

  async function status(refresh = false) {
    const bin = await locate(refresh);
    return {available: !!bin, models: CLAUDE_MODELS};
  }

  // "auth status" prints JSON without reading the prompt. Check each time because
  // Claude Code can switch accounts while Daru is open. Never forward account details.
  async function requireSubscription(bin, options) {
    const signedIn = await new Promise(resolve => {
      execFileImpl(bin, ['auth', 'status'], {...options, timeout: 10000, maxBuffer: 65536}, (error, output) => {
        if (error) return resolve(false);
        try {
          const account = JSON.parse(output);
          resolve(account.authMethod === 'claude.ai' && account.loggedIn !== false);
        } catch { resolve(false); }
      });
    });
    options.signal?.throwIfAborted();
    if (!signedIn) throw Error('Claude 구독 로그인을 확인하지 못했어요. Claude Code에서 구독 계정으로 로그인한 뒤 다시 시도해 주세요.');
  }

  async function ask(history, model, system, signal) {
    if (!CLAUDE_MODELS.some(m => m.id === model) || !validHistory(history) || typeof system !== 'string') {
      throw Error('모델 또는 메시지를 확인해 주세요.');
    }
    const bin = await locate();
    if (!bin) throw Error('이 Mac에서 Claude Code(claude 명령)를 찾지 못했어요. 설치한 뒤 다시 시도해 주세요.');
    const args = ['-p', '--model', model, '--output-format', 'json', '--tools', '', '--strict-mcp-config',
      '--setting-sources', '', '--settings', '{"forceLoginMethod":"claudeai"}', '--no-session-persistence', '--system-prompt', system];
    signal?.throwIfAborted();
    // Use the person's signed-in Claude Code account. Do not inherit API billing overrides.
    const cliEnv = {...env, PATH: [path.dirname(bin), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin'].join(':')};
    for (const name of Object.keys(cliEnv)) {
      if (/^(ANTHROPIC_|CLAUDE_CODE_USE_|CLAUDE_CODE_OAUTH_TOKEN)/.test(name)) delete cliEnv[name];
    }
    const options = {signal, cwd: os.tmpdir(), env: cliEnv};
    await requireSubscription(bin, options);
    const child = spawnImpl(bin, args, {...options, stdio: ['pipe', 'pipe', 'pipe']});
    const output = await new Promise((resolve, reject) => {
      let out = '', err = '';
      const timer = setTimeout(() => { child.kill('SIGTERM'); reject(Error('Claude 응답이 너무 오래 걸려요. 잠시 후 다시 시도해 주세요.')); }, 150000);
      child.stdout.on('data', chunk => { out += chunk; if (out.length > 2_000_000) child.kill('SIGTERM'); });
      child.stderr.on('data', chunk => { err += chunk; if (err.length > 20000) err = err.slice(-20000); });
      child.on('error', error => { clearTimeout(timer); reject(Error(`Claude Code를 실행하지 못했어요. ${error.message}`)); });
      child.on('close', code => {
        clearTimeout(timer);
        if (!out.trim()) reject(Error(friendlyError(err || `종료 코드 ${code}`)));
        else resolve(out);
      });
      child.stdin.end(transcript(history));
    });
    let data;
    try { data = JSON.parse(output); } catch { throw Error('Claude 응답 형식을 읽지 못했어요.'); }
    if (data.is_error || typeof data.result !== 'string' || !data.result.trim()) throw Error(friendlyError(data.result ?? data.subtype ?? ''));
    return data.result;
  }

  return {status, ask, locate};
}

module.exports = {createClaude, CLAUDE_MODELS, transcript, friendlyError};
