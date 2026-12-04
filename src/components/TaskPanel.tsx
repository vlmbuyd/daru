import React, {useState} from 'react';
import {matches, taskFilters, type CategoryColors, type Item, type TaskFilter} from '../domain';
import type {GroupBy} from '../prefs';
import type {Drag} from '../useDrag';
import {CategoryTag, Flags, dateLabel, toneStyle} from './cards';
import {Icon} from './Icon';

type Props = {
  items: Item[];
  palette: CategoryColors;
  filter: TaskFilter;
  groupBy: GroupBy;
  busy: boolean;
  drag: Drag;
  onFilter: (filter: TaskFilter) => void;
  onGroup: (group: GroupBy) => void;
  onClose: () => void;
  onOpen: (item: Item) => void;
  onToggleDone: (item: Item) => void;
  onCompose: () => void;
};

const tagsOf = (x: Item) => x.tags.split(',').map(s => s.trim()).filter(Boolean);

function groupKeys(x: Item, by: GroupBy) {
  if (by === '우선순위') return [x.priority === '높음' ? '중요' : '보통'];
  if (by === '태그') return tagsOf(x).length ? tagsOf(x) : ['태그 없음'];
  return [x.list || '받은함'];
}

const order = (a: Item, b: Item) =>
  (a.date || '9999').localeCompare(b.date || '9999') || (a.time || '99').localeCompare(b.time || '99') || a.title.localeCompare(b.title);

/** Tasks and notes. Events live on the calendar. */
export function TaskPanel(props: Props) {
  const {items, palette, filter, groupBy, busy, drag} = props;
  const [showDone, setShowDone] = useState(false);
  const pool = items.filter(x => x.kind !== 'event' && matches(x, filter));
  const open = pool.filter(x => !x.done).sort(order);
  const done = pool.filter(x => x.done).sort(order);
  const groups = [...new Set(open.flatMap(x => groupKeys(x, groupBy)))]
    .sort((a, b) => groupBy === '우선순위' ? (a === '중요' ? -1 : 1) : a.localeCompare(b));
  const showHeadings = groups.length > 1 || (groups.length === 1 && !['받은함', '보통', '태그 없음'].includes(groups[0]));

  function row(x: Item) {
    const meta = [dateLabel(x.date), x.time].filter(Boolean).join(' ');
    return (
      <li key={x.id} className={`task${x.done ? ' is-done' : ''}${drag.view?.id === x.id ? ' is-drag-source' : ''}`} style={toneStyle(x, palette)}
        onPointerDown={e => { if (!(e.target as HTMLElement).closest('input')) drag.begin(e, x, 'move', 'panel'); }}>
        <input type="checkbox" checked={x.done} disabled={busy} aria-label={`${x.title} 완료`} onChange={() => props.onToggleDone(x)} />
        <button type="button" className="task-title" aria-label={`${x.title} 수정`} onClick={() => props.onOpen(x)}>
          <span className="task-name">{x.title}</span>
          <span className="task-meta">
            {x.kind === 'note' ? '메모' : meta}<CategoryTag item={x} /><Flags item={x} />
          </span>
        </button>
      </li>
    );
  }

  return (
    <aside className="panel" aria-label="할 일 패널">
      <header className="panel-head">
        <h2>할 일 <span className="count">{open.length}</span></h2>
        <label className="sr-only" htmlFor="panel-group">묶음</label>
        <select id="panel-group" className="compact" value={groupBy} onChange={e => props.onGroup(e.target.value as GroupBy)}>
          <option value="목록">목록별</option>
          <option value="태그">태그별</option>
          <option value="우선순위">중요도별</option>
        </select>
        <button type="button" className="icon-button" aria-label="할 일 접기" title="할 일 접기" onClick={props.onClose}>
          <Icon name="panel" />
        </button>
      </header>
      <div className="filters" role="group" aria-label="기간">
        {taskFilters.map(f => (
          <button type="button" key={f} aria-pressed={filter === f} onClick={() => props.onFilter(f)}>{f}</button>
        ))}
      </div>
      <div className="panel-list">
        {groups.map(g => (
          <section key={g} className="task-group" aria-label={g}>
            {showHeadings && <h3>{g}</h3>}
            <ul>{open.filter(x => groupKeys(x, groupBy).includes(g)).map(row)}</ul>
          </section>
        ))}
        {!open.length && (
          <div className="panel-empty">
            <p>{filter === '전체' ? '할 일이 없어요.' : `${filter}에 해당하는 할 일이 없어요.`}</p>
            <button type="button" className="ghost small" onClick={props.onCompose}>바로 입력</button>
          </div>
        )}
        {done.length > 0 && (
          <section className="task-group done-group">
            <button type="button" className="done-toggle" aria-expanded={showDone} onClick={() => setShowDone(x => !x)}>
              완료 {done.length}개
            </button>
            {showDone && <ul>{done.map(row)}</ul>}
          </section>
        )}
      </div>
    </aside>
  );
}
