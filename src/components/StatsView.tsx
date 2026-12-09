import React, {useMemo, useState} from 'react';
import {Select} from './Select';
import {addDays, categories, categoryKey, categoryLabel, categoryName, isCustomCategory, validDate, longDate, mondayOf, rangeProgress, shortDate, today, type CategoryColors, type CategoryLabels, type Item} from '../domain';
import {
  clockWord, entriesOf, focusByDate, focusLevel, focusStreak, FOCUS, hm, hourPattern, hours, peakWindow,
  periodOf, retrospective, shiftReview, summarize, topTopics, weekdayPattern, type Scope,
} from '../insights';
import {Icon} from './Icon';
import {Mascot} from './Mascot';

type Props = {items: Item[]; palette: CategoryColors; categoryLabels: CategoryLabels; busy: boolean; onLog: (item: Item, date: string, minutes: number) => void};

const SCOPES: [Scope, string][] = [['day', '일'], ['week', '주'], ['month', '월'], ['year', '년']];
const DAYS = ['월', '화', '수', '목', '금', '토', '일'];

type ReviewProps = {
  current: ReturnType<typeof retrospective>; prior: ReturnType<typeof retrospective>;
  period: ReturnType<typeof periodOf>; cur: ReturnType<typeof summarize>; prev: ReturnType<typeof summarize>;
  day: string; name: (key:string) => string; color:(key:string) => string;
  select: (date:string) => void;
};

