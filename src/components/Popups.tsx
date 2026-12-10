import {AnnualIcon, BirthdayIcon} from './DaruObjects';
import React, {useEffect, useRef, useState} from 'react';
import {colorOf, endTime, koreanTime, longDate, nowMinutes, today, type Item} from '../domain';
import {loadPrefs, PREFS_KEY} from '../prefs';
import {plan} from '../rules';
import {playDone} from '../sound';
import {birthdaysNear, isBirthday} from '../birthdays';
import {hapticStep} from '../haptics';
import {profileStore} from '../storage';
import {useRecords, type SaveOptions} from '../useRecords';
import {useUndoKeys} from '../undo';
import {AgentChat} from './AgentChat';
import {routineMessage} from '../agent';
import {allChatEntries, pushChat} from '../chatStore';
import {hasSleepRecord, SLEEP_CHECK, dailyItems} from '../daily';
import {useProfile} from '../useProfile';
import {reminder} from '../reminders';
import {displayName} from '../profile';
import {Icon} from './Icon';

function usePopupRecords() {
  const {items, ref, ready, status, change, reload} = useRecords();
  useUndoKeys();
  async function save(next: Item[], options?: SaveOptions) {
    try { return await change(next, options).saved; }
    catch { return false; }
  }
  return {items, ref, ready, status, save, reload};
}

const hide = () => void window.daru?.hideWindow();

/** The chat on its own, opened by the global chat shortcut. */
export function ChatWindow() {
  const {items, ref, save, ready, status} = usePopupRecords();
  const [focus, setFocus] = useState(0);
  useEffect(() => window.daru?.onChatFocus(() => setFocus(n => n + 1)), []);
  // When the main window is closed, routines speak here.
  useEffect(() => {
    const desktop = window.daru;
    if (!desktop || !ready) return;
    const say = async (fired: {id: string; at: string}) => {
      const key = `${fired.id}@${fired.at}`;
      const profile = await profileStore.read();
      const r = profile.routines.find(x => x.id === fired.id);
      if (!r?.on || allChatEntries().some(e => e.routine === key)) return;
      const current = ref.current;
      if ((r.id === SLEEP_CHECK || r.action === 'upcoming') && !fired.at.startsWith(today() + ' ')) return;
      if (r.id === SLEEP_CHECK && hasSleepRecord(current)) return;
      if (r.action === 'upcoming' && !reminder(current)) return;
      const said = routineMessage(r, current);
      if (r.action === 'upcoming') said.text = displayName(profile.name) + said.text;
      pushChat({role: 'agent', by: '다루', proactive: true, routine: key, text: said.text, chips: said.chips});
    };
    void desktop.pendingRoutines().then(list => list.forEach(f => void say(f))).catch(() => {});
    return desktop.onRoutineFired(f => void say(f));
  }, [ready, ref]);
  if (status) return status;
  return <AgentChat variant="window" items={items} save={save} onClose={hide} focusSignal={focus} />;
}

/** Just today's list, opened by the global today shortcut. Clicking an item opens it in Daru. */
export function TodayWindow() {
  const [palette, setPalette] = useState(() => loadPrefs().palette);
  useEffect(() => {
    const refresh = (e: StorageEvent) => { if (e.key === PREFS_KEY || !e.key) setPalette(loadPrefs().palette); };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);
  const {items, ref, save, reload, status} = usePopupRecords();
  const [pulse, setPulse] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => window.daru?.onTodayFocus(() => { void reload(); setPalette(loadPrefs().palette); setPulse(n => n + 1); }), [reload]);
  useEffect(() => { listRef.current?.querySelector<HTMLElement>('button')?.focus({preventScroll: true}); }, [pulse, items.length > 0]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') hide(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const now = today();
  const clock = nowMinutes();
  const {profile} = useProfile();
  if (status) return status;
  const p = plan(birthdaysNear(dailyItems(items, profile, [now]), now), now, clock);
  const list = p.todays;

  async function toggle(x: Item) {
    const next = {...x, done: !x.done, updatedAt: new Date().toISOString()};
    const list = ref.current.some(y => y.id === x.id) ? ref.current.map(y => y.id === x.id ? next : y) : [...ref.current, next];
    if (await save(list) && next.done && ref.current.includes(next)) {
      hapticStep();
      playDone(loadPrefs().sound);
    }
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
            <li key={x.id} className={`today-row${x.done ? ' is-done' : ''}${live ? ' is-live' : ''}`} style={{'--i': i, '--c': colorOf(x, palette)} as React.CSSProperties}>
              {isBirthday(x) ? <AnnualIcon item={x} size={15} /> : x.kind !== 'note'
                ? <button type="button" className={`round-check${x.done ? ' is-on' : ''}`} aria-pressed={x.done} aria-label={`${x.title} ${x.done ? '완료 취소' : '완료'}`}
                    onClick={() => void toggle(x)}><Icon name="check" size={13} /></button>
                : <span className="today-dot" aria-hidden="true" />}
              <button type="button" className="today-title" onClick={() => void window.daru?.openMain(x.id)} aria-label={`${x.title} 다루에서 열기`}>
                <span>{x.title}</span>
                <small>{x.time ? `${koreanTime(x.time)}–${koreanTime(endTime(x)).replace(/^오[전후] /, '')}` : isBirthday(x) ? (/(?:생일|생신)$/.test(x.title.trim()) ? '오늘 생일' : '매년 챙기는 날') : '언제든'}{live ? ' · 지금' : ''}</small>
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
