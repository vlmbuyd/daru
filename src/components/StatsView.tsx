import React, {useState} from 'react';
import {addDays, categoryName, mondayOf, shortDate, today, type Item} from '../domain';

const fmt = (m: number) => m >= 60 ? `${Math.floor(m / 60)}시간${m % 60 ? ` ${m % 60}분` : ''}` : `${m}분`;

type Props = {items: Item[]; busy: boolean; onLog: (item: Item, date: string, minutes: number) => void};

/** Actual study time from records only. Nothing is estimated from plans. */
export function StatsView({items, busy, onLog}: Props) {
  const [offset, setOffset] = useState(0);
  const base = today();
  const monday = addDays(mondayOf(base), 7 * offset);
  const days = Array.from({length: 7}, (_, i) => addDays(monday, i));
  const totals = days.map(d => items.reduce((sum, x) => sum + (x.studyLog?.[d] ?? 0), 0));
  const sum = totals.reduce((a, b) => a + b, 0);
  const planned = items.filter(x => categoryName(x.category) === '공부' && x.time && days.includes(x.date)).reduce((s, x) => s + x.duration, 0);
  const peak = Math.max(1, ...totals);
  const byItem = items
    .map(x => ({item: x, minutes: days.reduce((s, d) => s + (x.studyLog?.[d] ?? 0), 0)}))
    .filter(r => r.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes);
  const weeks = Array.from({length: 4}, (_, i) => {
    const start = addDays(monday, -7 * (3 - i));
    const total = Array.from({length: 7}, (_, j) => addDays(start, j)).reduce((s, d) => s + items.reduce((t, x) => t + (x.studyLog?.[d] ?? 0), 0), 0);
    return {start, total};
  });
  const weekPeak = Math.max(1, ...weeks.map(w => w.total));

  const candidates = items.filter(x => x.kind !== 'note' && (categoryName(x.category) === '공부' || x.studyLog)).sort((a, b) => a.title.localeCompare(b.title));
  const [target, setTarget] = useState('');
  const [logDate, setLogDate] = useState(base);
  const [amount, setAmount] = useState('');
  const chosen = candidates.find(x => x.id === target) ?? candidates[0];

  return (
    <div className="stats">
      <header className="stats-head">
        <div>
          <h1>공부 시간</h1>
          <p className="muted">{shortDate(monday)} – {shortDate(days[6])}</p>
        </div>
        <div className="seg">
          <button type="button" className="icon-button" aria-label="지난 주 기록" onClick={() => setOffset(offset - 1)}>‹</button>
          <button type="button" className="ghost small" disabled={offset === 0} onClick={() => setOffset(0)}>이번 주</button>
          <button type="button" className="icon-button" aria-label="다음 주 기록" disabled={offset === 0} onClick={() => setOffset(offset + 1)}>›</button>
        </div>
      </header>

      <div className="metrics">
        <div><span>실제 기록</span><strong>{fmt(sum)}</strong></div>
        <div><span>시간표에 잡은 공부</span><strong>{fmt(planned)}</strong><small>예정 · 실제와 별도</small></div>
      </div>

      <div className="bars" role="img" aria-label={`요일별 실제 공부 시간: ${days.map((d, i) => `${'월화수목금토일'[i]} ${totals[i]}분`).join(', ')}`}>
        {totals.map((v, i) => (
          <div key={days[i]} className={days[i] === base ? 'is-today' : ''}>
            <span>{v ? fmt(v) : ''}</span>
            <i style={{height: `${(v / peak) * 100}%`}} />
            <small>{'월화수목금토일'[i]}</small>
          </div>
        ))}
      </div>
      {!sum && <p className="empty-note"><b>실제 기록 없음</b> · 아래에서 기록하거나 항목의 세부 설정에서 공부한 날짜와 시간을 적어 주세요.</p>}

      <section className="stats-section" aria-label="기록 추가">
        <h2>기록 추가</h2>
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
            <input type="date" aria-label="공부한 날짜" value={logDate} max={base} onChange={e => setLogDate(e.target.value)} />
            <input type="number" aria-label="공부한 시간(분)" min={1} max={1440} placeholder="분" value={amount} onChange={e => setAmount(e.target.value)} />
            <button type="submit" className="primary small" disabled={busy || !amount}>더하기</button>
          </form>
        ) : <p className="muted">분류를 ‘공부’로 지정한 항목이 생기면 여기서 바로 기록할 수 있어요.</p>}
      </section>

      {byItem.length > 0 && (
        <section className="stats-section" aria-label="항목별 기록">
          <h2>항목별</h2>
          <ul className="by-item">
            {byItem.map(r => <li key={r.item.id}><span>{r.item.title}</span><b>{fmt(r.minutes)}</b></li>)}
          </ul>
        </section>
      )}

      <section className="stats-section" aria-label="최근 4주 추세">
        <h2>최근 4주</h2>
        <ul className="trend">
          {weeks.map(w => (
            <li key={w.start}><span>{shortDate(w.start)} 주</span><i style={{width: `${(w.total / weekPeak) * 100}%`}} /><b>{w.total ? fmt(w.total) : '기록 없음'}</b></li>
          ))}
        </ul>
      </section>
    </div>
  );
}