function Review({current, prior, period, cur, prev, day, name, color, select}: ReviewProps) {
  const [limit, setLimit] = useState(5);
  const {highlights, completed, logged} = current;
  const lead = highlights.find(x => x.done);
  const caption = (text:string) => text.length > 38 ? text.slice(0,37) + '…' : text;
  // The period in one line: what you kept coming back to, then how much got done.
  const focus = highlights[0] && (highlights[0].days.size > 1 || highlights[0].timed + highlights[0].logged >= 60) ? highlights[0] : undefined;
  const themes = highlights.slice(0, 3).filter(x => x.days.size > 1 || x.timed + x.logged >= 60);
  const spent = focus && (focus.timed + focus.logged ? hm(focus.timed + focus.logged) + '을' : focus.days.size + '일을');
  const heading = focus ? '주로 ‘' + caption(focus.title) + '’에 ' + spent + (completed ? ' 썼고, 모두 ' + completed + '건을 마쳤어요.' : ' 썼어요.')
    : lead ? '‘' + caption(lead.title) + '’' + (completed > 1 ? ' 등 ' + completed + '건을 마쳤어요.' : ' 완료했어요.')
    : logged ? '공부한 시간 ' + hm(logged) + '을 직접 기록했어요.'
    : cur.focus ? '집중 시간 ' + hm(cur.focus) + '을 기록했어요.'
    : cur.sleep.nights ? '취침 기록이 ' + cur.sleep.nights + '일 있어요.' : '이 기간에는 주요 활동 기록이 없어요.';
  const counts = !cur.focus && (completed > 0 || !!prior.completed && !prev.focus);
  const ranked = (counts ? [...current.byCategory] : Object.entries(cur.byCategory)).filter(([,value]) => value > 0).sort((a,b) => b[1] - a[1]);
  const breakdown = counts ? '분류별 완료 건수' : '집중 시간의 변화';
  const unit = counts ? (n:number) => n + '건' : hm;
  const top = ranked[0];
  const examples = counts && top ? highlights.filter(x => x.category === top[0] && x.done && x !== lead).slice(0, 2) : [];
  const repeated = highlights.filter(x => x.days.size > 1).sort((a,b) => b.days.size - a.days.size)[0];
  const topDays = [...cur.perDay].sort((a,b) => b[1] - a[1]);
  const description = counts && top
    ? name(top[0]) + '에서 ' + (examples.length ? examples.map(x => '‘' + caption(x.title) + '’').join(', ') + ' 등 ' : '') + top[1] + '건을 마쳤어요.'
    : repeated
    ? '‘' + caption(repeated.title) + '’' + (repeated.timed + repeated.logged ? '에 ' + repeated.days.size + '일 동안 ' + hm(repeated.timed + repeated.logged) + '을 기록했어요.' : '을 ' + repeated.days.size + '일에 걸쳐 마쳤어요.')
    : topDays.length >= 2 && topDays[0][1] > topDays[1][1]
      ? shortDate(topDays[0][0]) + '에 ' + hm(topDays[0][1]) + '으로 집중 시간이 가장 길었어요.'
      : logged && lead ? '직접 더한 공부 시간은 ' + hm(logged) + '이에요.'
      : cur.focus && lead ? '이 기간에 기록한 집중 시간은 ' + hm(cur.focus) + '이에요.'
      : !highlights.length && !cur.sleep.nights && !cur.focus ? '일정에 완료 표시를 하거나 공부한 시간을 더하면 여기에 모여요.' : '';
  const previous = period.prevLabel.replace(' 이맘때', ' 같은 기간');
  const dates = period.dates.filter(d => d <= day);
  const range = (group:string[]) => {
    const start = group[0], end = group.at(-1)!;
    const label = (s:string) => (s.slice(0,4) !== day.slice(0,4) || period.scope === 'year' ? s.slice(0,4)+'.' : '') + Number(s.slice(5,7)) + '.' + Number(s.slice(8));
    return start === end ? label(start) : label(start) + ' – ' + label(end);
  };
  const compare = (title:string, a:number, b:number, unit:(value:number)=>string) => {
    const delta = a-b, max = Math.max(a,b,1);
    const change = !b ? '이전 기록 없음' : !a ? '현재 기록 없음' : !delta ? '변화 없음' : (delta > 0 ? '+' : '−') + unit(Math.abs(delta));
    return <div className="rv-comparison">
      <div><span>{title}</span><strong>{unit(a)}</strong><small>{change}</small></div>
      <div className="rv-bars" role="img" aria-label={period.label + ' ' + unit(a) + ', ' + previous + ' ' + unit(b)}>
        <i style={{width:100*a/max + '%'}}/><i style={{width:100*b/max + '%'}}/>
      </div>
    </div>;
  };
  return <div className="rv" aria-label="활동 회고" role="region">
    <section className="rv-overview">
      <div className="rv-copy">
        <h2><Mascot size={33} mood={highlights.length ? 'happy' : 'idle'}/>{period.label} 돌아보기</h2>
        <p aria-live="polite">{heading}</p>
        {description && <div>{description}</div>}
        {themes.length > 1 && <ul className="rv-themes" aria-label="이 기간의 주요 활동">
          {themes.map(x => <li key={x.title}><i style={{background: color(x.category)}} />{caption(x.title)}<small>{x.timed + x.logged ? hm(x.timed + x.logged) : x.days.size + '일'}</small></li>)}
        </ul>}
      </div>
      <section className="rv-compare" aria-label="이전 기간과 비교">
        <div className="rv-legend"><span>{range(dates)}</span><span>{range(period.prev)}</span></div>
        {compare('주요 일정 완료', completed, prior.completed, n => n + '건')}
        {counts ? compare('일을 마친 날',current.completedDays,prior.completedDays,n => n + '일') : compare('집중 시간',cur.focus,prev.focus,hm)}
      </section>
    </section>
    <div className="rv-sections">
      <section className="rv-highlights" aria-label="주요 활동">
        <h2>주요 활동</h2>
        {!highlights.length && <p className="rv-empty">완료한 약속과 할 일, 직접 더한 공부 시간을 보여 드려요. 매일 반복하는 취침과 식사는 뺐어요.</p>}
        {!!highlights.length && <p className="rv-hint">시간을 많이 쓰고 자주 한 일부터 보여 드려요.</p>}
        <ul>{highlights.slice(0,limit).map(row => {
          const label = name(row.category);
          const date = row.days.size > 1 ? row.days.size + '일간' : shortDate(row.date);
          const total = row.timed + row.logged;
          return <li key={JSON.stringify([row.category,row.title])}>
            <i style={{background:color(row.category)}}/>
            <div>
              <strong>{row.title}</strong>
              <small>{label}{row.done > 1 ? ' · ' + row.done + '회 완료' : ''}{row.logged > 0 ? ' · 직접 기록 ' + hm(row.logged) : ''}</small>
            </div>
            <div className="rv-when">
              <span>{total ? hm(total) : '완료'}</span>
              {period.scope !== 'day' && (row.days.size === 1
                ? <button type="button" onClick={() => select(row.date)} title={longDate(row.date) + ' 기록 보기'}>{date}</button>
                : <small>{date}</small>)}
            </div>
          </li>;
        })}</ul>
        {highlights.length > 5 && <button className="link rv-more" type="button" onClick={() => setLimit(limit < highlights.length ? limit + 12 : 5)}>
          {limit < highlights.length ? '활동 ' + Math.min(12, highlights.length-limit) + '건 더 보기' : '접기'}
        </button>}
      </section>
      <section className="rv-focus" aria-label={breakdown}>
        <h2>{breakdown}</h2>
        {!ranked.length ? <p className="rv-empty">{counts ? previous + '에는 ' + prior.completed + '건을 마쳤어요.' : (prev.focus ? previous + '에는 ' + hm(prev.focus) + '을 기록했어요. ' : '') + '이 기간에 기록한 집중 시간은 없어요.'}</p> : <>
          <p>{counts ? <>총 <strong>{ranked.length}개 분류</strong>에서 {completed}건을 마쳤어요.</> : <><strong>{name(top[0])}</strong>에 {hm(top[1])}을 썼어요.</>}</p>
          <div className="rv-split" aria-hidden="true">{ranked.map(([key,m])=><i key={key} style={{flexGrow:m,background:color(key)}}/>)}</div>
          <div className="rv-columns"><span>분류</span><span>{counts ? '완료' : '기록한 시간'}</span><span>{previous} 대비</span></div>
          <ul>{(counts ? ranked : ranked.slice(0,4)).map(([key,m])=>{
            const previousValue = (counts ? prior.byCategory.get(key) : prev.byCategory[key]) ?? 0, delta = m-previousValue;
            return <li key={key}>
              <span><i style={{background:color(key)}}/>{name(key)}</span><b>{unit(m)}</b>
              <small>{!previousValue ? '이전 기록 없음' : !delta ? '변화 없음' : (delta > 0 ? '+' : '−') + unit(Math.abs(delta))}</small>
            </li>;
          })}</ul>
          {!counts && ranked.length > 4 && <small>나머지 {ranked.length - 4}개 분류는 아래 분류별 기록에 있어요.</small>}
        </>}
      </section>
    </div>
  </div>;
}

