import React, {useEffect, useRef, useState} from 'react';
import {KEY_ACTIONS, KEYS_CHANGED, letterOf, resetKeys, setKey, useKeys, type KeyAction} from '../keys';
import type {ShortcutName, ShortcutStatus} from '../storage';
import {rememberUndo} from '../undo';
import {Mascot} from './Mascot';
import {Icon} from './Icon';

const GLOBALS = {
  chat: {label: '채팅 창 열기', hint: '다른 앱을 쓰면서 다루에게 일정을 물어보세요.', initial: 'Alt+Space'},
  today: {label: '오늘 할 일 보기', hint: '작은 창에서 오늘 일정을 보고 완료한 일을 체크하세요.', initial: 'Alt+Shift+Space'},
};
const symbols: Record<string, string> = {
  Command: '⌘', CommandOrControl: '⌘', Super: '⌘', Control: '⌃', Alt: '⌥', Shift: '⇧',
  Up: '↑', Down: '↓', Left: '←', Right: '→', Space: 'Space', Return: '↵',
};
const special: Record<string, string> = {
  Space: 'Space', Enter: 'Return', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Equal: '=', Minus: '-',
};
const modifiers = ['Meta', 'Alt', 'Control', 'Shift'];
function keyName(e: KeyboardEvent) {
  return letterOf(e.code) || special[e.code] || (/^F([1-9]|1\d|2[0-4])$/.test(e.code) ? e.code : '');
}
function combination(e: KeyboardEvent) {
  const key = keyName(e);
  if (!key) return '';
  const parts = [];
  if (e.metaKey) parts.push('Command');
  if (e.ctrlKey) parts.push('Control');
  if (e.altKey) parts.push('Alt');
  if (!parts.length && !(e.shiftKey && key === 'Space') && !/^F\d+$/.test(key)) return '';
  if (e.shiftKey) parts.push('Shift');
  return [...parts, key].join('+');
}

function KeyCaps({value}: {value: string}) {
  if (!value) return <span className="muted">없음</span>;
  return <span className="sc-caps">{value.split('+').map(k => <kbd key={k}>{symbols[k] ?? k}</kbd>)}</span>;
}

/** An example floating window over a sample document, with no access to personal records. */
function WindowPreview({name}: {name: ShortcutName}) {
  const [replay, setReplay] = useState(0);
  const chat = name === 'chat';
  return <button type="button" className={'sc-preview ' + name} aria-label={GLOBALS[name].label + ' 미리보기 재생'}
    onClick={() => setReplay(n => n + 1)} title="다시 보기">
    <span className="sc-document" aria-hidden="true"><i /><i /><i /><i /></span>
    <span key={replay} className="sc-window" aria-hidden="true">
      <strong>{chat && <Mascot size={14} />}{chat ? '다루' : '오늘 할 일'}<Icon name="close" size={9} /></strong>
      {chat ? <>
        <span className="sc-request">다음 회의 몇 시야?</span>
        <span className="sc-answer">오후 3시예요.</span>
        <span className="sc-input"><Icon name="mic" size={9} /><Icon name="send" size={9} /></span>
      </> : <>
        <span className="sc-example"><i><Icon name="check" size={8} /></i><span>자료 보내기</span></span>
        <span className="sc-example"><i />팀 회의</span>
        <span className="sc-example"><i />스터디</span>
      </>}
    </span>
    <span className="sc-replay"><Icon name="refresh" size={12} /></span>
  </button>;
}

type Recording = {kind: 'global'; name: ShortcutName} | {kind: 'local'; name: KeyAction};
type Feedback = {for: string; text: string; error?: boolean};
const RESTORE_EVENT = 'daru-shortcut-restore';
let restoring: ShortcutName | undefined;

// The settings tab might have been closed and reopened since the original edit.
async function restoreGlobal(name: ShortcutName, expected: string, previous: string) {
  const desktop = window.daru;
  if (!desktop || restoring) return false;
  restoring = name;
  window.dispatchEvent(new Event(RESTORE_EVENT));
  try {
    const live = await desktop.getShortcut(name);
    if (live.accelerator !== expected) return 'stale' as const;
    const restored = await desktop.setShortcut(name, previous);
    return restored.ok && restored.accelerator === previous;
  } catch { return false; }
  finally {
    restoring = undefined;
    window.dispatchEvent(new Event(RESTORE_EVENT));
  }
}

