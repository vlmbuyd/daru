import React, {useEffect, useRef, useState} from 'react';
import {categories, today, type CategoryColors, type Item} from '../domain';
import {MemoryField} from './MemoryField';
import {ModelPicker} from './ModelPicker';
import {Mascot} from './Mascot';
import {Icon} from './Icon';
import {resolveChoice, setChoice, useChoice, useModelOptions} from '../modelChoice';
import {DEFAULT_KEYS, KEY_ACTIONS, letterOf, resetKeys, setKey, useKeys, type KeyAction} from '../keys';
import {loadDictationPrefs, saveDictationPrefs} from '../useDictation';
import {playDone} from '../sound';
import type {ClaudeStatus, McpInfo, ModelStatus, Reminders, ShortcutName, ShortcutStatus, UpdateStatus} from '../storage';

type ModelProps = {
  status?: ModelStatus;
  busy: boolean;
  message: string;
  onConnect: () => void;
  onDisconnect: () => void;
  onForget: () => void;
};

export type SettingsTab = 'general' | 'account' | 'model' | 'shortcuts' | 'memory' | 'data' | 'updates';
export const SETTINGS_TABS: {id: SettingsTab; label: string; icon: 'sliders' | 'user' | 'spark' | 'keyboard' | 'heart' | 'database' | 'update'}[] = [
  {id: 'general', label: '일반', icon: 'sliders'},
  {id: 'account', label: '계정', icon: 'user'},
  {id: 'model', label: '모델·받아쓰기', icon: 'spark'},
  {id: 'shortcuts', label: '단축키', icon: 'keyboard'},
  {id: 'memory', label: '기억', icon: 'heart'},
  {id: 'data', label: '데이터·연결', icon: 'database'},
  {id: 'updates', label: '업데이트', icon: 'update'},
];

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
  tab: SettingsTab;
  onTab: (tab: SettingsTab) => void;
};

const MODIFIERS: ['metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey', string][] =[['metaKey', 'Command'], ['ctrlKey', 'Control'], ['altKey', 'Alt'], ['shiftKey', 'Shift']];
const pretty = (accelerator: string) => accelerator
  .replace('CommandOrControl', '⌘').replace('Command', '⌘').replace('Control', '⌃').replace('Alt', '⌥').replace('Shift', '⇧').replaceAll('+', ' ');

const SHORTCUT_DEFAULTS: Record<ShortcutName, string> = {chat: 'Alt+Space', today: 'Alt+Shift+Space'};

