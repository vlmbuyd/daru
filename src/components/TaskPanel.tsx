import {Accordion} from './Accordion';
import {canArrange} from '../listOrder';
import {PlopRipple, usePlopRipple} from './PlopRipple';
import {CategoryIcon} from './CategoryIcon';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {addDays, endTime, categoryKey, categoryLabel, colorOf, daysBetween, deadlineTime, isDue, nowMinutes, shortDate, today, weekdayName, type CategoryColors, type CategoryLabels, type Item} from '../domain';
import {byTime} from '../rules';
import {isPanelTask, routineIcon} from '../daily';
import type {PanelView} from '../prefs';
import type {Profile} from '../profile';
import {suggestReview, unfinished, type Revision, type Suggestion, type Decision} from '../taskReview';
import {useImeEnter} from '../useImeEnter';
import type {Drag} from '../useDrag';
import {CategoryTag, Flags, dateLabel, toneStyle} from './cards';
import {Icon} from './Icon';
import {AnnualIcon, BirthdayIcon} from './DaruObjects';
import {isBirthday, birthdaysNear} from '../birthdays';
import {PendingReview, type ReviewProps} from './PendingReview';


type Props = {
  collectionOnly?: boolean;
  onMoveToDay?: (item: Item) => void;
  date: string;
  onDate: (date: string) => void;
  onNewTask: () => void;
  review?: ReviewProps;
  items: Item[];
  profile: Profile;
  palette: CategoryColors;
  categoryLabels: CategoryLabels;
  /** Opens the category manager. */
  onManageCategories?: () => void;
  view: PanelView;
  category: string;
  busy: boolean;
  drag: Drag;
  onView: (view: PanelView) => void;
  onCategory: (category: string) => void;
  onClose: () => void;
  onOpen: (item: Item) => void;
  onToggleDone: (item: Item) => void;
  onAdd: (lines: string[]) => Promise<boolean>;
  onOrganize: (changes: Revision[]) => Promise<boolean>;
  onDelete: (item: Item) => void;
};

const VIEWS: [PanelView, string, string][] = [['today', '날짜별 할 일', '날짜별'], ['upcoming', '다가오는 일정', '다가올 일'], ['backlog', '미완료', '미완료']];
/** 다가오는 일정 looks this many days ahead, starting tomorrow. */
export const UPCOMING_DAYS = 7;

/**
 * Meals, sleep and other things done every day are not worth a reminder.
 * 다가오는 일정 keeps special events, deadlines and things to remember.
 */
export function everyday(x: Item) {
  if (isBirthday(x) || x.priority === '높음' || isDue(x)) return false;
  if (x.routine || routineIcon(x)) return true;
  return /^(?:(?:아침|점심|저녁|야식)(?:\s*(?:식사|먹기))?|식사|취침|수면|잠자기|기상|낮잠|샤워|출근|퇴근)$/.test(x.title.replace(/\s+/g, ' ').trim());
}

/** 내일, 모레, 3일 뒤 … with the date beside it. */
export function upcomingDay(date: string, now: string) {
  const n = daysBetween(now, date);
  const name = n === 1 ? '내일' : n === 2 ? '모레' : `${n}일 뒤`;
  return {name, date: `${shortDate(date)} (${weekdayName(date)})`};
}
const daysLate = (date: string, now: string) => Math.round((Date.parse(now) - Date.parse(date)) / 86400000);
const countLabel = (n: number) => n > 99 ? '99+' : n;

