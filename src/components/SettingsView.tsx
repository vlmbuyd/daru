import React, {useEffect, useState} from 'react';
import {categories, today, type CategoryColors, type Item} from '../domain';
import type {McpInfo, ModelStatus, ShortcutStatus, UpdateStatus} from '../storage';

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
};

const MODIFIERS: ['metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey', string][] =[['metaKey', 'Command'], ['ctrlKey', 'Control'], ['altKey', 'Alt'], ['shiftKey', 'Shift']];
const pretty = (accelerator: string) => accelerator
  .replace('CommandOrControl', '⌘').replace('Command', '⌘').replace('Control', '⌃').replace('Alt', '⌥').replace('Shift', '⇧').replaceAll('+', ' ');

/** Records a shortcut by pressing it, instead of typing an accelerator string. */
function ShortcutField() {
  const desktop = window.daru;
  const [status, setStatus] = useState<ShortcutStatus>({accelerator: '', ok: true, message: ''});
  const [recording, setRecording] = useState(false);
  useEffect(() => { void desktop?.getShortcut().then(setStatus).catch(() => {}); }, []);
  if (!desktop) return <p className="muted">Mac 앱에서만 쓸 수 있어요. 브라우저 미리보기의 단축키는 이 탭 안에서만 동작해요.</p>;
  const apply = async (value: string) => setStatus(await desktop.setShortcut(value));
  return (
    <div className="shortcut">
      <button type="button" className={`key-capture${recording ? ' is-recording' : ''}`} aria-label="빠른 입력 전역 단축키"
        onClick={() => setRecording(true)} onBlur={() => setRecording(false)}
        onKeyDown={e => {
          if (!recording) return;
          e.preventDefault();
          if (e.key === 'Escape') { setRecording(false); return; }
          const key = e.code.startsWith('Key') ? e.code.slice(3) : e.code.startsWith('Digit') ? e.code.slice(5) : '';
          const mods = MODIFIERS.filter(([flag]) => e[flag]).map(([, name]) => name);
          if (!key) return;
          setRecording(false);
          void apply([...mods, key].join('+'));
        }}>
        {recording ? '새 단축키를 누르세요' : status.accelerator ? pretty(status.accelerator) : '해제됨'}
      </button>
      <button type="button" className="ghost small" onClick={() => void apply('CommandOrControl+Alt+Shift+D')}>기본값</button>
      <button type="button" className="ghost small" disabled={!status.accelerator} onClick={() => void apply('')}>해제</button>
      <p className={status.ok ? 'muted' : 'error-text'} role="status">{status.message}</p>
      <p className="muted">수정키 두 개 이상과 영문자나 숫자 하나를 조합해요. 다루가 실행 중일 때만 동작하고, 다른 앱에 입력한 내용은 읽지 않아요.</p>
    </div>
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
      <p className="muted">Claude Desktop과 Claude Code가 이 Mac에서 다루 기록을 읽고, 빠른 입력과 같은 규칙으로 추가, 수정, 완료할 수 있어요. 모호하거나 겹치는 입력은 저장하지 않고 Claude가 먼저 물어요. 삭제는 할 수 없어요. 기록은 이 Mac 밖으로 나가지 않아요.</p>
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

export function SettingsView({items, ready, location, palette, onPalette, model, busy}: Props) {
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
        <h2 id="set-shortcut">빠른 입력 전역 단축키</h2>
        <ShortcutField />
      </section>

      <section aria-labelledby="set-keys">
        <h2 id="set-keys">앱 안 단축키</h2>
        <dl className="keys">
          <dt>아무 글자</dt><dd>빠른 입력을 열고 그대로 이어서 입력</dd>
          <dt>⌘1 ~ ⌘5</dt><dd>일간, 5일, 주간, 월간, 아젠다</dd>
          <dt>⌘T</dt><dd>오늘로 이동</dd>
          <dt>← →</dt><dd>이전, 다음 기간 (입력 칸이 비어 있을 때)</dd>
          <dt>⌥ ↑ ↓</dt><dd>선택한 일정 15분 이동 (⇧ 함께 누르면 길이 조절)</dd>
          <dt>⌥ ← →</dt><dd>선택한 일정 하루 이동</dd>
        </dl>
        <p className="muted">글자 키는 모두 입력에 쓰여요. 한글 자판에서도 ⌘ 단축키는 그대로 동작해요. 새벽 시간은 시간표 왼쪽 위 버튼으로 접어요.</p>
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
          <p className="muted">보내는 정보는 입력한 요청 문장이고, 빠른 입력에서 ‘화면 일정 포함’을 켠 경우에만 지금 보는 기간의 일정 제목, 날짜, 시간, 완료 여부를 함께 보내요. 모델이 제안한 변경은 확인 후에만 저장돼요.</p>
        </> : <p className="muted">Mac 앱에서 연결할 수 있어요.</p>}
        {model.message && <p role="status">{model.message}</p>}
        <h3>Claude 개인 구독</h3>
        <p className="muted">앱 안 대화에는 연결하지 않아요. Anthropic 문서는 앱이 Claude 로그인이나 세션 토큰을 직접 받거나 저장하는 것을 허용하지 않아요. 대신 Claude가 아래 MCP로 다루를 쓰는 방식은 Claude 앱의 로그인을 그대로 써요.</p>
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
