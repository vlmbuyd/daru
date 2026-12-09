import React, {useEffect, useState} from 'react';
import {categories, today, type CategoryColors, type Item} from '../domain';
import {MemoryField} from './MemoryField';
import type {ClaudeStatus, McpInfo, ModelStatus, Reminders, ShortcutName, ShortcutStatus, UpdateStatus} from '../storage';

type ModelProps = {
  status?: ModelStatus;
  busy: boolean;
  models: {id: string; name: string}[];
  modelName: string;
  message: string;
  onConnect: () => void;
  onDisconnect: () => void;
  onForget: () => void;
  onModel: (id: string) => void;
  onReload: () => void;
};

type Props = {
  items: Item[];
  ready: boolean;
  location: string;
  palette: CategoryColors;
  onPalette: (palette: CategoryColors) => void;
  model: ModelProps;
  busy: boolean;
  sound: boolean;
  onSound: (on: boolean) => void;
};

const MODIFIERS: ['metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey', string][] =[['metaKey', 'Command'], ['ctrlKey', 'Control'], ['altKey', 'Alt'], ['shiftKey', 'Shift']];
const pretty = (accelerator: string) => accelerator
  .replace('CommandOrControl', '⌘').replace('Command', '⌘').replace('Control', '⌃').replace('Alt', '⌥').replace('Shift', '⇧').replaceAll('+', ' ');

const SHORTCUT_DEFAULTS: Record<ShortcutName, string> = {chat: 'Alt+Space', today: 'Alt+Shift+Space'};

/** Records a global shortcut by pressing it, instead of typing an accelerator string. */
function ShortcutField({name, label}: {name: ShortcutName; label: string}) {
  const desktop = window.daru;
  const [status, setStatus] = useState<ShortcutStatus>({accelerator: '', ok: true, message: ''});
  const [recording, setRecording] = useState(false);
  useEffect(() => { void desktop?.getShortcut(name).then(setStatus).catch(() => {}); }, []);
  if (!desktop) return null;
  const apply = async (value: string) => setStatus(await desktop.setShortcut(name, value));
  return (
    <div className="shortcut">
      <span className="shortcut-label">{label}</span>
      <button type="button" className={`key-capture${recording ? ' is-recording' : ''}`} aria-label={`${label} 전역 단축키`}
        onClick={() => setRecording(true)} onBlur={() => setRecording(false)}
        onKeyDown={e => {
          if (!recording) return;
          e.preventDefault();
          if (e.key === 'Escape') { setRecording(false); return; }
          const key = e.code.startsWith('Key') ? e.code.slice(3) : e.code.startsWith('Digit') ? e.code.slice(5) : e.code === 'Space' ? 'Space' : '';
          const mods = MODIFIERS.filter(([flag]) => e[flag]).map(([, n]) => n);
          if (!key) return;
          setRecording(false);
          void apply([...mods, key].join('+'));
        }}>
        {recording ? '새 단축키를 누르세요' : status.accelerator ? pretty(status.accelerator) : '해제됨'}
      </button>
      <button type="button" className="ghost small" onClick={() => void apply(SHORTCUT_DEFAULTS[name])}>기본값</button>
      <button type="button" className="ghost small" disabled={!status.accelerator} onClick={() => void apply('')}>해제</button>
      {status.message && <p className={status.ok ? 'muted' : 'error-text'} role="status">{status.message}</p>}
    </div>
  );
}

function RemindersField() {
  const desktop = window.daru;
  const [value, setValue] = useState<Reminders>();
  useEffect(() => { void desktop?.getReminders().then(setValue).catch(() => {}); }, []);
  if (!desktop || !value) return null;
  const apply = async (next: Reminders) => setValue(await desktop.setReminders(next));
  return (
    <div className="row">
      <label className="inline"><input type="checkbox" checked={value.on} onChange={e => void apply({...value, on: e.target.checked})} />시작 전에 알림</label>
      <label className="inline">
        <select aria-label="알림 시점" value={value.lead} disabled={!value.on} onChange={e => void apply({...value, lead: Number(e.target.value)})}>
          {[5, 10, 15, 30].map(m => <option key={m} value={m}>{m}분 전</option>)}
        </select>
      </label>
    </div>
  );
}