export function ShortcutSettings() {
  const desktop = window.daru;
  const keys = useKeys();
  const [binding, setBinding] = useState<Partial<Record<ShortcutName, ShortcutStatus>>>({});
  const [record, setRecord] = useState<Recording>();
  const [saving, setSaving] = useState<ShortcutName | undefined>(restoring);
  const [notice, setNotice] = useState<Feedback>();
  const trigger = useRef<HTMLButtonElement | null>(null);
  const busy = useRef(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const refresh = () => {
      setSaving(restoring);
      setNotice(undefined);
      if (!restoring) setRetry(n => n + 1);
    };
    const clearLocal = () => setNotice(previous => previous?.for === 'local' ? undefined : previous);
    window.addEventListener(RESTORE_EVENT, refresh);
    window.addEventListener(KEYS_CHANGED, clearLocal);
    return () => {
      window.removeEventListener(RESTORE_EVENT, refresh);
      window.removeEventListener(KEYS_CHANGED, clearLocal);
    };
  }, []);
  useEffect(() => {
    if (!desktop) return;
    let live = true;
    for (const name of ['chat', 'today'] as const) {
      void desktop.getShortcut(name).then(status => {
        if (live) setBinding(prev => ({...prev, [name]: status}));
      }).catch(() => {
        if (live) setNotice({for: 'load', error: true, text: '현재 단축키를 불러오지 못했어요.'});
      });
    }
    return () => { live = false; };
  }, [desktop, retry]);

  function begin(button: HTMLButtonElement, target: Recording) {
    setNotice(undefined);
    trigger.current = button;
    button.focus({preventScroll: true});
    setRecord(record?.kind === target.kind && record.name === target.name ? undefined : target);
  }

  async function apply(name: ShortcutName, value: string) {
    if (!desktop || busy.current || restoring) return;
    if (value === 'Command+Z' || value === 'Control+Z') {
      setNotice({for: name, error: true, text: '실행 취소에 쓰는 단축키예요. 다른 조합을 눌러 주세요.'});
      return;
    }
    busy.current = true;
    setSaving(name);
    setRecord(undefined);
    setNotice(undefined);
    try {
      const previous = binding[name]?.accelerator;
      const pending = desktop.setShortcut(name, value);
      if (previous !== undefined && previous !== value) {
        rememberUndo(() => restoreGlobal(name, value, previous),
          pending.then(status => status.ok && status.accelerator === value, () => false));
      }
      const status = await pending;
      setBinding(prev => ({...prev, [name]: status}));
      setNotice({for: name, error: !status.ok, text: status.ok
        ? value ? '새 단축키를 저장했어요.' : '단축키를 해제했어요.'
        : status.message});
    } catch {
      setNotice({for: name, error: true, text: '단축키를 저장하지 못했어요. 다시 시도해 주세요.'});
    } finally {
      busy.current = false;
      setSaving(undefined);
    }
  }

  function saveLocal(name: KeyAction, value: string) {
    const label = KEY_ACTIONS.find(a => a.id === name)!.label;
    try {
      const taken = setKey(name, value);
      const previous = taken ? KEY_ACTIONS.find(a => a.id === taken)?.label : undefined;
      const text = value ? '‘' + label + '’에 ' + value + ' 키를 지정했어요.' : '‘' + label + '’ 단축키를 해제했어요.';
      setNotice({for: 'local', text: text + (previous ? ' ‘' + previous + '’ 단축키는 해제됐어요.' : '')});
    } catch {
      setNotice({for: 'local', error: true, text: '단축키를 저장하지 못했어요. 다시 시도해 주세요.'});
    }
    setRecord(undefined);
  }

  useEffect(() => {
    if (!record) return;
    function cancel() { setRecord(undefined); setNotice(undefined); }
    function outside(e: Event) {
      if (!trigger.current?.contains(e.target as Node)) cancel();
    }
    const unsupported = () => setNotice(record.kind === 'global'
      ? {for: record.name, error: true, text: '⌘, ⌥, ⌃ 중 하나와 문자, 숫자 또는 Space를 함께 눌러 주세요.'}
      : {for: 'local', error: true, text: '영문자나 숫자 한 키만 눌러 주세요.'});
    const capture = (e: KeyboardEvent) => {
      if (e.key === 'Tab') { cancel(); return; }
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat || modifiers.includes(e.key)) return;
      if (e.key === 'Escape') { cancel(); return; }
      const clear = (e.key === 'Backspace' || e.key === 'Delete') && !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey);
      if (record.kind === 'global') {
        const value = combination(e);
        if (clear || value) void apply(record.name, value);
        else unsupported();
      } else {
        const letter = letterOf(e.code);
        if (clear) saveLocal(record.name, '');
        else if (letter && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) saveLocal(record.name, letter);
        else unsupported();
      }
    };
    const off = desktop?.onShortcutCaptured?.(value => {
      if (record.kind === 'global') void apply(record.name, value);
      else unsupported();
    });
    void desktop?.setShortcutCapture?.(true).catch(unsupported);
    window.addEventListener('keydown', capture, true);
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('blur', cancel);
    return () => {
      off?.();
      void desktop?.setShortcutCapture?.(false).catch(() => {});
      window.removeEventListener('keydown', capture, true);
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('blur', cancel);
    };
  }, [record, desktop]);

  function feedback(name: string) {
    if (notice?.for !== name) return null;
    return <p className={notice.error ? 'sc-message error-text' : 'sc-message'} role="status">{notice.text}</p>;
  }

  return <div className="sc-settings">
    <section aria-labelledby="set-global">
      <h3 id="set-global">다른 앱을 쓰는 중에도</h3>
      <p className="muted">다루를 실행해 두면 창을 닫아도 단축키로 열 수 있어요.</p>
      {notice?.for === 'load' && <div className="row">{feedback('load')}<button type="button" className="ghost small"
        onClick={() => { setNotice(undefined); setRetry(n => n + 1); }}>다시 불러오기</button></div>}
      <div className="sc-windows">{(['chat', 'today'] as const).map(name => {
        const {label, initial, hint} = GLOBALS[name];
        const status = binding[name];
        const active = record?.kind === 'global' && record.name === name;
        const value = status?.accelerator ?? (desktop ? '' : initial);
        return <div className="sc-card" key={name}>
          <WindowPreview name={name} />
          <div className="sc-content">
            <h4>{label}</h4><p className="muted">{hint}</p>
            <div className="sc-actions">
              <button type="button" className="sc-record" aria-label={label + ' 단축키 변경'} aria-pressed={active}
                onClick={e => begin(e.currentTarget, {kind: 'global', name})} disabled={!status || !!saving}>
                {active ? '새 조합을 누르세요' : saving === name ? '저장 중…' : desktop && !status ? '불러오는 중…' : <><KeyCaps value={value} />{desktop && <span>변경</span>}</>}
              </button>
              {status && value !== initial && <button className="sc-text" type="button" disabled={!!saving} aria-label={label + ' 기본값 복원'}
                onClick={() => void apply(name, initial)}>기본값</button>}
              {status && value && <button className="sc-text" type="button" disabled={!!saving} aria-label={label + ' 단축키 해제'}
                onClick={() => void apply(name, '')}>해제</button>}
            </div>
            {active && <p className="sc-help">⌘, ⌥, ⌃ 중 하나와 원하는 키를 함께 누르세요. Esc로 취소할 수 있어요.</p>}
            {feedback(name)}
            {status && !status.ok && notice?.for !== name && !active && <p className="sc-message error-text" role="status">{status.message}</p>}
          </div>
        </div>;
      })}</div>
      {!desktop && <p className="muted">다른 앱에서 쓸 단축키는 Mac 앱에서 변경할 수 있어요.</p>}
    </section>
    <section aria-labelledby="set-appkeys">
      <div className="sc-row"><h3 id="set-appkeys">일정 화면에서</h3>
        <button type="button" className="sc-text" onClick={() => {
          setRecord(undefined);
          try {
            resetKeys();
            setNotice({for: 'local', text: '일정 화면 단축키를 기본값으로 복원했어요.'});
          } catch { setNotice({for: 'local', text: '기본값을 저장하지 못했어요.', error: true}); }
        }}>기본값 복원</button>
      </div>
      <p className="muted">바꿀 키를 선택한 뒤 영문자나 숫자를 누르세요. 한글 입력 상태에서도 같은 키를 쓸 수 있어요.</p>
      <ul className="sc-local">{KEY_ACTIONS.map(a => {
        const active = record?.name === a.id && record.kind === 'local';
        return <li key={a.id}>
          <button className="sc-row" type="button" aria-pressed={active}
            aria-label={a.label + ' 단축키 ' + (keys[a.id] || '없음') + ', 바꾸기'}
            onClick={e => begin(e.currentTarget, {kind: 'local', name: a.id})}>
            <span>{a.label}</span>
            {active ? <span>키를 누르세요</span> : <KeyCaps value={keys[a.id]} />}
          </button>
        </li>;
      })}</ul>
      {record?.kind === 'local' && <p className="sc-help">Delete로 해제하고 Esc로 취소할 수 있어요. 이미 쓰는 키를 선택하면 이전 기능의 단축키가 해제돼요.</p>}
      {feedback('local')}
    </section>
    <section aria-labelledby="set-fixed">
      <h3 id="set-fixed">기본 조작</h3>
      <dl className="keys">
        <dt>⌘ Z / Ctrl Z</dt><dd>최근 변경 실행 취소</dd>
        <dt>⌘ K</dt><dd>다루와 대화 열기</dd>
        <dt>⌘ F</dt><dd>대화에서 메시지 찾기</dd>
        <dt>⌘ D</dt><dd>채팅에서 받아쓰기 시작 또는 종료</dd>
        <dt>⌘ ,</dt><dd>설정 열기</dd>
        <dt>← →</dt><dd>이전 기간 또는 다음 기간 보기</dd>
        <dt>⌥ ↑ ↓</dt><dd>일정 시작 시각을 15분씩 변경</dd>
        <dt>⌥ ⇧ ↑ ↓</dt><dd>일정 길이를 15분씩 변경</dd>
        <dt>⌥ ← →</dt><dd>일정 날짜를 하루씩 변경</dd>
        <dt>Esc</dt><dd>창 닫기 또는 입력 취소</dd>
      </dl>
    </section>
  </div>;
}
