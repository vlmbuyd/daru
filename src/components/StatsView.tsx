import React, {useMemo, useState} from 'react';
import {addDays, categories, categoryKey, categoryLabel, categoryName, isCustomCategory, longDate, mondayOf, rangeProgress, shortDate, today, type CategoryColors, type CategoryLabels, type Item} from '../domain';
import {
  clockWord, entriesOf, focusByDate, focusLevel, focusStreak, FOCUS, hm, hourPattern, hours, peakWindow,
  periodOf, shiftPeriod, summarize, topTopics, weekdayPattern, type Scope,
} from '../insights';
import {Icon} from './Icon';

type Props = {items: Item[]; palette: CategoryColors; categoryLabels: CategoryLabels; busy: boolean; onLog: (item: Item, date: string, minutes: number) => void};

const SCOPES: [Scope, string][] = [['week', '주'], ['month', '월'], ['year', '년']];
const DAYS = ['월', '화', '수', '목', '금', '토', '일'];

/**
 * Where the time went, from what was actually done: focus time by category, its flow
 * over the period, a year of grass, and the habits the whole history shows.
 */
export function StatsView({items, palette, categoryLabels, busy, onLog}: Props) {
  const now = today();
  const [scope, setScope] = useState<Scope>('month');
  const [anchor, setAnchor] = useState(now);
  const period = periodOf(scope, anchor, now);
  const entries = useMemo(() => entriesOf(items).map(entry => ({...entry, category: categoryKey(entry.category, palette)})), [items, palette]);
  const cur = summarize(entries, period.dates, now);
  const prev = summarize(entries, period.prev, now);
  const byDate = useMemo(() => focusByDate(entries), [entries]);
  const streak = useMemo(() => focusStreak(byDate, now), [byDate, now]);
  const last = period.dates[period.dates.length - 1];
  const end = last < now ? last : now;
  const week = useMemo(() => weekdayPattern(entries, now), [entries, now]);
  const hourly = useMemo(() => hourPattern(entries, now), [entries, now]);
  const peak = peakWindow(hourly);
  const topics = topTopics(entries, period.dates);
  const done = rangeProgress(items, period.dates.filter(d => d <= now));
  const color = (name: string) => palette[name] ?? (categories as CategoryColors)[name] ?? categories.미분류;
  const name = (key: string) => categoryLabel(key, categoryLabels);
  const cats = [...FOCUS, ...Object.keys(palette).filter(isCustomCategory)].filter(c => cur.byCategory[c] || prev.byCategory[c]);

  const title = scope === 'week' ? `${shortDate(period.dates[0])} – ${shortDate(period.dates[6])}`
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
      return {key: d, label: scope === 'week' ? DAYS[i] : String(n), tick: scope === 'week' || n === 1 || n % 5 === 0, byCategory: s.byCategory, total: s.focus, today: d === now};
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
  const [logDate, setLogDate] = useState(now);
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
              <button key={s} type="button" aria-pressed={scope === s} onClick={() => { setScope(s); setAnchor(now); }}>{label}</button>
            ))}
          </div>
          <button type="button" className="icon-button" aria-label="이전 기간" onClick={() => setAnchor(a => shiftPeriod(scope, a, -1))}><Icon name="left" /></button>
          <button type="button" className="ghost small" disabled={period.current} onClick={() => setAnchor(now)}>오늘</button>
          <button type="button" className="icon-button" aria-label="다음 기간" disabled={period.current} onClick={() => setAnchor(a => shiftPeriod(scope, a, 1))}><Icon name="right" /></button>
        </div>
      </header>

      {!entries.length && <p className="empty-note">시간이 정해진 일정을 완료하거나 공부 시간을 입력하면 기록이 여기에 표시돼요.</p>}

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
        <div className="st-title"><h2>{scope === 'year' ? '월별' : '날짜별'} 집중 시간</h2></div>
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
          <div className="st-title"><h2>요일과 시간대별 집중 시간</h2><span className="muted">전체 기록 기준</span></div>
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
            if (!chosen || !logDate || !(value > 0 && value <= 1440)) return;
            onLog(chosen, logDate, value);
            setAmount('');
          }}>
            <select aria-label="공부 항목" value={chosen?.id} onChange={e => setTarget(e.target.value)}>
              {candidates.map(x => <option key={x.id} value={x.id}>{x.title}</option>)}
            </select>
            <input type="date" aria-label="공부한 날짜" value={logDate} max={now} onChange={e => setLogDate(e.target.value)} />
            <input type="number" aria-label="공부한 시간(분)" min={1} max={1440} placeholder="분" value={amount} onChange={e => setAmount(e.target.value)} />
            <button type="submit" className="primary small" disabled={busy || !amount}>더하기</button>
          </form>
        ) : <p className="muted">‘{name('공부')}’ 분류에 일정을 추가하면 여기에서 공부 시간을 기록할 수 있어요.</p>}
      </details>
    </div>
  );
}