function ClaudeField() {
  const desktop = window.daru;
  const [status, setStatus] = useState<ClaudeStatus>();
  const [checking, setChecking] = useState(false);
  useEffect(() => { void desktop?.claudeStatus().then(setStatus).catch(() => {}); }, []);
  if (!desktop) return <p className="muted">Mac 앱에서 연결할 수 있어요.</p>;
  return (
    <>
      <p>{!status ? '확인하는 중…' : status.available ? '이 Mac의 Claude Code를 찾았어요' : 'Claude Code를 찾지 못했어요'}</p>
      <p className="muted">채팅에서 Claude(Sonnet, Opus, Haiku)를 고르면 이 Mac에 설치된 Claude Code로 대화해요. 로그인은 Claude Code가 직접 관리하고, 다루는 Claude 계정 정보를 받거나 저장하지 않아요. 처음이라면 터미널에서 claude 를 한 번 실행해 로그인하세요.</p>
      <button type="button" className="ghost small" disabled={checking}
        onClick={() => { setChecking(true); void desktop.claudeStatus(true).then(setStatus).finally(() => setChecking(false)); }}>다시 찾기</button>
    </>
  );
}

const updateLabels: Record<UpdateStatus['phase'], string> = {
  disabled: '업데이트를 쓸 수 없어요.',
  idle: '시작 뒤 잠시 후, 그리고 6시간마다 새 버전을 확인해요.',
  checking: '확인하는 중이에요.',
  downloading: '새 버전을 내려받아 확인하는 중이에요.',
  current: '최신 버전이에요.',
  ready: '새 버전을 설치할 준비가 됐어요.',
  installing: '설치하는 중이에요. 곧 다시 열려요.',
  error: '업데이트하지 못했어요.',
};

