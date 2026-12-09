import React, {useMemo, useState} from 'react';
import {addDays, categoryKey, categoryLabel, colorOf, today, type CategoryColors, type CategoryLabels, type Item} from '../domain';
import {backlog, byTime, urgency, urgencyLabel} from '../rules';
import type {PanelView} from '../prefs';
import type {Drag} from '../useDrag';
import {CategoryTag, Flags, dateLabel, toneStyle} from './cards';
import {Icon} from './Icon';
import {isBirthday, birthdaysNear} from '../birthdays';
import {PendingReview, type ReviewProps} from './PendingReview';

type Props = {
  review?: ReviewProps;
  items: Item[];
  palette: CategoryColors;
  categoryLabels: CategoryLabels;
  view: PanelView;
  category: string;
  busy: boolean;
  drag: Drag;
  onView: (view: PanelView) => void;
  onCategory: (category: string) => void;
  onClose: () => void;
  onOpen: (item: Item) => void;
  onToggleDone: (item: Item) => void;
  onToToday: (items: Item[]) => void;
  onAsk: (text: string) => void;
};

const VIEWS: [PanelView, string][] = [['today', '오늘'], ['backlog', '미완료'], ['upcoming', '다가올 일']];
const daysLate = (date: string, now: string) => Math.round((Date.parse(now) - Date.parse(date)) / 86400000);

/**
 * Work, not a database: what is left today, what slipped (ranked by urgency) and
 * what is coming. Categories filter by color.
 */
