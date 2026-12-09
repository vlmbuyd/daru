import React, {useMemo, useState} from 'react';
import {addDays, mondayOf, monthDates, shortDate, type CategoryColors, type Item} from '../domain';
import {activityTitle, hm, periodOf, retrospective, type Scope} from '../insights';
import {Icon} from './Icon';

export function choices(scope: Scope, cursor: string) {
  const year = Number(cursor.slice(0,4)), month = cursor.slice(0,7);
  const days = monthDates(month).filter(d => d.startsWith(month));
  if (scope === 'year') return Array.from({length: 10}, (_,i) => String(year - year % 10 + i) + '-01-01');
  if (scope === 'month') return Array.from({length: 12}, (_,i) => year + '-' + String(i+1).padStart(2,'0') + '-01');
  if (scope === 'week') return days.filter((d,i) => !i || mondayOf(d) === d);
  return days;
}

function spanLabel(scope:Scope, date:string) {
  const y = date.slice(0,4) + '년';
  if (scope === 'year') return y;
  if (scope === 'month') return y + ' ' + Number(date.slice(5,7)) + '월';
  if (scope === 'day') return y + ' ' + shortDate(date);
  const start = mondayOf(date), end = addDays(start,6);
  return start.slice(0,4) + '년 ' + shortDate(start) + ' – ' + (start.slice(0,4) !== end.slice(0,4) ? end.slice(0,4) + '년 ' : '') + shortDate(end);
}

type Props = {scope: Scope; anchor: string; now: string; items: Item[]; palette: CategoryColors;
  go: (date:string) => void; color: (category:string) => string};

export function ReviewPicker({scope, anchor, now, items, palette, go, color}: Props) {
  const [cursor, browse] = useState(anchor);
  const [picked, setPicked] = useState<string[]>([]);
  const dates = choices(scope, cursor);
  const key = (d:string) => scope === 'week' ? mondayOf(d) : d.slice(0, scope === 'year' ? 4 : scope === 'month' ? 7 : 10);
  const month = scope === 'week' || scope === 'day';
  const label = scope === 'year' ? dates[0].slice(0,4) + ' – ' + dates[9].slice(0,4)
    : cursor.slice(0,4) + '년' + (month ? ' ' + Number(cursor.slice(5,7)) + '월' : '');
  const shift = (n:number) => month ? addDays(n < 0 ? dates[0] : dates.at(-1)!,n)
    : String(Number(dates[0].slice(0,4)) + (scope === 'year' ? 10 : 1)*n) + '-01-01';
  const reports = useMemo(() => [...picked].sort().map(date => ({date, ...retrospective(items, periodOf(scope,date,now).dates,now,palette)})), [picked,scope,items,now,palette]);
  const choose = (date:string) => {
    if (!picked.length) { go(date); return; }
    const remove = picked.some(d => key(d) === key(date));
    setPicked(remove ? picked.filter(d => key(d) !== key(date)) : [...picked,date]);
  };
  return <section className="period-picker" aria-label="기간 선택">
    <div className="period-nav">
      <button type="button" className="icon-button" aria-label="이전 목록" disabled={Number(dates[0].slice(0,4)) <= 1000} onClick={() => browse(shift(-1))}><Icon name="left" size={14}/></button>
      <strong>{label}</strong>
      <button type="button" className="icon-button" aria-label="다음 목록" disabled={shift(1)>now} onClick={() => browse(shift(1))}><Icon name="right" size={14}/></button>
      <button className="ghost small" aria-pressed={!!picked.length} onClick={() => setPicked(picked.length ? [] : [anchor])}>{picked.length ? '비교 끝내기' : '기간 비교'}</button>
    </div>
    <div className={'period-options is-' + scope}>
      {dates.map((date,i) => {
        const selected = (picked.length ? picked : [anchor]).some(d => key(d) === key(date));
        const start = mondayOf(date);
        return <button key={date} type="button" aria-pressed={selected} title={spanLabel(scope,date)}
          disabled={date>now || (picked.length >= 3 && !selected)} onClick={() => choose(date)}>
          {scope === 'week' ? <>{i+1}주 <small>{shortDate(start)} – {shortDate(addDays(start,6))}</small></>
            : scope === 'month' ? (i+1)+'월' : scope === 'year' ? date.slice(0,4)+'년' : i+1}
        </button>;
      })}
    </div>
    {picked.length === 1 && <p className="muted">함께 볼 기간을 두 개까지 더 골라 주세요.</p>}
    {!!picked.length && <div className="period-reports" aria-live="polite">
      {reports.map(r => <article key={r.date}>
        <header><strong>{spanLabel(scope,r.date)}</strong><button className="icon-button" aria-label={spanLabel(scope,r.date)+' 비교에서 빼기'} onClick={() => choose(r.date)}><Icon name="close" size={14}/></button></header>
        <p>완료 {r.completed}건 · 활동 {r.completedDays}일</p>
        {!r.highlights.length && <small>기록이 없어요.</small>}
        {r.highlights.slice(0,5).map(x => <div key={JSON.stringify([x.category,x.title])}>
          <i style={{background:color(x.category)}}/><span title={x.title}>{activityTitle(x.title)}</span>
          <small>{x.timed+x.logged ? hm(x.timed+x.logged) : x.done+'건'}</small>
        </div>)}
        <button type="button" className="link" onClick={() => {setPicked([]);go(r.date);}}>이 기간 돌아보기</button>
      </article>)}
    </div>}
  </section>;
}
