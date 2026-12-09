import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {AMBIGUOUS_HALF, koreanTime, type Item} from '../domain';
import {applyDrafts, openIssues, type Draft} from '../commands';
import {describeDraft} from '../modelActions';
import {briefingText, moveBacklog, organizeAll, runAgent, undoChanges} from '../agent';
import {resolveChoice, setChoice, useChoice, useModelOptions} from '../modelChoice';
import {ModelPicker} from './ModelPicker';
import {Mascot} from './Mascot';
import {useDictation} from '../useDictation';
import {clearChat, pushChat, updateChat, useChat, type ChatEntry, type Chip} from '../chatStore';
import {Icon} from './Icon';
import {addMemory} from '../profile';
import {useProfile} from '../useProfile';

type Props = {
  variant: 'panel' | 'window';
  items: Item[];
  /** Saves the whole list; returns false when it could not. */
  save: (next: Item[]) => Promise<boolean>;
  onClose: () => void;
  /** Changing it focuses the input. */
  focusSignal?: number;
  /** Text to send right away (from a button elsewhere), with a counter so the same text can repeat. */
  request?: {text: string; n: number};
  style?: React.CSSProperties;
  onHeaderPointerDown?: (e: React.PointerEvent) => void;
  children?: React.ReactNode;
};

const STARTERS = ['오늘 브리핑해 줘', '못 끝낸 일 오늘로 옮겨 줘', '내일 일정 알려줘', '기억해: 나는 오전에 집중이 잘 돼'];

/**
 * The agent: briefs, plans and changes records directly (with undo). Shared by the
 * draggable panel in the main window and the small window a global shortcut opens.
 */
