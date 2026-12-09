import React, {useCallback, useEffect, useRef, useState} from 'react';
import {colorOf, endTime, koreanTime, longDate, nowMinutes, today, type Item} from '../domain';
import {loadPrefs} from '../prefs';
import {plan} from '../rules';
import {playDone} from '../sound';
import {storage} from '../storage';
import {AgentChat} from './AgentChat';
import {routineMessage} from '../agent';
import {loadChat, pushChat} from '../chatStore';
import {profileStore} from '../storage';
import {Icon} from './Icon';

/** Records for a small window: read once, refreshed when another window or MCP saves. */
function useRecords() {
  const [items, setItems] = useState<Item[]>([]);
  const ref = useRef(items);
  const reload = useCallback(() => storage.read().then(x => { ref.current = x; setItems(x); }).catch(() => {}), []);
  useEffect(() => {
    void reload();
    return window.daru?.onRecordsChanged(() => void reload());
  }, [reload]);
  const save = useCallback(async (next: Item[]) => {
    try {
      await storage.write(next);
      ref.current = next;
      setItems(next);
      return true;
    } catch {
      await reload();
      return false;
    }
  }, [reload]);
  return {items, ref, save, reload};
}

const hide = () => void window.daru?.hideWindow();

/** The chat on its own, opened by the global chat shortcut. */
export function ChatWindow() {
  const {items, ref, save} = useRecords();
  const [focus, setFocus] = useState(0);
  useEffect(() => window.daru?.onChatFocus(() => setFocus(n => n + 1)), []);
  // When the main window is closed, routines speak here.
  useEffect(() => {
    const desktop = window.daru;
    if (!desktop) return;
    const say = async (fired: {id: string; at: string}) => {
      const key = `${fired.id}@${fired.at}`;
      const r = (await profileStore.read()).routines.find(x => x.id === fired.id);
      if (!r || loadChat().some(e => e.routine === key)) return;
      const said = routineMessage(r, ref.current);
      pushChat({role: 'agent', by: '다루', proactive: true, routine: key, text: said.text, chips: said.chips});
    };
    void desktop.pendingRoutines().then(list => list.forEach(f => void say(f))).catch(() => {});
    return desktop.onRoutineFired(f => void say(f));
  }, []);
  return <AgentChat variant="window" items={items} save={save} onClose={hide} focusSignal={focus} />;
}

/** Just today's list, opened by the global today shortcut. Clicking an item opens it in Daru. */
export function TodayWindow() {
  const {items, ref, save, reload} = useRecords();
  const [pulse, setPulse] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => window.daru?.onTodayFocus(() => { void reload(); setPulse(n => n + 1); }), [reload]);
  useEffect(() => { listRef.current?.querySelector<HTMLElement>('button')?.focus({preventScroll: true}); }, [pulse, items.length > 0]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') hide(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const now = today();
  const clock = nowMinutes();
  const p = plan(items, now, clock);
  const list = p.todays;

  async function toggle(x: Item) {
    const next = {...x, done: !x.done, updatedAt: new Date().toISOString()};
    if (await save(ref.current.map(y => y.id === x.id ? next : y)) && next.done) playDone(loadPrefs().sound);
  }

  return (
    <section className="today-pop" aria-label="오늘 할 일" key={pulse}>
      <header>
        <div>
          <h1>오늘 할 일이에요</h1>
          <p className="muted">{longDate(now)} · {p.open.length ? `남은 일 ${p.open.length}개` : list.length ? '모두 끝냈어요' : '비어 있어요'}</p>
        </div>
        <button type="button" className="icon-button" aria-label="닫기" onClick={hide}><Icon name="close" size={16} /></button>
      </header>
      <ul className="today-list" ref={listRef}>
        {list.map((x, i) => {
          const live = p.current?.id === x.id;
          return (
            <li key={x.id} className={`today-row${x.done ? ' is-done' : ''}${live ? ' is-live' : ''}`} style={{'--i': i, '--c': colorOf(x)} as React.CSSProperties}>
              {x.kind === 'task'
                ? <button type="button" className={`round-check${x.done ? ' is-on' : ''}`} aria-pressed={x.done} aria-label={`${x.title} ${x.done ? '완료 취소' : '완료'}`}
                    onClick={() => void toggle(x)}><Icon name="check" size={13} /></button>
                : <span className="today-dot" aria-hidden="true" />}
              <button type="button" className="today-title" onClick={() => void window.daru?.openMain(x.id)} aria-label={`${x.title} 다루에서 열기`}>
                <span>{x.title}</span>
                <small>{x.time ? `${koreanTime(x.time)}–${koreanTime(endTime(x)).replace(/^오[전후] /, '')}` : '언제든'}{live ? ' · 지금' : ''}</small>
              </button>
            </li>
          );
        })}
        {!list.length && <li className="today-empty muted">오늘은 잡힌 일이 없어요.</li>}
      </ul>
      {p.backlog.length > 0 && (
        <button type="button" className="today-backlog" onClick={() => void window.daru?.openMain()}>
          못 끝낸 일 {p.backlog.length}개 · 가장 급한 일 ‘{p.backlog[0].title}’
        </button>
      )}
      <footer>
        <button type="button" className="ghost small" onClick={() => void window.daru?.openChat()}><Icon name="chat" size={15} /><span>다루에게 말하기</span></button>
        <button type="button" className="primary small" onClick={() => void window.daru?.openMain()}>다루 열기</button>
      </footer>
    </section>
  );
}
