import React, {useState} from 'react';
import {addDays,today,type Item} from './domain';

const paths = {
 calendar:'M3 5h18v16H3z M3 10h18 M7 3v4 M17 3v4 M9 10v11 M15 10v11',
 today:'M3 5h18v16H3z M3 10h18 M7 3v4 M17 3v4 M9 15l2 2 4-4',
 month:'M3 5h18v16H3z M3 10h18 M7 3v4 M17 3v4 M8 14h1 M14 14h1 M8 17h1 M14 17h1',
 agenda:'M8 6h13 M8 12h13 M8 18h13 M3 6h1 M3 12h1 M3 18h1',
 stats:'M4 20V12h3v8z M10 20V8h3v12z M16 20V4h3v16z',
 settings:'M3 7h6m4 0h8 M3 17h11m4 0h3 M9 4h4v6H9z M14 14h4v6h-4z',
 chat:'M4 4h16v12H9l-5 4z'
};
export function Icon({name}:{name:keyof typeof paths}){
 return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}

export function StudyWeek({items}:{items:Item[]}){
 const [offset,setOffset]=useState(0);
 const base=today(), monday=addDays(base,-((new Date(base+'T12:00:00Z').getUTCDay()+6)%7)+7*offset);
 const days=Array.from({length:7},(_,i)=>addDays(monday,i));
 const totals=days.map(d=>items.reduce((sum,x)=>sum+(x.studyLog?.[d]??0),0));
 const planned=items.filter(x=>x.category==='공부'&&x.time&&days.includes(x.date)).reduce((sum,x)=>sum+x.duration,0);
 const sum=totals.reduce((a,b)=>a+b,0);
 return <section className="study-week"><header><div><h2>공부 시간</h2><p>{monday} – {days[6].slice(5)}</p></div><div><button aria-label="지난 주 기록" onClick={()=>setOffset(offset-1)}>‹</button><button aria-label="다음 주 기록" disabled={offset===0} onClick={()=>setOffset(offset+1)}>›</button></div></header><div className="metrics"><div>기록한 시간<strong>{sum}분</strong></div><div>예정 시간<strong>{planned}분</strong></div></div><div className="week-bars">{totals.map((v,i)=><div key={days[i]}><span>{v}분</span><i style={{height:(v/Math.max(1,...totals))*85+2}}/><small>{'월화수목금토일'[i]}</small></div>)}</div>{!sum&&<p><b>실제 기록 없음</b> · 항목의 세부 설정에서 공부한 날짜와 시간을 기록하세요.</p>}</section>;
}