export function AgentChat(props: Props) {
  const {variant, items, save} = props;
  const log = useChat();
  const {groups, loaded} = useModelOptions();
  const {ref: profileRef, save: saveProfile} = useProfile();
  const choice = useChoice();
  const [text, setText] = useState('');
  const [thinking, setThinking] = useState(false);
  const [review, setReview] = useState<{drafts: Draft[]; input: string} | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const composing = useRef(false);
  /** Enter pressed while Hangul was still composing: send once the composition ends. */
  const sendAfterCompose = useRef(false);
  const lastSent = useRef({text: '', at: 0});
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // The saved choice is never overwritten while the model list loads; it stays until the person picks another.
  const current = resolveChoice(choice, groups, loaded);
  const dictation = useDictation({
    getText: () => inputRef.current?.value ?? text,
    setText: value => { setText(value); requestAnimationFrame(() => { const el = inputRef.current; if (el) { el.selectionStart = el.selectionEnd = el.value.length; el.scrollTop = el.scrollHeight; } }); },
    onSend: value => void send(value),
  });

  useEffect(() => { inputRef.current?.focus({preventScroll: true}); }, [props.focusSignal]);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [log.length, thinking, review]);

  async function finish(reply: Awaited<ReturnType<typeof runAgent>>, input: string) {
    let changes = reply.changes, undo = reply.undo, error = reply.error, text = reply.text;
    if (reply.next) {
      if (!(await save(reply.next))) { changes = undefined; undo = undefined; error = true; text += '\n\n저장하지 못했어요. 잠시 후 다시 시도해 주세요.'; }
    }
    pushChat({role: 'agent', text, by: reply.by, changes, undo, chips: reply.chips, error});
    if (reply.review) setReview({drafts: reply.review, input});
    if (reply.remember) void saveProfile(p => addMemory(p, reply.remember!));
  }

  async function send(raw = inputRef.current?.value ?? text) {
    const input = raw.trim();
    sendAfterCompose.current = false;
    // One message per Enter, even when an IME repeats the key right after composing.
    if (!input || thinking || (input === lastSent.current.text && Date.now() - lastSent.current.at < 400)) return;
    lastSent.current = {text: input, at: Date.now()};
    setText('');
    setReview(null);
    const history = log;
    pushChat({role: 'user', text: input});
    setThinking(true);
    try {
      await finish(await runAgent(input, itemsRef.current, current, history, current.provider === 'local' ? '다루' : current.label, profileRef.current), input);
    } finally {
      setThinking(false);
      inputRef.current?.focus({preventScroll: true});
    }
  }

  useEffect(() => { if (props.request?.text) void send(props.request.text); }, [props.request?.n]);

  async function chip(entry: ChatEntry, c: Chip) {
    if (c.prompt) return send(c.prompt);
    if (c.action === 'brief') { pushChat({role: 'agent', by: '다루', ...briefingText(itemsRef.current)}); return; }
    if (c.action === 'move-backlog') {
      const {next, moved, previous} = moveBacklog(itemsRef.current);
      if (!moved.length) { pushChat({role: 'agent', by: '다루', text: '옮길 미완료 할 일이 없어요.'}); return; }
      if (await save(next)) pushChat({role: 'agent', by: '다루', text: `급한 순서로 ${moved.length}개를 오늘로 옮겼어요.`,
        changes: moved.map(x => `‘${x.title}’ → 오늘${x.time ? ' ' + koreanTime(x.time) : ''}`), undo: {previous, added: []}});
    }
    if (c.action === 'organize') {
      const sorted = organizeAll(itemsRef.current);
      if (sorted && await save(sorted.next)) pushChat({role: 'agent', by: '다루', text: `${sorted.previous.length}개를 분류했어요.`, changes: sorted.lines, undo: {previous: sorted.previous, added: []}});
    }
    void entry;
  }

  async function undo(entry: ChatEntry) {
    if (!entry.undo || entry.undone) return;
    if (await save(undoChanges(itemsRef.current, entry.undo))) updateChat(entry.id, {undone: true});
  }

  async function saveReview() {
    if (!review) return;
    try {
      const next = applyDrafts(itemsRef.current, review.drafts);
      if (!(await save(next))) return;
      pushChat({role: 'agent', by: '다루', text: `${review.drafts.length}개 저장했어요.`, changes: review.drafts.map(describeDraft),
        undo: {previous: review.drafts.filter(d => d.before).map(d => d.before!), added: review.drafts.filter(d => !d.before).map(d => d.item.id)}});
      setReview(null);
    } catch (e) {
      pushChat({role: 'agent', by: '다루', text: (e as Error).message, error: true});
    }
  }

  const plainEnter = (e: React.KeyboardEvent) => e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey;

  /**
   * One Enter sends, also right after typing Hangul. While a syllable is composing,
   * the Enter that finishes it is remembered and the message goes out when the
   * composition ends; the echo Enter some IMEs send right after is ignored.
   */
  function keyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyD' && dictation.available) { e.preventDefault(); dictation.toggle(); return; }
    if (e.nativeEvent.isComposing || composing.current || e.keyCode === 229) {
      if (plainEnter(e)) sendAfterCompose.current = true;
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (dictation.state !== 'off') dictation.cancel();
      else if (review) setReview(null);
      else props.onClose();
      return;
    }
    if (plainEnter(e)) {
      e.preventDefault();
      if (dictation.state === 'listening') { dictation.stop(true); return; }
      void send();
    }
  }

  function compositionEnd() {
    composing.current = false;
    if (!sendAfterCompose.current) return;
    // Let the committed syllable reach the textarea first; send() clears the flag.
    window.setTimeout(() => { if (sendAfterCompose.current) void send(); }, 0);
  }

  const issues = review?.drafts.map(d => openIssues(d, items, review.drafts)) ?? [];
  const setDraft = (key: string, patch: Partial<Draft>) =>
    setReview(r => r && {...r, drafts: r.drafts.map(d => d.key === key ? {...d, ...patch} : d)});

  return (
    <section className={`agent agent-${variant}`} aria-label="다루 채팅" style={props.style}
      onKeyDown={e => {
        if (e.key !== 'Escape' || e.defaultPrevented || e.target === inputRef.current) return;
        e.preventDefault();
        if (dictation.state !== 'off') dictation.cancel(); else props.onClose();
      }}>
      <header className="agent-head" onPointerDown={props.onHeaderPointerDown}>
        <span className="agent-avatar" aria-hidden="true"><Mascot size={30} mood={dictation.state === 'listening' ? 'listening' : thinking ? 'thinking' : 'idle'} /></span>
        <div className="agent-who">
          <strong>다루</strong>
          <ModelPicker groups={groups} value={current} onChange={setChoice} compact />
        </div>
        <button type="button" className="icon-button" aria-label="새 대화" title="새 대화" disabled={!log.length || thinking}
          onClick={() => { clearChat(); setReview(null); }}><Icon name="refresh" size={16} /></button>
        <button type="button" className="icon-button" aria-label="채팅 닫기" title="닫기 (Esc)" onClick={props.onClose}><Icon name="close" size={16} /></button>
      </header>

      <ol className="agent-log" ref={listRef} aria-live="polite">
        {!log.length && (
          <li className="agent-empty">
            <Mascot size={64} mood="happy" className="agent-empty-mascot" />
            <p>무엇이든 말해 주세요. 일정을 추가하고, 옮기고, 끝내고, 브리핑해 드릴게요.</p>
            <div className="agent-chips">{STARTERS.map(s => <button type="button" key={s} onClick={() => void send(s)}>{s}</button>)}</div>
          </li>
        )}
        {log.map(entry => (
          <li key={entry.id} className={`msg msg-${entry.role}${entry.error ? ' is-error' : ''}${entry.proactive ? ' is-proactive' : ''}`}>
            {entry.role === 'agent' && entry.by && entry.by !== '다루' && <span className="msg-by">{entry.by}</span>}
            <p className="msg-text">{entry.text}</p>
            {entry.changes && entry.changes.length > 0 && (
              <div className={`msg-changes${entry.undone ? ' is-undone' : ''}`}>
                <ul>{entry.changes.map((c, i) => <li key={i}>{c}</li>)}</ul>
                {entry.undo && (entry.undone
                  ? <span className="muted">되돌렸어요</span>
                  : <button type="button" className="link" onClick={() => void undo(entry)}>되돌리기</button>)}
              </div>
            )}
            {entry.chips && entry.chips.length > 0 && (
              <div className="agent-chips">{entry.chips.map(c => <button type="button" key={c.label} onClick={() => void chip(entry, c)}>{c.label}</button>)}</div>
            )}
          </li>
        ))}
        {thinking && <li className="msg msg-agent is-thinking" aria-label="답을 준비하는 중"><Mascot size={22} mood="thinking" /><span /><span /><span /></li>}
        {review && (
          <li className="msg msg-agent agent-review" aria-label="저장 전 확인">
            <ul>
              {review.drafts.map((d, i) => (
                <li key={d.key}>
                  <p className="draft-desc">{d.before ? describeDraft(d) : d.item.title}</p>
                  <div className="draft-when">
                    <input type="date" aria-label={`${i + 1}번째 날짜`} value={d.item.date}
                      onChange={e => setDraft(d.key, {item: {...d.item, date: e.target.value}})} />
                    {d.timeChoices?.length ? (
                      <span className="choices" role="group" aria-label={`${i + 1}번째 시간 고르기`}>
                        {d.timeChoices.map(t => (
                          <button type="button" key={t} onClick={() => setDraft(d.key, {timeChoices: undefined, warnings: d.warnings.filter(w => w !== AMBIGUOUS_HALF), item: {...d.item, time: t}})}>
                            {koreanTime(t)}
                          </button>
                        ))}
                      </span>
                    ) : (
                      <input type="time" step={900} aria-label={`${i + 1}번째 시간`} value={d.item.time} disabled={!d.item.date}
                        onChange={e => setDraft(d.key, {item: {...d.item, time: e.target.value}})} />
                    )}
                  </div>
                  {[...issues[i].blocking, ...issues[i].notes, ...d.warnings.filter(w => w !== AMBIGUOUS_HALF)]
                    .filter((w, j, all) => all.indexOf(w) === j).map(w => <p key={w} className="draft-warn">{w}</p>)}
                </li>
              ))}
            </ul>
            <footer>
              <button type="button" className="ghost small" onClick={() => setReview(null)}>취소</button>
              <button type="button" className="primary small" disabled={issues.some(x => x.blocking.length)} onClick={() => void saveReview()}>
                {review.drafts.length}개 저장
              </button>
            </footer>
          </li>
        )}
      </ol>

      {dictation.state !== 'off' && (
        <div className={`dictation-bar is-${dictation.state}`} role="status">
          <span className="dictation-wave" aria-hidden="true">{[0, 1, 2, 3, 4].map(i => <i key={i} style={{'--lv': dictation.level, '--i': i} as React.CSSProperties} />)}</span>
          <span>{dictation.state === 'starting' ? '마이크를 켜는 중…' : dictation.state === 'polishing' ? `${dictation.polisher ?? 'ChatGPT'}로 다듬는 중…` : '듣고 있어요 · Enter 보내기 · Esc 취소'}</span>
        </div>
      )}
      {dictation.error && dictation.state === 'off' && <p className="dictation-error" role="alert">{dictation.error}</p>}
      <form className={`agent-form${dictation.state === 'listening' ? ' is-listening' : ''}`} onSubmit={e => { e.preventDefault(); if (dictation.state === 'listening') dictation.stop(true); else void send(); }}>
        <label className="sr-only" htmlFor={`agent-input-${variant}`}>다루에게 말하기</label>
        <textarea id={`agent-input-${variant}`} ref={inputRef} rows={Math.min(5, Math.max(1, text.split('\n').length))} value={text}
          placeholder={current.provider === 'local' ? '예) 내일 오후 3시 스터디 · 오늘 브리핑' : `${current.label}에게 시켜 보세요`}
          spellCheck={false} autoComplete="off"
          readOnly={dictation.state === 'listening' || dictation.state === 'polishing'}
          onCompositionStart={() => { composing.current = true; }}
          onCompositionEnd={compositionEnd}
          onChange={e => setText(e.target.value)} onKeyDown={keyDown} />
        {dictation.available && (
          <button type="button" className={`mic${dictation.state !== 'off' ? ' is-on' : ''}`} aria-pressed={dictation.state !== 'off'}
            aria-label={dictation.state === 'off' ? '받아쓰기 시작' : '받아쓰기 끝내기'} title="받아쓰기 (⌘D)"
            disabled={thinking || dictation.state === 'polishing' || dictation.state === 'starting'} onClick={() => dictation.toggle()}>
            <Icon name="mic" size={16} />
          </button>
        )}
        <button type="submit" className="primary send" aria-label="보내기" disabled={!text.trim() || thinking || dictation.state === 'polishing'}><Icon name="send" size={16} /></button>
      </form>
      {props.children}
    </section>
  );
}