/** Records a global shortcut by pressing it, instead of typing an accelerator string. */
function ShortcutField({name, label, hint}: {name: ShortcutName; label: string; hint?: string}) {
  const desktop = window.daru;
  const [status, setStatus] = useState<ShortcutStatus>({accelerator: '', ok: true, message: ''});
  const [recording, setRecording] = useState(false);
  useEffect(() => { void desktop?.getShortcut(name).then(setStatus).catch(() => {}); }, []);
  if (!desktop) return null;
  const apply = async (value: string) => setStatus(await desktop.setShortcut(name, value));
  return (
    <div className="shortcut">
      <span className="shortcut-label">{label}{hint && <small>{hint}</small>}</span>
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
        {recording ? '새 단축키를 누르세요…' : status.accelerator ? pretty(status.accelerator) : '해제됨'}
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
  idle: '곧 새 버전을 확인해요.',
  checking: '확인하는 중이에요.',
  downloading: '새 버전을 내려받아 확인하는 중이에요.',
  current: '최신 버전이에요.',
  ready: '새 버전을 받아 두었어요. 지금 다시 시작하거나, 다루를 종료할 때 자동으로 설치돼요.',
  installing: '설치하는 중이에요. 곧 다시 열려요.',
  error: '업데이트하지 못했어요.',
};

function UpdatesField({busy}: {busy: boolean}) {
  const desktop = window.daru;
  const [status, setStatus] = useState<UpdateStatus>();
  useEffect(() => {
    if (!desktop) return;
    let active = true;
    void desktop.updates().then(v => { if (active) setStatus(v); }).catch(() => {});
    const off = desktop.onUpdateStatus?.(v => { if (active) setStatus(v); });
    return () => { active = false; off?.(); };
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
      <p className="muted">다루를 켤 때, 한 시간마다, 다루 창으로 돌아올 때 새 버전을 확인하고 뒤에서 미리 받아 둬요. 받은 뒤에는 화면 위 알림에서 바로 설치하거나, 그냥 다루를 종료하면 다음 실행부터 새 버전이에요.</p>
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

/** In-app single-letter keys: click a key, press a letter. */
function AppKeys() {
  const keys = useKeys();
  const [recording, setRecording] = useState<KeyAction | null>(null);
  const [note, setNote] = useState('');
  return (
    <div className="keymap">
      <ul className="keymap-list">
        {KEY_ACTIONS.map(a => (
          <li key={a.id}>
            <span>{a.label}</span>
            <button type="button" className={`keycap-button${recording === a.id ? ' is-recording' : ''}`} aria-label={`${a.label} 단축키 ${keys[a.id] || '없음'}, 바꾸기`}
              onClick={() => { setRecording(a.id); setNote(''); }} onBlur={() => setRecording(r => r === a.id ? null : r)}
              onKeyDown={e => {
                if (recording !== a.id) return;
                if (e.key === 'Tab') return;
                e.preventDefault();
                e.stopPropagation();
                if (e.key === 'Escape') { setRecording(null); return; }
                if (e.key === 'Backspace' || e.key === 'Delete') { setKey(a.id, ''); setRecording(null); return; }
                if (e.metaKey || e.ctrlKey || e.altKey) { setNote('앱 안 단축키는 수정키 없이 글자 하나로 정해요.'); return; }
                const letter = letterOf(e.code);
                if (!letter) { setNote('영문자나 숫자 하나를 눌러 주세요.'); return; }
                const taken = setKey(a.id, letter);
                setRecording(null);
                setNote(taken ? `${letter}는 ‘${KEY_ACTIONS.find(x => x.id === taken)!.label}’에서 옮겨 왔어요.` : '');
              }}>
              {recording === a.id ? '글자 입력…' : keys[a.id] ? <kbd>{keys[a.id]}</kbd> : <span className="muted">없음</span>}
            </button>
            {keys[a.id] !== DEFAULT_KEYS[a.id] && <span className="keymap-default muted">기본 {DEFAULT_KEYS[a.id]}</span>}
          </li>
        ))}
      </ul>
      {note && <p className="muted" role="status">{note}</p>}
      <button type="button" className="ghost small" onClick={() => { resetKeys(); setNote('기본값으로 되돌렸어요.'); }}>모두 기본값으로</button>
    </div>
  );
}

function DefaultModel() {
  const choice = useChoice();
  const {groups, loaded} = useModelOptions();
  const current = resolveChoice(choice, groups, loaded);
  return (
    <div className="setting-row">
      <div>
        <strong>기본 대화 모델</strong>
        <p className="muted">채팅을 열면 이 모델로 시작해요. 채팅에서 다른 모델을 고르면 그 모델이 새 기본이 되고, 다시 바꿀 때까지 유지돼요.</p>
      </div>
      <ModelPicker groups={groups} value={current} onChange={setChoice} label="기본 대화 모델" align="right" />
    </div>
  );
}

function DictationSettings({connected}: {connected: boolean}) {
  const [prefs, setPrefs] = useState(loadDictationPrefs);
  const [status, setStatus] = useState<{available: boolean; reason?: string}>();
  useEffect(() => { void window.daru?.dictationStatus?.().then(setStatus).catch(() => {}); }, []);
  const update = (polish: boolean) => { const next = {...prefs, polish}; setPrefs(next); saveDictationPrefs(next); };
  return (
    <>
      <div className="setting-row">
        <div>
          <strong>받아쓰기</strong>
          <p className="muted">채팅 입력창의 마이크 버튼이나 ⌘D로 시작해요. 말하는 동안 Mac 음성 인식이 글자를 바로 보여 주고, Enter를 누르면 끝내고 보내요. Esc는 취소예요.</p>
          {status && !status.available && <p className="error-text">{status.reason}</p>}
        </div>
      </div>
      <div className="setting-row">
        <div>
          <strong>ChatGPT로 다듬기</strong>
          <p className="muted">{connected
            ? '말을 끝내면 녹음을 ChatGPT 음성 모델(gpt-4o-transcribe)로 한 번 더 받아써서 더 정확한 문장으로 바꿔요. 녹음은 받아쓰기에만 쓰고 바로 지워요.'
            : 'ChatGPT에 로그인하면 말을 끝낸 뒤 ChatGPT 음성 모델로 한 번 더 다듬어요. 지금은 Mac 음성 인식만 써요.'}</p>
        </div>
        <Toggle label="ChatGPT로 다듬기" on={prefs.polish} disabled={!connected} onChange={update} />
      </div>
      <p className="muted small-note">Claude에는 아직 음성 받아쓰기 기능이 없어서 Claude 모델을 골라도 받아쓰기는 Mac 음성 인식(과 연결돼 있으면 ChatGPT)이 맡아요. 처음 쓸 때 마이크와 음성 인식 권한을 물어요.</p>
    </>
  );
}

function Toggle({label, on, onChange, disabled}: {label: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean}) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`switch${on ? ' is-on' : ''}`}
      onClick={() => onChange(!on)}><span /></button>
  );
}

export function SettingsView({items, ready, location, palette, onPalette, model, busy, sound, onSound, tab, onTab}: Props) {
  const desktop = !!window.daru;
  const connected = model.status?.connected === true;
  const panelRef = useRef<HTMLDivElement>(null);
  function exportFile() {
    const blob = new Blob([JSON.stringify({schemaVersion: 1, timezone: 'Asia/Seoul', items}, null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `daru-${today()}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  useEffect(() => { panelRef.current?.scrollTo?.({top: 0}); }, [tab]);

  function tabKeys(e: React.KeyboardEvent) {
    const i = SETTINGS_TABS.findIndex(t => t.id === tab);
    const next = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : -2;
    if (next === -2) return;
    e.preventDefault();
    const t = SETTINGS_TABS[(next + SETTINGS_TABS.length) % SETTINGS_TABS.length];
    onTab(t.id);
    window.requestAnimationFrame(() => document.getElementById(`set-tab-${t.id}`)?.focus());
  }

  const current = SETTINGS_TABS.find(t => t.id === tab)!;
  return (
    <div className="settings">
      <nav className="settings-nav">
        <h1>설정</h1>
        <div role="tablist" aria-orientation="vertical" aria-label="설정 항목" onKeyDown={tabKeys}>
          {SETTINGS_TABS.map(t => (
            <button type="button" key={t.id} id={`set-tab-${t.id}`} role="tab" aria-selected={tab === t.id} aria-controls="set-panel"
              tabIndex={tab === t.id ? 0 : -1} className={tab === t.id ? 'is-on' : ''} onClick={() => onTab(t.id)}>
              <Icon name={t.icon} size={16} /><span>{t.label}</span>
            </button>
          ))}
        </div>
      </nav>

      <div className="settings-panel" id="set-panel" role="tabpanel" aria-labelledby={`set-tab-${tab}`} ref={panelRef} key={tab}>
        <h2 className="settings-title">{current.label}</h2>

        {tab === 'general' && <>
          <section aria-labelledby="set-notify">
            <h3 id="set-notify">알림과 소리</h3>
            <RemindersField />
            <div className="setting-row">
              <div><strong>완료 소리</strong><p className="muted">할 일을 끝내면 맑은 종소리를 내요.</p></div>
              <div className="row">
                <button type="button" className="ghost small" onClick={() => playDone(true)}><Icon name="play" size={13} /><span>들어 보기</span></button>
                <Toggle label="할 일을 끝내면 소리 내기" on={sound} onChange={onSound} />
              </div>
            </div>
          </section>
          <section aria-labelledby="set-colors">
            <h3 id="set-colors">분류 색</h3>
            <p className="muted">분류는 선택이에요. 카드에는 색으로 분류를 보여 줘요.</p>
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
        </>}

        {tab === 'account' && <>
          <section aria-labelledby="set-chatgpt">
            <h3 id="set-chatgpt">ChatGPT 개인 구독</h3>
            {desktop ? <>
              <div className="account-card">
                <span className={`account-dot${connected ? ' is-on' : ''}`} aria-hidden="true" />
                <div>
                  <strong>{connected ? '로그인됨' : model.status?.pending ? '연결 중…' : '로그인 안 됨'}</strong>
                  <p className="muted">{model.status?.account ?? 'ChatGPT 계정으로 로그인하면 채팅과 받아쓰기에 ChatGPT를 쓸 수 있어요.'}</p>
                </div>
                <button type="button" className={connected ? 'ghost small' : 'primary small'} disabled={model.busy}
                  onClick={connected ? model.onDisconnect : model.onConnect}>{connected ? '로그아웃' : 'ChatGPT로 로그인'}</button>
              </div>
              {!connected && model.status?.account &&
                <button type="button" className="link danger" disabled={model.busy} onClick={model.onForget}>이 Mac에 저장된 계정 정보 삭제</button>}
              {model.status?.persistent === false && <p className="muted">이 기기에서는 앱이 실행 중일 때만 로그인을 유지해요.</p>}
              <p className="muted">ChatGPT 모델을 쓰면 요청 문장과 오늘 앞뒤 기간·미완료 기록(제목, 날짜, 시간, 분류, 완료 여부)을 함께 보내요. 모델이 정한 변경은 바로 저장되고 채팅에서 되돌릴 수 있어요.</p>
            </> : <p className="muted">Mac 앱에서 로그인할 수 있어요.</p>}
            {model.message && <p role="status">{model.message}</p>}
          </section>
          <section aria-labelledby="set-claude">
            <h3 id="set-claude">Claude (Claude Code)</h3>
            <ClaudeField />
          </section>
        </>}

        {tab === 'model' && <>
          <section aria-labelledby="set-default-model">
            <h3 id="set-default-model" className="sr-only">기본 모델</h3>
            <DefaultModel />
          </section>
          <section aria-labelledby="set-dictation">
            <h3 id="set-dictation" className="sr-only">받아쓰기</h3>
            {desktop ? <DictationSettings connected={connected} /> : <p className="muted">받아쓰기는 Mac 앱에서 쓸 수 있어요.</p>}
          </section>
        </>}

        {tab === 'shortcuts' && <>
          <section aria-labelledby="set-global">
            <h3 id="set-global">어디서든</h3>
            {desktop ? <>
              <ShortcutField name="chat" label="다루 채팅" hint="어느 앱에서든 채팅 열기" />
              <ShortcutField name="today" label="오늘 할 일" hint="어느 앱에서든 오늘 목록 보기" />
              <p className="muted">버튼을 누른 뒤 새 조합을 누르면 바뀌어요. 다루 창을 닫아 두어도 동작해요(완전히 종료하면 꺼져요). 스페이스는 수정키 하나 이상, 영문자·숫자는 수정키 둘 이상과 조합해요.</p>
            </> : <p className="muted">Mac 앱에서만 쓸 수 있어요.</p>}
          </section>
          <section aria-labelledby="set-appkeys">
            <h3 id="set-appkeys">일정 화면</h3>
            <p className="muted">입력 중이 아닐 때 글자 하나로 바로 동작해요. 한글 자판에서도 같은 자리의 키로 동작해요.</p>
            <AppKeys />
          </section>
          <section aria-labelledby="set-fixed">
            <h3 id="set-fixed">그 밖의 단축키</h3>
            <dl className="keys">
              <dt>⌘K</dt><dd>다루 채팅 열기</dd>
              <dt>⌘D</dt><dd>채팅에서 받아쓰기 시작·끝내기</dd>
              <dt>⌘,</dt><dd>설정 열기</dd>
              <dt>← →</dt><dd>이전, 다음 기간</dd>
              <dt>⌥ ↑ ↓</dt><dd>선택한 일정 15분 이동 (⇧ 함께 누르면 길이 조절)</dd>
              <dt>⌥ ← →</dt><dd>선택한 일정 하루 이동</dd>
              <dt>Esc</dt><dd>창·채팅 닫기, 받아쓰기 취소</dd>
            </dl>
          </section>
        </>}

        {tab === 'memory' && (
          <section aria-labelledby="set-memory">
            <h3 id="set-memory" className="memory-head"><Mascot size={26} mood="happy" />다루가 기억하는 나</h3>
            <MemoryField items={items} />
          </section>
        )}

        {tab === 'data' && <>
          <section aria-labelledby="set-data">
            <h3 id="set-data">저장 위치</h3>
            <p>{desktop ? 'Mac 앱 데이터 파일에 저장해요. 저장할 때마다 이전 파일을 한 벌 백업해요.' : '이 브라우저에만 저장하는 피드백용 미리보기예요. Mac 앱과 데이터가 섞이지 않아요.'}</p>
            <p className="path">{location}</p>
            <p className="muted">기기 사이 동기화는 없어요. 옮기거나 백업할 때는 내보내기 파일을 쓰세요.</p>
            <button type="button" className="ghost small" onClick={exportFile} disabled={!ready}>JSON으로 내보내기</button>
          </section>
          <section aria-labelledby="set-mcp">
            <h3 id="set-mcp">Claude에서 다루 쓰기 (MCP)</h3>
            <McpField />
          </section>
        </>}

        {tab === 'updates' && (
          <section aria-labelledby="set-updates">
            <h3 id="set-updates" className="sr-only">앱 업데이트</h3>
            <UpdatesField busy={busy} />
          </section>
        )}
      </div>
    </div>
  );
}