function Triage({rows, onCancel, onSave, busy}: {rows: Suggestion[]; onCancel: () => void; onSave: Props['onOrganize']; busy: boolean}) {
  const [choices, choose] = useState(new Map<string, Decision>());
  const [saving, setSaving] = useState(false);
  const changes = rows.flatMap(r => {
    const action = choices.get(r.item.id);
    return action ? [{...r, action}] : [];
  });
  const removing = changes.filter(c => c.action === 'remove').length;
  const slots = rows.filter(r => r.date && (!choices.has(r.item.id) || choices.get(r.item.id) === 'schedule'));
  async function apply() {
    if (!changes.length || busy || saving) return;
    setSaving(true);
    try { if (await onSave(changes)) onCancel(); } finally { setSaving(false); }
  }
  return <section className="triage" aria-label="미완료 정리">
    <header><h3>남은 일 {rows.length}개</h3><button type="button" className="link" onClick={onCancel}>닫기</button></header>
    {!!slots.length && <button className="triage-pick" type="button" onClick={() => {
      const next = new Map(choices);
      const clear = slots.every(r => next.get(r.item.id) === 'schedule');
      for (const {item} of slots) {
        if (clear) next.delete(item.id);
        else if (!next.has(item.id)) next.set(item.id, 'schedule');
      }
      choose(next);
    }}>{slots.every(r => choices.get(r.item.id) === 'schedule') ? '시간 선택 취소' : '빈 시간 제안 ' + slots.length + '개 선택'}</button>}
    <ul>{rows.map(({item, reason, date, time}, i) => {
      const action = choices.get(item.id);
      const control = (key: Decision, label: string) => <button type="button" className={'triage-' + key}
        aria-pressed={action === key} onClick={() => {
          const next = new Map(choices);
          if (action === key) next.delete(item.id);
          else next.set(item.id, key);
          choose(next);
        }}>{label}</button>;
      return <li key={item.id} style={{animationDelay: Math.min(i * 38, 260) + 'ms'}} role="group" aria-label={item.title}>
        <span>{dateLabel(item.date)} {item.time}</span><strong>{item.title}</strong>
        {reason && <p>{reason}</p>}
        <div>{date && control('schedule', dateLabel(date) + ' ' + time)}
          {control('done', '완료')}{!isDue(item) && !item.studyLog && control('memo', '메모로')}{control('remove', '삭제')}</div>
      </li>;
    })}</ul>
    <footer>
      {removing > 0 && <small role="alert">선택한 {removing}개가 일정에서 삭제돼요.</small>}
      <button className="primary" type="button" disabled={busy || saving || !changes.length} onClick={apply}>
        {changes.length ? changes.length + '개 적용' : '정리할 방법을 골라 주세요'}</button>
    </footer>
  </section>;
}

