import React, {useMemo, useRef, useState} from 'react';
import {addDays, categoryKey, categoryLabel, colorOf, deadlineTime, isDue, nowMinutes, today, type CategoryColors, type CategoryLabels, type Item} from '../domain';
import {byTime} from '../rules';
import type {PanelView} from '../prefs';
import type {Profile} from '../profile';
import {suggestReview, unfinished, type Revision, type Suggestion, type Decision} from '../taskReview';
import {useImeEnter} from '../useImeEnter';
import type {Drag} from '../useDrag';
import {CategoryTag, Flags, dateLabel, toneStyle} from './cards';
import {Icon} from './Icon';
import {BirthdayIcon} from './DaruObjects';
import {isBirthday, birthdaysNear} from '../birthdays';
import {PendingReview, type ReviewProps} from './PendingReview';


type Props = {
  review?: ReviewProps;
  items: Item[];
  profile: Profile;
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
  onAdd: (lines: string[]) => Promise<boolean>;
  onOrganize: (changes: Revision[]) => Promise<boolean>;
};

const VIEWS: [PanelView, string][] = [['upcoming', '다가올 일'], ['backlog', '미완료'], ['notes', '메모']];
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
  const {palette, categoryLabels, view, category, busy, drag} = props;
  const [draft, setDraft] = useState('');
  const [review, setReview] = useState<Suggestion[]>();
  const [adding, setAdding] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const now = today();
  const lists = useMemo(() => {
    const items = birthdaysNear(props.items, now);
    const limit = addDays(now, 14);
    return {
      backlog: unfinished(items, now),
      notes: items.filter(x => x.kind === 'note' && !x.date && !x.done).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      upcoming: items.filter(x => x.kind !== 'note' && !x.done && x.date >= now && x.date <= limit).sort(byTime),
    };
  }, [props.items, now]);
  const minute = nowMinutes();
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
  const used = new Set([...lists[view], ...pending.map(row => row.item)].map(x => categoryKey(x.category, palette)));
  const present = Object.keys(palette).filter(c => used.has(c) || c === category);
  const switchView = (v: PanelView) => {
    setReview(undefined);
    props.onView(v);
    if (scroll.current) scroll.current.scrollTop = 0;
  };
  async function add() {
    const lines = draft.split('\n').map(s => s.trim()).filter(Boolean);
    if (!lines.length || busy || adding) return;
    setAdding(true);
    try {
      if (await props.onAdd(lines)) {
        setDraft(current => current === draft ? '' : current);
        switchView('notes');
      }
    } finally { setAdding(false); }
  }
  const enter = useImeEnter(add);
  const empty = category ? '이 분류에 남은 일이 없어요.' : view === 'backlog' ? '밀린 일이 없어요.' :
    view === 'upcoming' ? '앞으로 2주 동안 잡힌 일정이 없어요.' : '떠오르는 일을 한 줄씩 적어 두세요.';
  function row(x: Item) {
    const meta = x.kind === 'note' ? '' : view === 'backlog' ? (x.date ? daysLate(x.date, now) + '일 지남' : '날짜 미정')
      : view === 'notes' ? '' : [dateLabel(x.date), deadlineTime(x)].filter(Boolean).join(' ');
    return <li key={x.id} className={'task' + (drag.view?.id === x.id ? ' is-drag-source' : '')} style={toneStyle(x, palette)}
      onPointerDown={e => { if (!isBirthday(x) && !x.google?.readOnly && !(e.target as HTMLElement).closest('input,.task-act')) drag.begin(e, x, 'move', 'panel'); }}>
      {isBirthday(x) ? <BirthdayIcon size={15} /> : x.kind === 'task'
        ? <input type="checkbox" className="check" checked={x.done} disabled={busy} aria-label={x.title + ' 완료'} onChange={() => props.onToggleDone(x)} />
        : <span className="task-dot" style={{background: colorOf(x, palette)}} aria-hidden="true" />}
      <button type="button" className="task-title" aria-label={x.title + ' 수정'} onClick={() => props.onOpen(x)}>
        <span className="task-name" title={x.title}>{x.title}</span>
        <span className="task-meta">{meta}<CategoryTag item={x} labels={categoryLabels} /><Flags item={x} /></span>
      </button>
    </li>;
  }
  const section = (label: string, list: Item[]) => list.length > 0 && <section className="task-group" key={label}>
    {label && <h3>{label}</h3>}<ul className="task-list">{list.map(row)}</ul></section>;
  const upcomingCount = new Set([...lists.upcoming.map(x => x.id), ...(props.review?.rows ?? []).map(r => r.item.id)]).size;
  return <aside className="panel" aria-label="할 일 패널">
    <header className="panel-head">
      <h2>할 일</h2>
      <button type="button" className="icon-button" aria-label="할 일 접기" title="할 일 접기" onClick={props.onClose}><Icon name="panel" /></button>
    </header>
    <div className="capture">
      <textarea {...enter} rows={draft.includes('\n') ? 3 : 1} aria-label="생각나는 일" placeholder="생각나는 일 적기" value={draft}
        onChange={e => setDraft(e.target.value)} />
      <button type="button" onClick={add} disabled={!draft.trim() || adding || busy}>담기</button>
    </div>
    <div className="panel-tabs" role="tablist" aria-label="할 일 보기">
      {VIEWS.map(([v, label]) => {
        const count = v === 'upcoming' ? upcomingCount : lists[v].length;
        return <button type="button" role="tab" key={v} aria-selected={view === v} onClick={() => switchView(v)}>
          {label}{count > 0 && <span className={'count' + (v === 'backlog' ? ' is-late' : '')}>{countLabel(count)}</span>}
        </button>;
      })}
    </div>
    {!review && (present.length > 1 || !!category) && <div className="cat-filter" role="group" aria-label="분류">
      <button type="button" aria-pressed={!category} onClick={() => props.onCategory('')}>전체</button>
      {present.map(c => <button type="button" key={c} aria-pressed={category === c} onClick={() => props.onCategory(category === c ? '' : c)}>
        <i style={{background: palette[c]}} aria-hidden="true" />{categoryLabel(c, categoryLabels)}</button>)}
    </div>}
    <div className="panel-list" ref={scroll}>
      {review && view === 'backlog' ? <Triage rows={review} busy={busy} onCancel={() => setReview(undefined)} onSave={props.onOrganize} /> : <>
        {props.review && reviewRows.length > 0 && <PendingReview {...props.review} rows={reviewRows} />}
        {view === 'backlog' && shown.length > 0 && <button type="button" className="review-start" onClick={() => {
          setReview(suggestReview(props.items, props.profile, now, nowMinutes(), shown));
          if (scroll.current) scroll.current.scrollTop = 0;
        }}><Icon name="spark" size={15} />미완료 정리<span>{shown.length}개</span></button>}
        {view === 'notes' && shown.length > 0 && <p className="capture-help">시간표로 끌어 놓으면 할 일이 돼요.</p>}
        {view === 'upcoming' ? <>
          {section('오늘 남은 일', shown.filter(x => x.date === now))}
          {idea?.date && <section className="memo-idea">
            <h3>{dateLabel(idea.date)} {idea.time}에 이 일은 어때요?</h3>
            <ul className="task-list">{row(idea.item)}</ul>
            <small>메모를 시간표로 끌어 놓으세요.</small>
          </section>}
          {section('내일부터 2주간', shown.filter(x => x.date > now))}
        </> : section('', shown)}
        {!shown.length && !idea && !reviewRows.length && <div className="panel-empty"><p>{empty}</p></div>}
      </>}
    </div>
  </aside>;
}
