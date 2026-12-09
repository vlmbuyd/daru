import React, {useRef, useState} from 'react';
import {colorOf, longDate, type CategoryColors, type Item} from '../domain';
import {Icon} from './Icon';

type Props = {
  date: string;
  items: Item[];
  palette: CategoryColors;
  busy: boolean;
  onAdd: (lines: string[]) => void;
  onToTask: (note: Item) => void;
  onRemove: (note: Item) => void;
  onOpen: (note: Item) => void;
  onAsk: () => void;
};

/**
 * Brain dump for one day: write whatever comes to mind, one line per thought.
 * Any line can become a task, or the agent can sort them all into the day.
 */
export function DayNotes({date, items, palette, busy, ...props}: Props) {
  const [text, setText] = useState('');
  const composing = useRef(false);
  const composedAt = useRef(0);
  const notes = items.filter(x => x.kind === 'note' && x.date === date)
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));

  function add() {
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    if (!lines.length || busy) return;
    props.onAdd(lines);
    setText('');
  }

  return (
    <aside className="day-notes" aria-label="브레인 덤프">
      <header>
        <div>
          <h2>브레인 덤프</h2>
          <p className="muted">{longDate(date)} · 떠오르는 대로 적어 두세요</p>
        </div>
        <button type="button" className="ghost small" disabled={!notes.length || busy} onClick={props.onAsk}
          title="메모를 할 일로 정리하고 빈 시간에 배치해요"><Icon name="spark" size={15} /><span>할 일로 정리</span></button>
      </header>
      <textarea aria-label="브레인 덤프 입력" value={text} rows={3} placeholder={'생각나는 걸 그냥 적어요. Enter로 한 줄씩 쌓여요.\n예) 발표 자료 다시 보기, 엄마한테 전화'}
        onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={() => { composing.current = false; composedAt.current = Date.now(); }}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing || composing.current || e.keyCode === 229) return;
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            if (Date.now() - composedAt.current >= 60) add();
          }
        }} />
      <ul className="notes">
        {notes.map(n => (
          <li key={n.id} className="note">
            <i style={{background: colorOf(n, palette)}} aria-hidden="true" />
            <button type="button" className="note-text" aria-label={`${n.title} 수정`} onClick={() => props.onOpen(n)}>{n.title}</button>
            <button type="button" className="icon-button" aria-label={`${n.title} 할 일로 바꾸기`} title="할 일로" disabled={busy} onClick={() => props.onToTask(n)}>
              <Icon name="check" size={15} />
            </button>
            <button type="button" className="icon-button" aria-label={`${n.title} 지우기`} title="지우기" disabled={busy} onClick={() => props.onRemove(n)}>
              <Icon name="close" size={14} />
            </button>
          </li>
        ))}
        {!notes.length && <li className="notes-empty muted">아직 메모가 없어요. 머릿속에 있는 걸 전부 꺼내 보세요.</li>}
      </ul>
    </aside>
  );
}
