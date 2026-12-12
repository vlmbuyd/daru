import React, {useEffect, useState} from 'react';
import {Mascot, MASCOT_TINTS} from './Mascot';
import {getPersona, savePersona, type Persona} from '../persona';
import {blank, today, type Item} from '../domain';
import {classify} from '../rules';
import {storage, profileStore} from '../storage';
import {categoryLabel} from '../domain';
import {groupLabels} from '../categoryGroups';
import {pushChat} from '../chatStore';
import {useImeEnter} from '../useImeEnter';

export function PlopMark() {return <a className="plop-wordmark" href="/" aria-label="plop 홈">plop<span aria-hidden="true">.</span></a>;}
export function Pond({persona, children}: {persona?: Persona; children?: React.ReactNode}) {
  const p = persona || getPersona();
  return <div className="plop-pond"><div className="plop-orbit orbit-one"/><div className="plop-orbit orbit-two"/><div className="plop-orbit orbit-three"/><div className="pond-friend"><Mascot size={180} tint={MASCOT_TINTS[p.tint]} shape={p.shape} material={p.material} mood="happy"/></div>{children}</div>;
}
type LoginProps = {onLogin: (provider:'google'|'kakao') => void; busy: boolean; error: string; configured: boolean; onDemo: () => void};
export function PlopLanding({onLogin,busy,error,configured,onDemo}: LoginProps) {
  const [thought,setThought] = useState(''), [dropped,setDropped] = useState<string[]>(['금요일 발표 준비','엄마 생신 선물','읽고 싶었던 책']);
  const drop = () => {if(!thought.trim())return; setDropped(rows => [...rows.slice(-3),thought.trim().slice(0,60)]); setThought('');};
  const ime = useImeEnter(drop);
  return <main className="plop-site">
    <header className="plop-site-nav"><PlopMark/><nav aria-label="사이트 메뉴"><a href="#how">어떻게 도와주나요?</a><a href="https://github.com/vlmbuyd/plop/releases/latest">Mac 앱 받기 ↗</a><a className="plop-small-link" href="#start">시작하기</a></nav></header>
    <section className="plop-hero">
      <div className="hero-copy"><span className="plop-eyebrow">머릿속에서, 하루 속으로</span><h1>일단,<br/><em>던져두세요.</em></h1><p>할 일도, 약속도, 문득 떠오른 생각도.<br/>당신의 AI 비서가 정리하고 함께 챙겨요.</p><a className="plop-primary" href="#start">나의 비서 만나기 <span>↗</span></a><button className="plop-text-button" onClick={onDemo}>로그인 없이 먼저 써보기 →</button></div>
      <div className="hero-play"><Pond>{dropped.map((x,i) => <div className={`pond-note note-${i % 4}`} key={x+i}>{x}<span>↘</span></div>)}</Pond><form className="plop-drop-input" onSubmit={e => {e.preventDefault();drop();}}><span aria-hidden="true">＋</span><input aria-label="생각 던져보기" value={thought} maxLength={100} placeholder="지금 떠오른 생각을 던져보세요" onChange={e=>setThought(e.target.value)} {...ime} onKeyDown={e=>{if(ime.onKeyDown(e))e.preventDefault();}}/><button aria-label="생각 던지기">↵</button></form><small>Enter를 누르면, 퐁당. 정리는 함께해요.</small></div>
    </section>
    <section className="plop-how" id="how"><div className="plop-section-intro"><span className="plop-eyebrow">정리부터 시작하지 않아도 돼요</span><h2>해야 할 일은 많아도,<br/>시작은 가볍게.</h2></div><div className="plop-steps"><article><span>01 / D R O P</span><h3>생각나는 대로 던지기</h3><p>문장을 다듬거나 분류를 고민하지 마세요. 입력한 생각을 할 일로 모아둬요.</p></article><article><span>02 / P L A N</span><h3>이야기하며 하루 만들기</h3><p>“오늘 이 중에 뭘 할까?” 비서와 이야기하고, 시간표에서 직접 옮겨보세요.</p></article><article><span>03 / R E M E M B E R</span><h3>잊지 않고 함께 챙기기</h3><p>다가오는 약속과 마감을 살피고, 지난 기록에서 당신이 보낸 시간을 돌아봐요.</p></article></div></section>
    <section id="start" className="plop-start"><div><span className="plop-eyebrow">작은 시작, 가벼워지는 하루</span><h2>당신의 비서는<br/>어떤 이름인가요?</h2><p>이름과 모습을 고르고, 첫 번째 생각을 던져보세요.</p></div><div className="plop-login"><button className="login-google" disabled={busy || !configured} onClick={()=>onLogin('google')}><b aria-hidden="true">G</b> Google로 시작하기</button><button className="login-kakao" disabled={busy || !configured} onClick={()=>onLogin('kakao')}><b aria-hidden="true">●</b> 카카오로 시작하기</button>{!configured && <p className="plop-login-note">로그인 연결을 준비 중이에요. 체험 공간은 지금 열어볼 수 있어요.</p>}{error && <p role="alert">{error}</p>}<small>로그인하면 일정과 비서 설정을 기기 간에 이어서 쓸 수 있어요.</small><button className="plop-text-button" onClick={onDemo}>먼저 체험하기 →</button></div></section>
    <footer className="plop-footer"><PlopMark/><span>생각을 던지면, 하루가 가벼워져요.</span><a href="/privacy.html">기록과 개인정보</a><a href="https://github.com/vlmbuyd/plop">프로젝트 보기 ↗</a></footer>
  </main>;
}