/**
 * Where the time went, from what was actually done: focus time by category, its flow
 * over the period, a year of grass, and the habits the whole history shows.
 */
export function StatsView({items, palette, categoryLabels, busy, onLog}: Props) {
  const now = today();
  const [scope, setScope] = useState<Scope>('month');
  // With no explicit selection the report follows the app's Seoul clock through midnight.
  const [selected, setSelected] = useState('');
  const anchor = selected && selected <= now ? selected : now;
  const period = periodOf(scope, anchor, now);
  const end = period.dates.at(-1)! < now ? period.dates.at(-1)! : now;
  const current = useMemo(() => retrospective(items, period.dates, now, palette), [items, scope, anchor, now, palette]);
  const prior = useMemo(() => retrospective(items, period.prev, now, palette), [items, scope, anchor, now, palette]);
  const entries = useMemo(() => entriesOf(items).filter(entry => entry.date <= end).map(entry => ({...entry, category: categoryKey(entry.category, palette)})), [items, palette, end]);
  const cur = summarize(entries, period.dates, now);
  const prev = summarize(entries, period.prev, now);
  const byDate = useMemo(() => focusByDate(entries), [entries]);
  const streak = useMemo(() => focusStreak(byDate, end), [byDate, end]);
  const week = useMemo(() => weekdayPattern(entries, end), [entries, end]);
  const hourly = useMemo(() => hourPattern(entries, end), [entries, end]);
  const peak = peakWindow(hourly);
  const topics = topTopics(entries, period.dates);
  const done = rangeProgress(items, period.dates.filter(d => d <= now));
  const color = (name: string) => palette[name] ?? (categories as CategoryColors)[name] ?? categories.미분류;
  const name = (key: string) => categoryLabel(key, categoryLabels);
  const cats = [...FOCUS, ...Object.keys(palette).filter(isCustomCategory)].filter(c => cur.byCategory[c] || prev.byCategory[c]);

  const title = scope === 'day' ? anchor.slice(0,4) + '년 ' + longDate(anchor) : scope === 'week' ? `${shortDate(period.dates[0])} – ${shortDate(period.dates[6])}`
    : scope === 'month' ? `${anchor.slice(0, 4)}년 ${Number(anchor.slice(5, 7))}월` : `${anchor.slice(0, 4)}년`;
  const delta = cur.focus - prev.focus;

  // ---- flow: one bar per day, or per month in 년
  const columns = scope === 'year'
    ? Array.from({length: 12}, (_, i) => {
      const month = `${anchor.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`;
      const s = summarize(entries, period.dates.filter(d => d.startsWith(month)), now);
      return {key: month, label: `${i + 1}월`, tick: true, byCategory: s.byCategory, total: s.focus, today: month === now.slice(0, 7)};
    })
    : period.dates.map((d, i) => {
      const s = summarize(entries, [d], now);
      const n = Number(d.slice(8));
      return {key: d, label: scope === 'day' ? shortDate(d) : scope === 'week' ? DAYS[i] : String(n), tick: scope === 'day' || scope === 'week' || n === 1 || n % 5 === 0, byCategory: s.byCategory, total: s.focus, today: d === now};
    });
  const peakColumn = Math.max(1, ...columns.map(c => c.total));

  // ---- grass: 53 weeks ending with the period, one column per week (Monday first)
  const grassStart = addDays(mondayOf(end), -52 * 7);
  const grass = Array.from({length: 53 * 7}, (_, i) => addDays(grassStart, i));
  const monthAt = new Map<number, string>();
  grass.forEach((d, i) => { if (i % 7 === 0 && Number(d.slice(8)) <= 7) monthAt.set(i / 7, `${Number(d.slice(5, 7))}월`); });
  const inPeriod = new Set(period.dates);

  // ---- study log form, kept from before
  const candidates = items.filter(x => x.kind !== 'note' && (categoryName(x.category) === '공부' || x.studyLog)).sort((a, b) => a.title.localeCompare(b.title));
  const [target, setTarget] = useState('');
  const [logDay, setLogDate] = useState('');
  const logDate = logDay || anchor;
  const go = (date: string) => { setSelected(date === now ? '' : date); setLogDate(''); };
  const step = (direction:number) => go(shiftReview(scope, anchor, direction, now));
  const [amount, setAmount] = useState('');
  const chosen = candidates.find(x => x.id === target) ?? candidates[0];
  const weekMax = week ? Math.max(1, ...week) : 1;
  const hourMax = Math.max(1, ...hourly);

  return (
    <div className="stats">
      <header className="stats-head">
        <div>
          <h1>통계</h1>
          <p className="muted">{title}</p>
        </div>
        <div className="stats-controls">
          <div className="seg-group" role="group" aria-label="기간 단위">
            {SCOPES.map(([s, label]) => (
              <button key={s} type="button" aria-pressed={scope === s} onClick={() => setScope(s)}>{label}</button>
            ))}
          </div>
          <input className="rv-date" aria-label="기준 날짜" type="date" max={now} value={anchor} onChange={e => {
            const date = e.currentTarget.value;
            if (validDate(date) && date <= now) go(date);
          }} />
          <button type="button" className="icon-button" aria-label="이전 기간" onClick={() => step(-1)}><Icon name="left" /></button>
          <button type="button" className="ghost small" disabled={!selected} onClick={() => go(now)}>오늘</button>
          <button type="button" className="icon-button" aria-label="다음 기간" disabled={period.current} onClick={() => step(1)}><Icon name="right" /></button>
        </div>
      </header>

      <Review key={scope + anchor} current={current} prior={prior} period={period} cur={cur} prev={prev}
        day={now} name={key => name(categoryKey(key, palette))} color={color} select={date => { go(date); setScope('day'); }} />

      <details className="st-detail">
        <summary>집중 시간과 취침 기록</summary>
      <div className="metrics">
        <div>
          <span>집중 시간</span><strong>{hours(cur.focus)}</strong>
          <small className={delta > 0 ? 'up' : delta < 0 ? 'down' : ''}>
            {prev.focus ? `${period.prevLabel} 대비 ${delta >= 0 ? '+' : '−'}${hours(Math.abs(delta))}` : `${period.prevLabel} 기록 없음`}
          </small>
        </div>
        <div><span>하루 평균 집중 시간</span><strong>{hm(cur.focus / cur.days)}</strong><small>{period.current ? `지난 ${cur.days}일 기준` : `${cur.days}일 기준`}</small></div>
        <div><span>집중한 날</span><strong>{cur.activeDays}일</strong><small>{period.current ? '현재 ' + streak.current + '일 연속' : '전체 ' + cur.days + '일 중'}</small></div>
        {cur.sleep.nights > 0
          ? <div><span>취침부터 기상까지 평균</span><strong>{hm(cur.sleep.average)}</strong><small>{cur.sleep.bedtime !== null ? `보통 ${clockWord(cur.sleep.bedtime)} 취침` : `${cur.sleep.nights}일 기록`}</small></div>
          : <div><span>완료한 일</span><strong>{done.done}개</strong><small>{period.label}</small></div>}
      </div>

      <section className="st-card" aria-label="기간별 집중 시간">
        <div className="st-title"><h2>{scope === 'year' ? '월별' : scope === 'day' ? '하루' : '날짜별'} 집중 시간</h2></div>
        <div className="flow" style={{gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))`}}
          role="img" aria-label={columns.map(c => `${c.label} ${hm(c.total)}`).join(', ')}>
          {columns.map(c => (
            <div key={c.key} className={`flow-col${c.today ? ' is-today' : ''}`}
              title={`${scope === 'year' ? c.label : longDate(c.key)} · ${hm(c.total)}${Object.entries(c.byCategory).map(([k, v]) => `\n${name(k)} ${hm(v)}`).join('')}`}>
              <div className="flow-stack" style={{height: `${c.total / peakColumn * 100}%`}}>
                {cats.filter(k => c.byCategory[k]).map(k => <i key={k} style={{flexGrow: c.byCategory[k], background: color(k)}} />)}
              </div>
              <small>{c.tick ? c.label : ''}</small>
            </div>
          ))}
        </div>
        <div className="st-legend">{cats.map(k => <span key={k}><i style={{background: color(k)}} />{name(k)}</span>)}</div>
      </section>

      <section className="st-card" aria-label="1년간 집중 기록">
        <div className="st-title"><h2>1년간 집중 기록</h2><span className="muted">{grassStart} ~ {end}</span></div>
        <div className="grass">
          <div className="grass-months" aria-hidden="true">{Array.from({length: 53}, (_, w) => <span key={w}>{monthAt.get(w) ?? ''}</span>)}</div>
          <div className="grass-body">
            <div className="grass-days" aria-hidden="true">{DAYS.map((d, i) => <span key={d}>{i % 2 ? '' : d}</span>)}</div>
            <div className="grass-cells">
              {grass.map(d => {
                const m = byDate.get(d) ?? 0;
                const future = d > end;
                return <span key={d} className={`y-cell lv-${future ? 0 : focusLevel(m)}${d === now ? ' is-today' : ''}${future ? ' is-blank' : ''}${inPeriod.has(d) ? ' in-period' : ''}`}
                  title={future ? undefined : `${longDate(d)} · ${m ? hm(m) : '기록 없음'}`} />;
              })}
            </div>
          </div>
          <div className="y-legend" aria-hidden="true">
            <span>없음</span><i className="y-cell lv-0" />{[2, 3, 4, 5].map(l => <i key={l} className={`y-cell lv-${l}`} />)}<span>5시간+</span>
          </div>
        </div>
      </section>

      </details>

      <details className="st-detail">
        <summary>분류별, 요일별, 시간대별 기록</summary>
      <div className="st-grid">
        <section className="st-card" aria-label="분류별 집중 시간">
          <div className="st-title"><h2>분류별 집중 시간</h2><span className="muted">{period.prevLabel} 대비</span></div>
          {cur.focus > 0 && (
            <div className="share-bar" aria-hidden="true">
              {cats.filter(k => cur.byCategory[k]).map(k => <i key={k} style={{flexGrow: cur.byCategory[k], background: color(k)}} />)}
            </div>
          )}
          <ul className="cat-rows">
            {cats.map(k => {
              const a = cur.byCategory[k] ?? 0, b = prev.byCategory[k] ?? 0, d = a - b;
              return (
                <li key={k}>
                  <i style={{background: color(k)}} /><span>{name(k)}</span>
                  <b>{hm(a)}</b><em>{cur.focus ? Math.round(a / cur.focus * 100) : 0}%</em>
                  <small className={d > 0 ? 'up' : d < 0 ? 'down' : ''}>{d ? `${d > 0 ? '+' : '−'}${hours(Math.abs(d))}` : '—'}</small>
                </li>
              );
            })}
            {!cats.length && <li className="muted">이 기간에는 집중 기록이 없어요.</li>}
          </ul>
        </section>

        <section className="st-card" aria-label="시간을 많이 쓴 일">
          <div className="st-title"><h2>시간을 많이 쓴 일</h2><span className="muted">태그와 제목 기준</span></div>
          <ul className="topics">
            {topics.map(t => (
              <li key={t.topic}>
                <span title={t.topic}>{t.topic}</span>
                <span className="topic-bar"><i style={{width: `${t.minutes / topics[0].minutes * 100}%`, background: color(t.category)}} /></span>
                <b>{hm(t.minutes)}</b>
              </li>
            ))}
            {!topics.length && <li className="muted">이 기간에는 집중 기록이 없어요.</li>}
          </ul>
        </section>
      </div>

      {week && (
        <section className="st-card" aria-label="요일과 시간대별 집중 시간">
          <div className="st-title"><h2>요일과 시간대별 집중 시간</h2><span className="muted">{shortDate(end)}까지의 기록</span></div>
          <div className="pattern">
            <div>
              <h3>요일별 평균 집중</h3>
              <div className="week-bars" role="img" aria-label={week.map((m, i) => `${DAYS[i]} ${hm(m)}`).join(', ')}>
                {week.map((m, i) => (
                  <div key={i} className={m === weekMax ? 'is-best' : ''}>
                    <span>{m ? hm(m) : ''}</span>
                    <i style={{height: `${m / weekMax * 100}%`}} />
                    <small>{DAYS[i]}</small>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h3>시간대별 집중</h3>
              <div className="hour-strip" role="img" aria-label={peak ? `가장 많이 집중하는 시간 ${clockWord(peak.start * 60)}부터 4시간` : '기록 없음'}>
                {hourly.map((m, h) => (
                  <span key={h} title={`${h}시 · 누적 ${hm(m)}`} style={{opacity: 0.1 + 0.9 * (m / hourMax)}}
                    className={peak && (h - peak.start + 24) % 24 < 4 ? 'is-peak' : ''} />
                ))}
              </div>
              <div className="hour-ticks" aria-hidden="true">{[0, 6, 12, 18, 24].map(h => <span key={h}>{h}시</span>)}</div>
              {peak && <p className="muted">{clockWord(peak.start * 60)}부터 4시간 동안 집중 기록의 {peak.share}%가 몰려 있어요.</p>}
            </div>
          </div>
        </section>
      )}

      </details>

      <details className="st-card st-log">
        <summary>공부 시간 입력</summary>
        {candidates.length ? (
          <form className="log-form" onSubmit={e => {
            e.preventDefault();
            const value = Math.round(Number(amount));
            if (!chosen || !validDate(logDate) || logDate > now || !(value > 0 && value <= 1440)) return;
            onLog(chosen, logDate, value);
            if (!period.dates.includes(logDate)) go(logDate);
            setAmount('');
          }}>
            <Select aria-label="공부 항목" value={chosen?.id} onChange={e => setTarget(e.target.value)}>
              {candidates.map(x => <option key={x.id} value={x.id}>{x.title}</option>)}
            </Select>
            <input type="date" aria-label="공부한 날짜" value={logDate} max={now} onChange={e => setLogDate(e.target.value)} />
            <input type="number" aria-label="공부한 시간(분)" min={1} max={1440} placeholder="분" value={amount} onChange={e => setAmount(e.target.value)} />
            <button type="submit" className="primary small" disabled={busy || !amount}>더하기</button>
          </form>
        ) : <p className="muted">‘{name('공부')}’ 분류에 일정을 추가하면 여기에서 공부 시간을 기록할 수 있어요.</p>}
      </details>
    </div>
  );
}