export function TaskPanel(props: Props) {
  const {palette, categoryLabels, view, category, busy, drag} = props;
  const [showDone, setShowDone] = useState(false);
  const now = today();
  const items = useMemo(() => birthdaysNear(props.items, now), [props.items, now]);
  const inCategory = (x: Item) => !category || categoryKey(x.category, palette) === category;

  // Lists depend only on the records and the day, not on drags or other screen state.
  const {late, todayAll, anytime, upcoming, scores} = useMemo(() => {
    const late = backlog(items, now);
    return {
      late,
      todayAll: items.filter(x => x.kind !== 'note' && x.date === now && (x.kind === 'task' || !x.time)),
      anytime: items.filter(x => x.kind === 'task' && !x.date && !x.done),
      upcoming: items.filter(x => x.kind !== 'note' && !x.done && x.date > now && x.date <= addDays(now, 14)).sort(byTime),
      scores: new Map(late.map(x => [x.id, urgency(x, now)])),
    };
  }, [items, now]);

  const pool = view === 'backlog' ? late : view === 'upcoming' ? upcoming : todayAll.filter(x => !x.done).sort(byTime);
  const pending = view === 'today' ? props.review?.rows ?? [] : [];
  const promoted = new Set(pending.map(row => row.item.id));
  const reviewRows = pending.filter(row => inCategory(row.item));
  const shown = pool.filter(x => !promoted.has(x.id) && inCategory(x));
  const doneToday = todayAll.filter(x => x.done && inCategory(x));
  const used = new Set([...late, ...todayAll, ...upcoming, ...anytime, ...pending.map(row => row.item)].map(x => categoryKey(x.category, palette)));
  const present = Object.keys(palette).filter(c => used.has(c) || c === category);

  function row(x: Item) {
    const score = scores.get(x.id) ?? urgency(x, now);
    const meta = view === 'backlog' ? `${daysLate(x.date, now)}일 지남` : view === 'upcoming' ? `${dateLabel(x.date)}${x.time ? ' ' + x.time : ''}` : isBirthday(x) ? '오늘 생일' : x.time || '언제든';
    return (
      <li key={x.id} className={`task${x.done ? ' is-done' : ''}${drag.view?.id === x.id ? ' is-drag-source' : ''}`} style={toneStyle(x, palette)}
        onPointerDown={e => { if (!isBirthday(x) && !(e.target as HTMLElement).closest('input,.task-act')) drag.begin(e, x, 'move', 'panel'); }}>
        {isBirthday(x) ? <Icon name="cake" size={15} /> : x.kind === 'task'
          ? <input type="checkbox" className="check" checked={x.done} disabled={busy} aria-label={`${x.title} 완료`} onChange={() => props.onToggleDone(x)} />
          : <span className="task-dot" style={{background: colorOf(x, palette)}} aria-hidden="true" />}
        <button type="button" className="task-title" aria-label={`${x.title} 수정`} onClick={() => props.onOpen(x)}>
          <span className="task-name">{x.title}</span>
          <span className="task-meta">
            {meta}<CategoryTag item={x} labels={categoryLabels} /><Flags item={x} />
            {view === 'backlog' && <span className={`urgency u-${urgencyLabel(score)}`}>{urgencyLabel(score)}</span>}
          </span>
        </button>
        {view === 'backlog' && (
          <button type="button" className="ghost small task-act" disabled={busy} aria-label={`${x.title} 오늘로`} onClick={() => props.onToToday([x])}>오늘로</button>
        )}
      </li>
    );
  }

  const empty = view === 'backlog' ? '기한이 지난 할 일이 없어요.' : view === 'upcoming' ? '2주 안에 잡힌 일이 없어요.' : '오늘 남은 일이 없어요.';

  return (
    <aside className="panel" aria-label="할 일 패널">
      <header className="panel-head">
        <h2>할 일</h2>
        <button type="button" className="icon-button" aria-label="할 일 접기" title="할 일 접기" onClick={props.onClose}>
          <Icon name="panel" />
        </button>
      </header>
      <div className="panel-tabs" role="tablist" aria-label="할 일 보기">
        {VIEWS.map(([v, label]) => {
          const count = v === 'backlog' ? late.length : v === 'upcoming' ? upcoming.length :
            new Set([...todayAll.filter(x => !x.done).map(x => x.id), ...(props.review?.rows ?? []).map(row => row.item.id)]).size;
          return (
            <button type="button" role="tab" key={v} aria-selected={view === v} onClick={() => props.onView(v)}>
              {label}{count > 0 && <span className={`count${v === 'backlog' ? ' is-late' : ''}`}>{count}</span>}
            </button>
          );
        })}
      </div>
      {(present.length > 1 || !!category) && (
        <div className="cat-filter" role="group" aria-label="분류">
          <button type="button" aria-pressed={!category} onClick={() => props.onCategory('')}>전체</button>
          {present.map(c => (
            <button type="button" key={c} aria-pressed={category === c} onClick={() => props.onCategory(category === c ? '' : c)}>
              <i style={{background: palette[c]}} aria-hidden="true" />{categoryLabel(c, categoryLabels)}
            </button>
          ))}
        </div>
      )}
      {view === 'backlog' && shown.length > 0 && (
        <div className="panel-hint">
          <p>중요도와 마감일, 지난 일수, 분류에 따라 정렬했어요.</p>
          <button type="button" className="ghost small" disabled={busy} onClick={() => props.onToToday(shown.slice(0, 3))}>급한 {Math.min(3, shown.length)}개 오늘로</button>
        </div>
      )}
      <div className="panel-list">
        {props.review && reviewRows.length > 0 && <PendingReview {...props.review} rows={reviewRows} />}
        <ul className="task-list">{shown.map(row)}</ul>
        {!shown.length && !reviewRows.length && (
          <div className="panel-empty">
            <p>{empty}</p>
            {view === 'today' && <button type="button" className="ghost small" onClick={() => props.onAsk('오늘 브리핑해 줘')}>오늘 브리핑 받기</button>}
          </div>
        )}
        {view === 'today' && anytime.filter(inCategory).length > 0 && (
          <section className="task-group">
            <h3>날짜 없는 할 일</h3>
            <ul className="task-list">{anytime.filter(inCategory).sort(byTime).map(row)}</ul>
          </section>
        )}
        {view === 'today' && doneToday.length > 0 && (
          <section className="task-group done-group">
            <button type="button" className="done-toggle" aria-expanded={showDone} onClick={() => setShowDone(x => !x)}>
              오늘 끝낸 일 {doneToday.length}개
            </button>
            {showDone && <ul className="task-list">{doneToday.map(row)}</ul>}
          </section>
        )}
      </div>
    </aside>
  );
}