export function PersonaEditor({value,onChange}: {value:Persona; onChange:(value:Persona)=>void}) {
  const [name,setName] = useState(value.name), [editing,setEditing] = useState(false);
  useEffect(()=>{if(!editing)setName(value.name);},[value.name,editing]);
  return <div className="persona-editor">
    <label>비서의 이름<input value={name} maxLength={16} onFocus={()=>setEditing(true)} onChange={e=>setName(e.target.value)} onBlur={()=>{onChange({...value,name:name.trim()||value.name});setEditing(false);}} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)e.currentTarget.blur();}} placeholder="어떤 이름으로 부를까요?"/></label>
    <fieldset><legend>색</legend><div className="persona-swatches">{Object.entries(MASCOT_TINTS).map(([key,tint])=><button type="button" key={key} style={{background:tint.top}} aria-label={{mint:'민트',peach:'살구',sky:'하늘',lilac:'라일락'}[key]} aria-pressed={value.tint===key} onClick={()=>onChange({...value,tint:key as Persona['tint']})}>{value.tint===key?'✓':''}</button>)}</div></fieldset>
    <fieldset><legend>모양</legend><div className="persona-forms">{(['cloud','drop','pebble'] as const).map((shape,i)=><button type="button" key={shape} aria-pressed={value.shape===shape} onClick={()=>onChange({...value,shape})}><Mascot size={42} shape={shape} material={value.material} tint={MASCOT_TINTS[value.tint]}/><span>{['구름','물방울','조약돌'][i]}</span></button>)}</div></fieldset>
    <fieldset><legend>질감</legend><div className="persona-forms">{(['soft','glass','clay'] as const).map((material,i)=><button type="button" key={material} aria-pressed={value.material===material} onClick={()=>onChange({...value,material})}><Mascot size={42} shape={value.shape} material={material} tint={MASCOT_TINTS[value.tint]}/><span>{['보송','유리','찰흙'][i]}</span></button>)}</div></fieldset>
  </div>;
}

