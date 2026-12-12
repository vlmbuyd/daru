import React, {useCallback, useEffect, useRef, useState, lazy, Suspense} from 'react';
import type {Session} from '@supabase/supabase-js';
const App = lazy(() => import('../App').then(m => ({default: m.App})));
import {useModalFocus} from '../useModalFocus';
import {emptyProfile} from '../profile';
import {defaultPrefs, PREFS_KEY} from '../prefs';
import {dailyKeys} from '../daily';
import {cloudClient, initializeCloud, cloudConfig, setCloudAccountActive, cloudAIAvailable} from '../cloud/client';
import {readLoginProviders, type LoginProvider, type LoginStatus} from '../cloud/providers';
import {CloudLogin} from './CloudLogin';
import {captureSnapshot, prepareCloudWorkspace, startSync, useSyncStatus} from '../cloud/sync';
import {setWorkspaceScope, workspaceScope, workspaceStorage} from '../workspaceStorage';
import {getPersona, savePersona} from '../persona';
import {PlopLanding, PlopOnboarding, PersonaEditor} from './PlopWelcome';
import {Mascot, MASCOT_TINTS} from './Mascot';

export function PlopRoot() {
  const desktop=!!window.daru;
  const [ready,setReady]=useState(desktop), [session,setSession]=useState<Session|null>(null);
  const [providers,setProviders]=useState<LoginProvider[]>([]), [loginStatus,setLoginStatus]=useState<LoginStatus>('checking');
  const [demo,setDemo]=useState(location.hash==='#try'), [onboard,setOnboard]=useState(false), [account,setAccount]=useState(false), [busy,setBusy]=useState(false), [error,setError]=useState('');
  const [linked,setLinked]=useState(''), [persona,setPersona]=useState(getPersona), [copied,setCopied]=useState(false);
  const stopSync=useRef<(()=>void)|null>(null), sync=useSyncStatus();
  const renderedScope=useRef<string|null>(null);
  const accountRef=useRef<HTMLElement>(null);
  const closeAccount=useCallback(()=>setAccount(false),[]);
  useModalFocus(accountRef,account&&!onboard,closeAccount);
  useEffect(()=>{
    let alive=true, generation=0, unsubscribe=()=>{};
    const apply=async(value:Session|null)=>{
      if(!alive)return;
      const turn=++generation, active=()=>alive&&turn===generation;
      if(!desktop)setReady(false);
      setCloudAccountActive(!!value&&!demo);
      stopSync.current?.();stopSync.current=null;
      if(!desktop) {
        const next=demo?`demo.${demoId()}`:value?value.user.id:'visitor';
        // A reload also disposes pending chat jobs and undo closures from that account.
        if(renderedScope.current && renderedScope.current!==`plop.workspace.${next}.`){location.reload();return;}
        setWorkspaceScope(next);
      }
      if(!desktop&&value&&!demo){try{await prepareCloudWorkspace(value.user.id,active);}catch{if(!active())return;setError('동기화 연결을 확인하지 못했어요. 새로고침해서 다시 시도해 주세요.');setReady(false);return;}if(!active())return;}
      if(!desktop){await prepareFirstWebVisit();if(!active())return;}
      if(!desktop&&cloudAIAvailable()&&!workspaceStorage.getItem('daru.agent.choice'))workspaceStorage.setItem('daru.agent.choice',JSON.stringify({provider:'cloud',model:'plop'}));
      setError('');
      setSession(value);setPersona(getPersona());setOnboard(!desktop && !getPersona().onboarded);setReady(true);
      if(value && !demo){const owner=workspaceStorage.getItem('plop.cloud.owner');setLinked(owner||''); if(!desktop||owner===value.user.id)stopSync.current=startSync(value.user.id);}
    };
    void initializeCloud().then(async client=>{
      if(!alive)return;
      void refreshLoginProviders(()=>alive);
      if(!client){apply(null);return;}
      const {data:listener}=client.auth.onAuthStateChange((event,value)=>{if(event==='SIGNED_IN'||event==='SIGNED_OUT'){
        generation++;stopSync.current?.();stopSync.current=null;
        queueMicrotask(()=>void apply(value));
      }});
      unsubscribe=()=>listener.subscription.unsubscribe();if(!alive)unsubscribe();
      const {data}=await client.auth.getSession();if(generation===0)await apply(data.session);
    }).catch(()=>{setLoginStatus('unavailable');setReady(true);setError('로그인 연결을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.');});
    return()=>{alive=false;generation++;unsubscribe();stopSync.current?.();};
  },[demo,desktop]);
  useEffect(()=>{const open=()=>{setPersona(getPersona());setAccount(true);void refreshLoginProviders();};window.addEventListener('plop-account',open);return()=>window.removeEventListener('plop-account',open);},[]);
  async function refreshLoginProviders(active:()=>boolean=()=>true){
    const config=cloudConfig();
    if(!config){if(active()){setProviders([]);setLoginStatus('unconfigured');}return;}
    setLoginStatus('checking');setProviders([]);
    const enabled=await readLoginProviders(config.url,config.publishableKey);
    if(active()){setProviders(enabled||[]);setLoginStatus(enabled?'ready':'unavailable');}
  }
  async function login(provider:LoginProvider){
    if(!providers.includes(provider))return;
    const client=cloudClient();if(!client)return;setBusy(true);setError('');
    try{
      if(desktop){
        if(!window.daru?.beginCloudLogin || !window.daru.openCloudLogin)throw Error('웹에서 먼저 로그인해 주세요.');
        const redirectTo=await window.daru.beginCloudLogin();
        const {data,error}=await client.auth.signInWithOAuth({provider,options:{redirectTo,skipBrowserRedirect:true}});
        if(error||!data.url)throw error||Error();
        const code=await window.daru.openCloudLogin(data.url);
        const exchanged=await client.auth.exchangeCodeForSession(code);if(exchanged.error)throw exchanged.error;
      }else{
        const {error}=await client.auth.signInWithOAuth({provider,options:{redirectTo:location.origin+'/'}});if(error)throw error;
      }
    }catch{setError('로그인하지 못했어요. 창을 닫았다면 다시 시도해 주세요.');}finally{setBusy(false);}
  }
  function enterDemo(){setWorkspaceScope(`demo.${demoId()}`);setOnboard(true);setDemo(true);location.hash='try';}
  async function logout(){setBusy(true);stopSync.current?.();stopSync.current=null;const result=await cloudClient()?.auth.signOut({scope:'local'});setBusy(false);if(result?.error){setError('로그아웃하지 못했어요. 다시 시도해 주세요.');return;}location.href=location.pathname;}
  async function connect(){
    if(!session)return;setBusy(true);setError('');
    try{
      // Always keep a local pre-link backup; connecting never deletes local records.
      workspaceStorage.setItem('plop.cloud.before-link',JSON.stringify(await captureSnapshot()));
      workspaceStorage.setItem('plop.cloud.owner',session.user.id);setLinked(session.user.id);
      stopSync.current?.();stopSync.current=startSync(session.user.id);
    }catch{setError('백업을 만들지 못해 연결하지 않았어요. 저장 공간을 확인해 주세요.');}finally{setBusy(false);}
  }
  function disconnect(){stopSync.current?.();stopSync.current=null;workspaceStorage.removeItem('plop.cloud.owner');setLinked('');}
  function downloadBackup(){void captureSnapshot().then(value=>{const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='plop-backup.json';a.click();URL.revokeObjectURL(url);setCopied(true);});}
  if(!ready)return <main className="plop-loading"><Mascot size={64} mood="thinking"/><p>{error||'하루를 준비하고 있어요.'}</p>{error&&<button onClick={()=>location.reload()}>다시 연결하기</button>}</main>;
  if(!desktop&&!session&&!demo)return <PlopLanding providers={providers} loginStatus={loginStatus} onRetry={()=>void refreshLoginProviders()} busy={busy} error={error} onLogin={p=>void login(p)} onDemo={enterDemo}/>;
  if((!desktop||onboard&&account)&&onboard)return <PlopOnboarding demo={demo} onDone={()=>{setOnboard(false);setAccount(false);}} onExit={()=>{if(demo){location.hash='';setDemo(false);}else{savePersona({...getPersona(),onboarded:true});setOnboard(false);setAccount(false);}}}/>;
  renderedScope.current=workspaceScope();
  return <><div style={{display:'contents'}} inert={account}><Suspense fallback={<main className="plop-loading">하루를 열고 있어요.</main>}><App key={desktop?'desktop':session?.user.id||'demo'} initialSection={desktop?'calendar':'chat'}/></Suspense></div>{demo&&<div className="plop-demo-bar"><span>체험 공간</span><button onClick={()=>{location.hash='';setDemo(false);}}>로그인하고 시작하기 →</button></div>}{account&&<div className="modal-backdrop plop-account-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setAccount(false);}}><section ref={accountRef} role="dialog" aria-modal="true" aria-label="나의 plop" className="plop-account"><header><h2>나의 plop</h2><button aria-label="닫기" onClick={()=>setAccount(false)}>×</button></header><div className="account-persona"><Mascot size={84} tint={MASCOT_TINTS[persona.tint]} shape={persona.shape} material={persona.material}/><PersonaEditor value={persona} onChange={p=>{setPersona(p);savePersona(p);}}/></div><section className="plop-account-sync"><h3>어디서든 이어서</h3>{session?<><p>{session.user.email||'연결한 계정'}</p><p role="status">{sync.message}</p>{desktop&&linked!==session.user.id?<><p>이 Mac의 일정과 기억, 비서 설정을 계정에 합칩니다. 연결 전 기록도 이 Mac에 보관해요.</p><button className="plop-primary" disabled={busy} onClick={()=>void connect()}>연결하고 동기화</button></>:desktop?<button onClick={disconnect}>동기화 연결 끊기</button>:null}<button onClick={()=>void logout()} disabled={busy}>로그아웃</button></>:<><p>Google 또는 카카오 계정으로 로그인하면 웹과 Mac의 일정을 이어서 쓸 수 있어요.</p><div className="plop-login"><CloudLogin providers={providers} status={loginStatus} busy={busy} onLogin={p=>void login(p)} onRetry={()=>void refreshLoginProviders()}/></div></>}{error&&<p role="alert">{error}</p>}</section><div className="plop-account-actions"><button onClick={downloadBackup}>{copied?'백업을 내려받았어요':'내 기록 내려받기'}</button><button onClick={()=>setOnboard(true)}>비서 소개 다시 보기</button></div></section></div>}</>;
}
function demoId(){let id=sessionStorage.getItem('plop.demo.id');if(!id){id=crypto.randomUUID();sessionStorage.setItem('plop.demo.id',id);}return id;}

async function prepareFirstWebVisit(){
  if(workspaceStorage.getItem('daru.preview.profile.v1'))return;
  const profile=emptyProfile();
  for(const key of dailyKeys)profile.daily.slots[key].on=false;
  profile.routines=profile.routines.map(r=>({...r,on:false}));
  workspaceStorage.setItem('daru.preview.profile.v1',JSON.stringify(profile));
  if(!workspaceStorage.getItem(PREFS_KEY)){const prefs=defaultPrefs();prefs.morning.enabled=false;workspaceStorage.setItem(PREFS_KEY,JSON.stringify(prefs));}
}