// ---------------------------------------------------------------------------
// The draggable, resizable panel inside the main window
// ---------------------------------------------------------------------------

type Box = {right: number; bottom: number; width: number; height: number};
const BOX_KEY = 'daru.chat.panel';
const defaultBox: Box = {right: 16, bottom: 16, width: 380, height: 540};

function loadBox(): Box {
  try {
    const v = JSON.parse(localStorage.getItem(BOX_KEY) || '{}');
    if ([v.right, v.bottom, v.width, v.height].every(Number.isFinite)) return v;
  } catch {}
  return defaultBox;
}

export function ChatPanel(props: Omit<Props, 'variant' | 'style' | 'onHeaderPointerDown' | 'children'>) {
  const [box, setBox] = useState<Box>(loadBox);
  const boxRef = useRef(box);
  boxRef.current = box;

  const clamp = (b: Box): Box => {
    const vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
    const width = Math.min(Math.max(300, b.width), vw - 24), height = Math.min(Math.max(320, b.height), vh - 24);
    return {width, height, right: Math.min(Math.max(8, b.right), vw - width - 8), bottom: Math.min(Math.max(8, b.bottom), vh - height - 8)};
  };

  function track(e: React.PointerEvent, apply: (start: Box, dx: number, dy: number) => Box) {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = boxRef.current, x = e.clientX, y = e.clientY;
    // Move the panel directly while dragging; React only hears about the final box.
    const el = (e.currentTarget as HTMLElement).closest<HTMLElement>('.agent-panel');
    let latest = start, frame = 0;
    el?.classList.add('is-moving');
    const move = (m: PointerEvent) => {
      latest = clamp(apply(start, m.clientX - x, m.clientY - y));
      if (frame || !el) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        Object.assign(el.style, {right: `${latest.right}px`, bottom: `${latest.bottom}px`, width: `${latest.width}px`, height: `${latest.height}px`});
      });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (frame) cancelAnimationFrame(frame);
      el?.classList.remove('is-moving');
      boxRef.current = latest;
      setBox(latest);
      try { localStorage.setItem(BOX_KEY, JSON.stringify(latest)); } catch {}
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  return (
    <AgentChat {...props} variant="panel" style={{right: box.right, bottom: box.bottom, width: box.width, height: box.height}}
      onHeaderPointerDown={e => {
        if ((e.target as HTMLElement).closest('button,select,input')) return;
        track(e, (s, dx, dy) => ({...s, right: s.right - dx, bottom: s.bottom - dy}));
      }}>
      <span className="agent-resize" aria-hidden="true" title="크기 조절"
        onPointerDown={e => track(e, (s, dx, dy) => ({...s, width: s.width - dx, height: s.height - dy}))} />
    </AgentChat>
  );
}