function UpdatesField({busy}: {busy: boolean}) {
  const desktop = window.daru;
  const [status, setStatus] = useState<UpdateStatus>();
  useEffect(() => {
    if (!desktop) return;
    let active = true;
    const refresh = () => void desktop.updates().then(v => { if (active) setStatus(v); }).catch(() => {});
    refresh();
    const timer = window.setInterval(refresh, 2000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  if (!desktop) return <p className="muted">브라우저 미리보기에는 앱 업데이트가 없어요.</p>;
  return (
    <div>
      {status && <p>지금 버전 {status.version}{status.nextVersion ? `, 새 버전 ${status.nextVersion}` : ''}</p>}
      {status && <p className={status.phase === 'error' ? 'error-text' : 'muted'} role="status">{updateLabels[status.phase]} {status.message ?? ''}</p>}
      <div className="row">
        {status && ['idle', 'current', 'error'].includes(status.phase) &&
          <button type="button" className="ghost small" onClick={() => void desktop.checkUpdates().then(setStatus)}>지금 확인</button>}
        {status?.phase === 'ready' &&
          <button type="button" className="primary small" disabled={busy} onClick={() => void desktop.installUpdate()}>재시작해서 설치</button>}
      </div>
      <p className="muted">공개 GitHub 릴리스에서 이 Mac에 맞는 파일을 받아 체크섬, 앱 이름과 버전, 서명 무결성을 확인한 뒤에만 설치해요. Apple 공증은 받지 않은 빌드예요.</p>
    </div>
  );
}

/** Shows how to register the local MCP server with Claude Desktop and Claude Code. */
function McpField() {
  const desktop = window.daru;
  const [info, setInfo] = useState<McpInfo>();
  const [copied, setCopied] = useState('');
  useEffect(() => { void desktop?.mcpInfo().then(setInfo).catch(() => {}); }, []);
  if (!desktop) return <p className="muted">Mac 앱에서 연결 방법을 보여 줘요.</p>;
  if (!info) return null;
  const quote = (v: string) => `'${v.replaceAll("'", "'\\''")}'`;
  const desktopConfig = JSON.stringify({mcpServers: {daru: {command: info.command, args: info.args, env: info.env}}}, null, 2);
  const codeCommand = `claude mcp add daru ${Object.entries(info.env).map(([k, v]) => `--env ${k}=${quote(v)}`).join(' ')} -- ${[info.command, ...info.args].map(quote).join(' ')}`;
  const copy = (label: string, value: string) => void navigator.clipboard.writeText(value).then(() => setCopied(label)).catch(() => setCopied(''));
  return (
    <div className="mcp">
      <p className="muted">Claude Desktop과 Claude Code가 이 Mac에서 다루 기록을 읽고, 앱 안 다루와 같은 규칙(분류, 우선순위, 브리핑)으로 추가, 수정, 완료할 수 있어요. GPT·Gemini 등 MCP를 지원하는 다른 AI도 같은 설정으로 연결해요. 모호하거나 겹치는 입력은 저장하지 않고 Claude가 먼저 물어요. 삭제는 할 수 없어요. 기록은 이 Mac 밖으로 나가지 않아요.</p>
      {!info.packaged && <p className="muted">지금은 개발 실행본이라 경로가 저장소를 가리켜요. 설치한 앱에서 다시 복사하세요.</p>}
      <h3>Claude Code</h3>
      <pre className="code">{codeCommand}</pre>
      <button type="button" className="ghost small" onClick={() => copy('code', codeCommand)}>{copied === 'code' ? '복사했어요' : '명령 복사'}</button>
      <h3>Claude Desktop</h3>
      <p className="muted">설정 &gt; 개발자 &gt; 설정 편집에서 claude_desktop_config.json의 mcpServers에 넣으세요.</p>
      <pre className="code">{desktopConfig}</pre>
      <button type="button" className="ghost small" onClick={() => copy('desktop', desktopConfig)}>{copied === 'desktop' ? '복사했어요' : '설정 복사'}</button>
    </div>
  );
}

export function SettingsView({items, ready, location, palette, onPalette, model, busy, sound, onSound}: Props) {
  const desktop = !!window.daru;
  const connected = model.status?.connected === true;
  function exportFile() {
    const blob = new Blob([JSON.stringify({schemaVersion: 1, timezone: 'Asia/Seoul', items}, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `daru-${today()}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="settings">
      <h1>설정</h1>

      <section aria-labelledby="set-memory">
        <h2 id="set-memory">다루가 기억하는 나</h2>
        <MemoryField items={items} />
      </section>

      <section aria-labelledby="set-data">
        <h2 id="set-data">저장 위치</h2>
        <p>{desktop ? 'Mac 앱 데이터 파일에 저장해요. 저장할 때마다 이전 파일을 한 벌 백업해요.' : '이 브라우저에만 저장하는 피드백용 미리보기예요. Mac 앱과 데이터가 섞이지 않아요.'}</p>
        <p className="path">{location}</p>
        <p className="muted">기기 사이 동기화는 없어요. 옮기거나 백업할 때는 내보내기 파일을 쓰세요.</p>
        <button type="button" className="ghost small" onClick={exportFile} disabled={!ready}>JSON으로 내보내기</button>
      </section>

      <section aria-labelledby="set-colors">
        <h2 id="set-colors">분류 색</h2>
        <p className="muted">분류는 선택이에요. 카드에는 색과 함께 분류 이름도 표시해요.</p>
        <ul className="palette">
          {Object.keys(categories).map(name => (
            <li key={name}>
              <input type="color" aria-label={`${name} 색`} value={palette[name]} onChange={e => onPalette({...palette, [name]: e.target.value})} />
              <span>{name}</span>
              {palette[name].toLowerCase() !== (categories as CategoryColors)[name].toLowerCase() &&
                <button type="button" className="link" onClick={() => onPalette({...palette, [name]: (categories as CategoryColors)[name]})}>기본색</button>}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="set-shortcut">
        <h2 id="set-shortcut">어디서든 부르기</h2>
        {desktop ? <>
          <ShortcutField name="chat" label="다루 채팅" />
          <ShortcutField name="today" label="오늘 할 일" />
          <p className="muted">다루 창을 닫아 두어도 동작해요(완전히 종료하면 꺼져요). 스페이스는 수정키 하나 이상, 영문자·숫자는 수정키 둘 이상과 조합해요. 다른 앱에 입력한 내용은 읽지 않아요.</p>
        </> : <p className="muted">Mac 앱에서만 쓸 수 있어요.</p>}
      </section>

      <section aria-labelledby="set-notify">
        <h2 id="set-notify">알림과 소리</h2>
        <RemindersField />
        <label className="inline"><input type="checkbox" checked={sound} onChange={e => onSound(e.target.checked)} />할 일을 끝내면 소리 내기</label>
      </section>

      <section aria-labelledby="set-keys">
        <h2 id="set-keys">앱 안 단축키</h2>
        <dl className="keys">
          <dt>⌘K</dt><dd>다루 채팅 열기</dd>
          <dt>⌘1 ~ ⌘4</dt><dd>하루, 5일, 월간, 연간</dd>
          <dt>⌘T</dt><dd>오늘로 이동</dd>
          <dt>← →</dt><dd>이전, 다음 기간</dd>
          <dt>⌥ ↑ ↓</dt><dd>선택한 일정 15분 이동 (⇧ 함께 누르면 길이 조절)</dd>
          <dt>⌥ ← →</dt><dd>선택한 일정 하루 이동</dd>
        </dl>
        <p className="muted">한글 자판에서도 ⌘ 단축키는 그대로 동작해요.</p>
      </section>

      <section aria-labelledby="set-model">
        <h2 id="set-model">모델 연결</h2>
        <h3>ChatGPT 개인 구독</h3>
        {desktop ? <>
          <p>{connected ? '연결됨' : model.status?.pending ? '연결 중…' : '연결 안 됨'}{model.status?.account && ` · ${model.status.account}`}</p>
          <div className="row">
            <button type="button" className={connected ? 'ghost small' : 'primary small'} disabled={model.busy}
              onClick={connected ? model.onDisconnect : model.onConnect}>{connected ? '로그아웃' : 'ChatGPT로 계속하기'}</button>
            {!connected && model.status?.account &&
              <button type="button" className="ghost small" disabled={model.busy} onClick={model.onForget}>저장된 계정 정보 삭제</button>}
          </div>
          {connected && (
            <div className="row">
              <label>모델
                <select value={model.modelName} disabled={model.busy || !model.models.length} onChange={e => model.onModel(e.target.value)}>
                  {!model.models.length && <option value="">선택 가능한 모델 없음</option>}
                  {model.models.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </label>
              <button type="button" className="ghost small" disabled={model.busy} onClick={model.onReload}>목록 새로고침</button>
            </div>
          )}
          {model.status?.persistent === false && <p className="muted">이 기기에서는 앱이 실행 중일 때만 연결을 유지해요.</p>}
          <p className="muted">채팅에서 ChatGPT 모델을 고르면 요청 문장과 오늘 앞뒤 기간·미완료 기록(제목, 날짜, 시간, 분류, 완료 여부)을 함께 보내요. 모델이 정한 변경은 바로 저장되고 채팅에서 되돌릴 수 있어요.</p>
        </> : <p className="muted">Mac 앱에서 연결할 수 있어요.</p>}
        {model.message && <p role="status">{model.message}</p>}
        <h3>Claude (Claude Code)</h3>
        <ClaudeField />
      </section>

      <section aria-labelledby="set-mcp">
        <h2 id="set-mcp">Claude에서 다루 쓰기 (MCP)</h2>
        <McpField />
      </section>

      <section aria-labelledby="set-updates">
        <h2 id="set-updates">앱 업데이트</h2>
        <UpdatesField busy={busy} />
      </section>
    </div>
  );
}
