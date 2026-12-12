import {PlopRipple, usePlopRipple} from './PlopRipple';
import {useImeEnter} from '../useImeEnter';
import React, {useRef, useState} from 'react';
import {colorOf, longDate, type CategoryColors, type Item} from '../domain';
import {Icon} from './Icon';
import {Mascot} from './Mascot';

type Props = {
  date: string;
  items: Item[];
  palette: CategoryColors;
  busy: boolean;
  onAdd: (lines: string[]) => Promise<boolean> | void;
  onToTask: (note: Item) => void;
  onRemove: (note: Item) => void;
  onOpen: (note: Item) => void;
  onAsk: () => void;
};

/**
 * Brain dump for one day: type a thought, press Enter, it's saved; the next
 * line is ready right away. Pasting several lines saves each one. When the list
 * has something in it, 플롭 can turn the whole lot into tasks placed in free time.
 */
export function DayNotes({date, items, palette, busy, ...props}: Props) {
  const [text, setText] = useState('');
  const [fresh, setFresh] = useState<string[]>([]);
  const [error, setError] = useState('');
  const enter = useImeEnter(() => add([text]));
  const notes = items.filter(x => x.kind === 'note' && x.date === date)
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));

  const ripple = usePlopRipple();
  const saving = useRef(false);
  async function add(raw: string[]) {
    const lines = raw.flatMap(t => t.split('\n')).map(l => l.trim()).filter(Boolean);
    if (!lines.length || busy || saving.current) return;
    saving.current = true;
    setError('');
    try {
      if (await props.onAdd(lines) === false) { setError('저장하지 못했어요. 다시 시도해 주세요.'); return; }
      setFresh(lines); ripple.play();
      setText(current => current === text ? '' : current);
    } catch { setError('저장하지 못했어요. 다시 시도해 주세요.'); }
    finally { saving.current = false; }
  }

  return (
    <aside className="day-notes" aria-label="하루 메모">
      <header>
        <h2>하루 메모</h2>
        <p className="muted">{longDate(date)}</p>
      </header>
      <label className="dn-input plop-drop"><PlopRipple signal={ripple.signal}/>
        <Icon name="plus" size={15} />
        <input aria-label="하루 메모 입력" value={text} placeholder="생각나는 일을 툭 던져두세요" autoComplete="off"
          onCompositionStart={enter.onCompositionStart} onCompositionEnd={enter.onCompositionEnd}
          onChange={e => setText(e.target.value)} onKeyDown={enter.onKeyDown}
          onPaste={e => {
            const pasted = e.clipboardData.getData('text');
            if (!pasted.includes('\n')) return;
            e.preventDefault();
            add([text + pasted]);
          }} />
      </label>
      {error && <p role="alert">{error}</p>}
      <ul className="notes">
        {notes.map(n => (
          <li key={n.id} className={`note${fresh.includes(n.title) ? ' is-fresh' : ''}`}>
            <i style={{background: colorOf(n, palette)}} aria-hidden="true" />
            <button type="button" className="note-text" aria-label={`${n.title} 수정`} onClick={() => props.onOpen(n)}>{n.title}</button>
            <button type="button" className="icon-button" aria-label={`${n.title} 할 일로 바꾸기`} title="이것만 할 일로" disabled={busy} onClick={() => props.onToTask(n)}>
              <Icon name="check" size={15} />
            </button>
            <button type="button" className="icon-button" aria-label={`${n.title} 지우기`} title="지우기" disabled={busy} onClick={() => props.onRemove(n)}>
              <Icon name="close" size={14} />
            </button>
          </li>
        ))}
        {!notes.length && <li className="notes-empty muted">할 일, 떠오른 생각, 잊으면 안 될 것까지<br />한 줄씩 던져 두세요.</li>}
      </ul>
      <button type="button" className="dn-sort" disabled={!notes.length || busy} onClick={props.onAsk}>
        <Mascot size={26} mood={notes.length ? 'happy' : 'idle'} />
        <span>
          <strong>{notes.length ? `플롭에게 ${notes.length}개 정리 맡기기` : '플롭에게 정리 맡기기'}</strong>
          <small>할 일로 바꿔 빈 시간에 넣어 드려요</small>
        </span>
        <Icon name="spark" size={15} />
      </button>
    </aside>
  );
}