export function TaskPanel(props: Props) {
  const {palette, categoryLabels, view, category, busy, drag, collectionOnly} = props;
  const [draft, setDraft] = useState('');
  const [review, setReview] = useState<Suggestion[]>();
  const [adding, setAdding] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const now = today();
  const minute = nowMinutes();
  const date = props.date;
  const relative = date === now ? '오늘' : date === addDays(now, 1) ? '내일' : date === addDays(now, -1) ? '어제' : '';
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [date]);
  const lists = useMemo(() => {
    const items = birthdaysNear(props.items, now);
    const limit = addDays(now, UPCOMING_DAYS);
    const notes = items.filter(x => !x.date && !x.done && (collectionOnly ? x.kind === 'note' || x.kind === 'task' : x.kind === 'note')).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const late = unfinished(items, now).filter(x => !collectionOnly || !!x.date);
    return {
      // Open tasks come first, with finished tasks kept below.
      today: items.filter(x => x.date === date && isPanelTask(x))
        .sort((a, b) => Number(a.done) - Number(b.done) || byTime(a, b)),
      // Brain-dump notes and tasks that slipped past their day wait here together.
      backlog: [...notes, ...late],
      late,
      notes,
      upcoming: items.filter(x => x.kind !== 'note' && !x.done && x.date > now && x.date <= limit && !everyday(x)).sort(byTime),
    };
  }, [props.items, now, date, collectionOnly]);
  const [menu, setMenu] = useState<{item: Item; x: number; y: number}>();
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(undefined);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    window.addEventListener('pointerdown', close);
    window.addEventListener('blur', close);
    window.addEventListener('keydown', key, true);
    scroll.current?.addEventListener('scroll', close, {once: true});
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('blur', close);
      window.removeEventListener('keydown', key, true);
    };
  }, [menu]);
  const removable = (x: Item) => !isBirthday(x) && !x.google?.readOnly;
  const idea = useMemo(() => {
    if (!lists.notes.length || view !== 'upcoming' || category) return;
    const options = suggestReview(props.items, props.profile, now, minute, lists.notes.slice(0, 3));
    return options.find(r => r.time);
  }, [lists, view, category, props.items, props.profile, now, minute]);
  const pending = view === 'upcoming' ? props.review?.rows ?? [] : [];
  const promoted = new Set(pending.map(row => row.item.id));
  const inCategory = (x: Item) => !category || categoryKey(x.category, palette) === category;
  const reviewRows = pending.filter(row => inCategory(row.item));
  const shown = lists[view].filter(x => !promoted.has(x.id) && inCategory(x));
  const notesShown = view === 'backlog' ? shown.filter(x => collectionOnly ? !x.date : x.kind === 'note') : [];
  const lateShown = view === 'backlog' ? shown.filter(x => collectionOnly ? !!x.date : x.kind !== 'note') : [];
  const used = new Set([...lists[view], ...pending.map(row => row.item)].map(x => categoryKey(x.category, palette)));
  const present = Object.keys(palette).filter(c => used.has(c) || c === category);
  const switchView = (v: PanelView) => {
    setReview(undefined);
    props.onView(v);
    if (scroll.current) scroll.current.scrollTop = 0;
  };
  const ripple = usePlopRipple();
  async function add() {
    const lines = draft.split('\n').map(s => s.trim()).filter(Boolean);
    if (!lines.length || busy || adding) return;
    setAdding(true);
    try {
      if (await props.onAdd(lines)) {
        ripple.play();
        setDraft(current => current === draft ? '' : current);
        switchView('backlog');
      }
    } finally { setAdding(false); }
  }
  const enter = useImeEnter(add);
  const empty = category ? '이 분류에 남은 일이 없어요.' : view === 'backlog' ? '밀린 일이 없어요. 떠오른 일을 아래에 던져 두면 여기에 모여요.' :
    view === 'upcoming' ? '앞으로 일주일 동안 특별한 일정이 없어요.' : '등록된 할 일이 없어요.';
  function row(x: Item) {
    const meta = x.kind === 'note' ? '' : view === 'backlog' ? (x.date ? daysLate(x.date, now) + '일 지남' : '날짜 미정')
      : view === 'today' ? [x.time && x.time + '–' + endTime(x), isDue(x) && deadlineTime(x) && deadlineTime(x) + ' 마감'].filter(Boolean).join(' · ') || '시간 미정'
      : [dateLabel(x.date), deadlineTime(x)].filter(Boolean).join(' ');
    return <li key={x.id} className={'task' + (x.done ? ' is-done' : '') + (drag.view?.id === x.id ? ' is-drag-source' : '')} style={toneStyle(x, palette)}
      onPointerDown={e => { if (removable(x) && !(e.target as HTMLElement).closest('input,.task-act')) drag.begin(e, x, 'move', 'panel'); }}
      onContextMenu={e => {
        if (!removable(x)) return;
        e.preventDefault();
        setMenu({item: x, x: Math.min(e.clientX, window.innerWidth - 168), y: Math.min(e.clientY, window.innerHeight - 96)});
      }}>
      {isBirthday(x) ? <AnnualIcon item={x} size={15} /> : x.kind === 'task'
        ? <input type="checkbox" className="check" checked={x.done} disabled={busy} aria-label={x.title + ' 완료'} onChange={() => props.onToggleDone(x)} />
        : <span className="task-dot" style={{background: colorOf(x, palette)}} aria-hidden="true" />}
      <button type="button" className="task-title" aria-label={x.title + ' 수정'} onClick={() => props.onOpen(x)}>
        <span className="task-name" title={x.title}><CategoryIcon item={x} />{x.title}</span>
        <span className="task-meta">{meta}<CategoryTag item={x} labels={categoryLabels} /><Flags item={x} /></span>
      </button>
      {collectionOnly && canArrange(x) && <button type="button" className="icon-button task-act pool-add" aria-label={x.title + ' ' + shortDate(date) + '에 담기'} title={shortDate(date) + ' 할 일로 옮기기'} disabled={busy} onClick={() => props.onMoveToDay?.(x)}><Icon name="plus" size={15}/></button>}
    </li>;
  }
  const section = (label: React.ReactNode, list: Item[], key = String(label)) => list.length > 0 && <section className="task-group" key={key}>
    {label && <h3>{label}</h3>}<ul className="task-list">{list.map(row)}</ul></section>;
  const days = Array.from({length: UPCOMING_DAYS}, (_, i) => addDays(now, i + 1));
  const daySection = (date: string) => {
    const {name, date: when} = upcomingDay(date, now);
    return section(<>{name}<small>{when}</small></>, shown.filter(x => x.date === date), date);
  };
  const upcomingCount = new Set([...lists.upcoming.map(x => x.id), ...(props.review?.rows ?? []).map(r => r.item.id)]).size;
  const lines = draft.split('\n').filter(l => l.trim()).length;
  return <aside className={"panel" + (collectionOnly ? " collection-panel" : "")} aria-label={collectionOnly ? "모아 둔 일 패널" : "할 일 패널"} data-returning={drag.view?.returning || undefined}>
    {drag.view?.returning && <div className="panel-return-hint" aria-hidden="true">
      <Icon name="check" size={16} /><strong>시간을 비우고 할 일로</strong>
    </div>}
    <header className="panel-head">
      <h2>{collectionOnly ? '모아 둔 일' : '할 일'}</h2>
      <button type="button" className="icon-button" aria-label={collectionOnly ? '모아 둔 일 접기' : '할 일 접기'} title="패널 접기" onClick={props.onClose}><Icon name="panel" /></button>
    </header>
    {!collectionOnly && <div className="panel-tabs" role="tablist" aria-label="할 일 보기">
      {VIEWS.map(([v, label, short]) => {
        const count = v === 'upcoming' ? upcomingCount : v === 'today' ? lists.today.filter(x => !x.done).length : lists[v].length;
        return <button type="button" role="tab" key={v} aria-selected={view === v} aria-label={label + (count > 0 ? ' ' + countLabel(count) : '')} onClick={() => switchView(v)}>
          <span className="tab-label">{label}</span><span className="tab-short" aria-hidden="true">{short}</span>{count > 0 && <span className={'count' + (v === 'backlog' ? ' is-late' : '')}>{countLabel(count)}</span>}
        </button>;
      })}
    </div>}
    {!collectionOnly && view === 'today' && <div className="panel-date" role="group" aria-label="할 일 날짜">
      <button type="button" className="icon-button" aria-label="전날 할 일" onClick={() => props.onDate(addDays(date, -1))}><Icon name="left" size={16} /></button>
      <strong aria-live="polite">{relative && relative + ' · '}{shortDate(date)} ({weekdayName(date)})</strong>
      <button type="button" className="icon-button" aria-label="다음 날 할 일" onClick={() => props.onDate(addDays(date, 1))}><Icon name="right" size={16} /></button>
      {date !== now && <button type="button" className="panel-date-today" onClick={() => props.onDate(now)}>오늘</button>}
      <button type="button" className="icon-button" aria-label="선택한 날짜에 할 일 추가" title="할 일 추가" disabled={busy} onClick={props.onNewTask}><Icon name="plus" size={16} /></button>
    </div>}
    {!collectionOnly && !review && <div className="cat-filter" role="group" aria-label="분류">
      {(present.length > 1 || !!category) && <button type="button" aria-pressed={!category} onClick={() => props.onCategory('')}>전체</button>}
      {(present.length > 1 || !!category) && present.map(c => <button type="button" key={c} aria-pressed={category === c} onClick={() => props.onCategory(category === c ? '' : c)}>
        <i style={{background: palette[c]}} aria-hidden="true" /><CategoryIcon categoryKey={c} />{categoryLabel(c, categoryLabels)}</button>)}
      {props.onManageCategories && <button type="button" className="cat-manage" aria-label="분류 관리" title="분류 이름, 아이콘, 색 바꾸기" onClick={props.onManageCategories}>
        <Icon name="sliders" size={13} />관리</button>}
    </div>}
    {collectionOnly && <p className="pool-help">날짜로 끌어 놓아 계획에 넣으세요.</p>}
    <div className="panel-list" ref={scroll} data-list-scroll={collectionOnly ? '' : undefined}>
      {collectionOnly ? <div className="pool-content" data-list-date="">
        <Accordion title="날짜 미정" count={notesShown.length} open={notesShown.length > 0}>
          <p className="pool-caption">아직 날짜를 정하지 않은 일이에요.</p>
          <ul className="task-list">{notesShown.map(row)}</ul>
          {!notesShown.length && <p className="pool-empty">떠오른 일을 아래에 던져 두세요.</p>}
        </Accordion>
        <Accordion title="지난 할 일" count={lateShown.length} open={lateShown.length > 0}>
          <p className="pool-caption">날짜가 지났지만 아직 끝내지 않은 일이에요.</p>
          <ul className="task-list">{lateShown.map(row)}</ul>
          {!lateShown.length && <p className="pool-empty">미뤄진 일이 없어요.</p>}
        </Accordion>
      </div> : <>

      {review && view === 'backlog' ? <Triage rows={review} busy={busy} onCancel={() => setReview(undefined)} onSave={props.onOrganize} /> : <>
        {props.review && reviewRows.length > 0 && <PendingReview {...props.review} rows={reviewRows} />}
        {view === 'backlog' && lateShown.length > 0 && <button type="button" className="review-start" onClick={() => {
          setReview(suggestReview(props.items, props.profile, now, nowMinutes(), lateShown));
          if (scroll.current) scroll.current.scrollTop = 0;
        }}><Icon name="spark" size={15} />미완료 정리<span>{lateShown.length}개</span></button>}
        {view === 'backlog' && notesShown.length > 0 && <p className="capture-help">시간표로 끌어 놓으면 날짜와 시간이 정해져요.
          <b> 패널 오른쪽 끝으로 끌어 놓으면 버려져요.</b></p>}
        {view === 'today' && shown.some(x => !x.time && !x.done) && <p className="capture-help">시간표로 끌어 놓으면 시간이 정해져요.</p>}
        {view === 'upcoming' ? <>
          {idea?.date && <section className="memo-idea">
            <h3>{dateLabel(idea.date)} {idea.time}에 이 일은 어때요?</h3>
            <ul className="task-list">{row(idea.item)}</ul>
            <small>메모를 시간표로 끌어 놓으세요.</small>
          </section>}
          {days.map(daySection)}
        </> : view === 'backlog' ? <>
          {section('날짜 미정', notesShown)}
          {section('지난 할 일', lateShown)}
        </> : section('', shown)}
        {!shown.length && !idea && !reviewRows.length && <div className="panel-empty"><p>{empty}</p></div>}
      </>}
      </>}
    </div>
    {/* Brain dump docked at the bottom like a composer: the list stays on top, the thought goes in where the thumb rests. */}
    <div className={'capture plop-drop' + (draft.trim() ? ' has-text' : '')}>
      <textarea {...enter} id="brain-dump" rows={Math.min(4, Math.max(1, draft.split('\n').length))} aria-label="생각나는 일"
        placeholder="떠오른 일을 던져 두세요" value={draft}
        onChange={e => setDraft(e.target.value)} />
      <PlopRipple signal={ripple.signal}/><button type="button" className="capture-send" aria-label="메모에 담기" title="날짜 없이 저장 (Enter)" onClick={add} disabled={!draft.trim() || adding || busy}>
        <Icon name="send" size={14} />
      </button>
      <small className="capture-hint">{lines > 1 ? `메모 ${lines}개를 담아요` : (collectionOnly ? '날짜 없이 모아 둬요 · ⇧Enter 줄 바꿈' : '날짜 없이 저장 · ⇧Enter 줄 바꿈')}</small>
    </div>
    {menu && createPortal(<div className="row-menu" role="menu" aria-label={menu.item.title} style={{left: menu.x, top: menu.y}} onPointerDown={e => e.stopPropagation()}>
      <button type="button" role="menuitem" onClick={() => { setMenu(undefined); props.onOpen(menu.item); }}>열기</button>
      <button type="button" role="menuitem" className="danger" onClick={() => { setMenu(undefined); props.onDelete(menu.item); }}>
        <Icon name="trash" size={14} />삭제</button>
    </div>, document.body)}
  </aside>;
}