export function PlopOnboarding({demo=false,onDone,onExit}: {demo?:boolean;onDone:()=>void;onExit:()=>void}) {
  const [step,setStep] = useState(0), [persona,setPersona] = useState(getPersona), [name,setName] = useState('');
  const [text,setText] = useState(''), [rows,setRows] = useState<Item[]>([]), [busy,setBusy]=useState(false), [error,setError]=useState('');
  const add=()=>{const title=text.trim(); if(!title)return; const item={...blank(today()),title,kind:'task' as const,category:classify(title)}; setRows(xs=>[...xs,item]);setText('');};
  const ime=useImeEnter(add);
  async function finish(){if(busy)return;setBusy(true);try{const profile=await profileStore.read();if(name.trim())await profileStore.write({...profile,name:name.trim()});const current=await storage.read();await storage.write([...new Map([...current,...rows].map(x=>[x.id,x])).values()]);if(!getPersona().onboarded)pushChat({role:'agent',by:persona.name,proactive:true,routine:'plop-welcome',text:`${name.trim()?name.trim()+'님, ':''}저는 ${persona.name}이에요. ${rows.length?`방금 던진 ${rows.length}개의 일을 왼쪽에 모아뒀어요. `:''}“오늘 일정 정리해 줘”라고 이야기해 보세요. 시간표로 직접 끌어 원하는 시간에 놓아도 좋아요.`,chips:[{label:'오늘 일정 같이 정리하기',prompt:'오늘 할 일을 빈 시간에 배치해 줘'}]});savePersona({...persona,onboarded:true});onDone();}catch{setError('아직 저장하지 못했어요. 다시 눌러 주세요.');setBusy(false);}}
  return <main className="plop-onboarding"><header><PlopMark/><button className="plop-text-button" onClick={onExit}>{demo?'체험 끝내기':'나중에 설정하기'}</button></header>{demo&&<div className="plop-demo-label">체험 공간이에요. 기존 일정에 영향을 주지 않아요.</div>}<div className="onboarding-progress" aria-label={`${step+1} / 3단계`}>{[0,1,2].map(x=><i key={x} className={x<=step?'active':''}/>)}</div><div className="onboarding-body"><div className="onboarding-friend"><Pond persona={persona}/><p>{step===0?'저를 어떻게 불러주실 건가요?':step===1?`안녕하세요! 저는 ${persona.name || '플롭'}이에요.`:'이제 머릿속에만 두지 않아도 돼요.'}</p></div><section className="onboarding-content">
    {step===0?<><span className="plop-eyebrow">01 / 당신만의 비서</span><h1>우리, 이름부터<br/>정해볼까요?</h1><PersonaEditor value={persona} onChange={setPersona}/><button className="plop-primary" onClick={()=>{savePersona(persona);setStep(1);}} disabled={!persona.name.trim()}>이 모습이 좋아요 →</button></>:step===1?<><span className="plop-eyebrow">02 / 반가워요</span><h1>어떻게 불러드리면<br/>좋을까요?</h1><label className="onboarding-name">나의 이름<input autoFocus maxLength={30} placeholder="이름이나 별명을 알려주세요" value={name} onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing)setStep(2);}}/></label><p>떠오르는 일을 이야기해 주세요.<br/>함께 정리하고, 바쁜 날에도 챙길 것을 놓치지 않게 도울게요.</p><button className="plop-primary" onClick={()=>setStep(2)}>첫 번째 생각 던져보기 →</button><button className="plop-text-button" onClick={()=>setStep(0)}>이름과 모습 다시 고르기</button></>:<><span className="plop-eyebrow">03 / 첫 번째 plop</span><h1>{name?`${name}님, `:''}지금 떠오른<br/>일이 있나요?</h1><p>“책 읽기”, “발표 준비”처럼 짧아도 좋아요.<br/>Enter로 하나씩 던지면 할 일로 모아둘게요.</p><form onSubmit={e=>{e.preventDefault();add();}} className="plop-drop-input"><input autoFocus aria-label="첫 할 일" value={text} maxLength={200} placeholder="생각나는 일을 던져주세요" onChange={e=>setText(e.target.value)} {...ime} onKeyDown={e=>{if(ime.onKeyDown(e))e.preventDefault();}}/><button aria-label="할 일 던지기">↵</button></form><div className="onboarding-drops" aria-live="polite">{rows.map(x=><div className="plop-drop-row" key={x.id}><span className="drop-ripple"/><span>{x.title}</span><small>{categoryLabel(x.category||'미분류',groupLabels)}</small><button aria-label={`${x.title} 빼기`} onClick={()=>setRows(xs=>xs.filter(y=>y.id!==x.id))}>×</button></div>)}</div><p className="onboarding-help">오늘 할 일에 담아둘게요. 시간표로 드래그하거나 비서에게 “오늘 일정 정리해 줘”라고 이야기해 보세요.</p><button className="plop-primary" disabled={busy} onClick={()=>void finish()}>{busy?'저장하고 있어요…':rows.length?'함께 하루 시작하기 →':'먼저 둘러볼게요 →'}</button>{error&&<p role="alert">{error}</p>}</>}
  </section></div></main>;
}
