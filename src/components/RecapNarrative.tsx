import {askCloud, cloudAIAvailable} from '../cloud/client';
import {routineIcon} from '../daily';
import {workspaceStorage as localStorage} from '../workspaceStorage';
import React, {useEffect, useMemo, useState} from 'react';
import {useChoice, optionKey} from '../modelChoice';
import {retrospective, narrativeRecap, type Scope} from '../insights';
import {type Item, type CategoryColors, type CategoryLabels, categoryLabel} from '../domain';

export function recapEvidence(items:Item[],dates:string[],now:string,palette:CategoryColors,labels:CategoryLabels,scope:Scope) {
  const report=(days:string[], limit=scope==='year'?35:24)=>{
    const r=retrospective(items,days.filter(d=>d<=now),now,palette);
    return {completed:r.completed,activeDays:r.completedDays,activities:r.highlights.slice(0,limit).map(x=>({theme:x.title,area:categoryLabel(x.category || '미분류',labels),completed:x.done,days:x.days.size,first:x.date,last:x.lastDate,scheduledMinutesCompleted:x.timed,loggedMinutes:x.logged}))};
  };
  const buckets=[...new Set(dates.filter(d=>d<=now).map(d=>scope==='year'?d.slice(0,7):Math.floor((Number(d.slice(-2))-1)/7).toString()))];
  const covered=new Set(dates.filter(d=>d<=now));
  const open_work=items.filter(x=>covered.has(x.date)&&!x.done&&x.kind==='task'&&!x.routine&&!routineIcon(x)).slice(0,12).map(x=>({title:x.title,area:categoryLabel(x.category || '미분류',labels),status:'not_marked_complete'}));
  return {open_work,period:{scope,from:dates[0],to:dates.at(-1),asOf:now},total:report(dates),flow:buckets.map(b=>({period:b,...report(dates.filter(d=>(scope==='year'?d.slice(0,7):Math.floor((Number(d.slice(-2))-1)/7).toString())===b),5)}))};
}
/** Normalize legacy one-block output too, so every model remains readable. */
export function recapParagraphs(text: string) {
  return text.split(/\n+/).map(x=>x.trim()).filter(Boolean).flatMap(p=>{
    if(p.length<180)return [p];
    const sentences=p.match(/[^.!?]+[.!?]+(?:[”’"']|$)?|[^.!?]+$/g) || [p];
    const groups:string[]=[];
    for(let i=0;i<sentences.length;i+=2)groups.push(sentences.slice(i,i+2).join('').trim());
    return groups;
  });
}
export function readRecap(raw:string) {
  const clean=raw.replace(/^```(?:json)?\s*|\s*```$/g,'').trim();
  try {
    const parsed=JSON.parse(clean);
    const text=Array.isArray(parsed.paragraphs)?parsed.paragraphs.filter((p:unknown)=>typeof p==='string').slice(0,4).join('\n\n'):typeof parsed.message==='string'?parsed.message:'';
    return text.trim().slice(0,2400);
  }catch{return clean.startsWith('{')?'':clean.slice(0,2400);}
}
const cacheKey='daru.recaps.v3';
function hash(s:string){let n=2166136261;for(let i=0;i<s.length;i++)n=Math.imul(n^s.charCodeAt(i),16777619);return (n>>>0).toString(36);}
export function RecapNarrative({items,dates,now,palette,labels,scope}:{items:Item[];dates:string[];now:string;palette:CategoryColors;labels:CategoryLabels;scope:Scope}) {
  const choice=useChoice();
  const evidence=useMemo(()=>recapEvidence(items,dates,now,palette,labels,scope),[items,dates.join(','),now,palette,labels,scope]);
  const payload=JSON.stringify(evidence),key=hash(optionKey(choice)+payload);
  const [result,setResult]=useState<{key:string;text:string}>();
  const [state,setState]=useState('');
  const [retry,setRetry]=useState(0);
  const available = choice.provider==='cloud' ? cloudAIAvailable() : choice.provider!=='local' && !!window.daru?.askRecap;
  useEffect(()=>{
    setState('');let alive=true;const requestId=crypto.randomUUID(), controller=new AbortController();
    try{const cached=JSON.parse(localStorage.getItem(cacheKey)||'{}')[key];if(typeof cached==='string'){setResult({key,text:cached});return;}}catch{}
    if(!available||!evidence.total.activities.length)return;
    const timer=setTimeout(()=>{
      setState('기록의 흐름을 읽고 있어요…');
      const request=choice.provider==='cloud'?askCloud([{role:'user',content:payload}],controller.signal,'recap'):window.daru!.askRecap!(choice.provider as 'claude'|'chatgpt',choice.model,payload,requestId);
      void request.then(raw=>{
        if(!alive)return;const text=readRecap(raw);if(!text)throw Error('empty');
        setResult({key,text});setState('');
        try{const cache=JSON.parse(localStorage.getItem(cacheKey)||'{}');cache[key]=text;localStorage.setItem(cacheKey,JSON.stringify(Object.fromEntries(Object.entries(cache).slice(-12))));}catch{}
      }).catch(()=>{if(alive)setState('AI 회고를 불러오지 못해 기록 요약을 보여 드려요.');});
    },700);
    return ()=>{alive=false;controller.abort();clearTimeout(timer);void window.daru?.cancelAgent?.(requestId);};
  },[key,retry,available]);
  const lines=result?.key===key?recapParagraphs(result.text):narrativeRecap(retrospective(items,dates,now,palette));
  return <div className="rv-narrative" aria-live="polite">
    {lines.map((line,i)=><p key={i}>{line}</p>)}
    {state&&<small className="muted">{state}</small>}
    {available&&<button type="button" className="link recap-refresh" disabled={state.includes('읽고')} onClick={()=>{try{const c=JSON.parse(localStorage.getItem(cacheKey)||'{}');delete c[key];localStorage.setItem(cacheKey,JSON.stringify(c));}catch{}setRetry(n=>n+1);}}>회고 다시 정리</button>}
  </div>;
}
