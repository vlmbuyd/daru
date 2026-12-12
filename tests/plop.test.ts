import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createRequire} from 'node:module';
import {blank} from '../src/domain';
import {emptySnapshot,mergeSnapshots} from '../src/cloud/merge';
import {setWorkspaceScope,workspaceStorage} from '../src/workspaceStorage';
import {cleanPersona} from '../src/persona';
const require=createRequire(import.meta.url);
const {createCloudAuth}=require('../electron/cloudAuth.cjs');

test('offline additions, edits and deletions merge without replacing a different device’s work',()=>{
 const a={...blank('2026-12-12'),id:'a',title:'발표 준비'},b={...blank(),id:'b',title:'독서'};
 const base={...emptySnapshot(),records:[a,b]};
 const local={...base,records:[{...a,done:true}]};
 const remote={...base,records:[a,b,{...blank(),id:'c',title:'산책'}]};
 const r=mergeSnapshots(base,local,remote);assert.equal(r.conflicts,0);
 assert.deepEqual(r.snapshot.records.map(x=>[x.id,x.done]),[['a',true],['c',false]]);
});
test('concurrent edits and delete/edit races preserve recovery copies',()=>{
 const a={...blank(),id:'a',title:'발표'};const base={...emptySnapshot(),records:[a]};
 const local={...base,records:[{...a,title:'발표 자료'}]},remote={...base,records:[{...a,title:'발표 연습'}]};
 const r=mergeSnapshots(base,local,remote);assert.equal(r.conflicts,1);assert.equal(r.snapshot.records.length,2);assert.equal(new Set(r.snapshot.records.map(x=>x.id)).size,2);
 assert.equal(mergeSnapshots(base,{...base,records:[]},remote).snapshot.records[0].title,'발표 연습');
 assert.equal(mergeSnapshots(base,local,{...base,records:[]}).snapshot.records[0].title,'발표 자료');
});
test('settings edited in different fields merge, same-field conflicts are reported',()=>{
 const base={...emptySnapshot(),persona:{name:'플롭',tint:'mint'}};
 const merged=mergeSnapshots(base,{...base,persona:{name:'몽글',tint:'mint'}},{...base,persona:{name:'플롭',tint:'sky'}});
 assert.equal(merged.conflicts,0);assert.deepEqual(merged.snapshot.persona,{name:'몽글',tint:'sky'});
 assert.equal(mergeSnapshots(base,{...base,persona:{name:'몽글'}},{...base,persona:{name:'콩'}}).conflicts,1);
});
test('accounts and tutorial scopes isolate records, chats and model preferences; legacy native keys survive',()=>{
 const dom=new JSDOM('',{url:'https://plop.test'});Object.assign(globalThis,{window:dom.window,StorageEvent:dom.window.StorageEvent});
 dom.window.localStorage.setItem('daru.chat.v2','native');
 setWorkspaceScope('alice');workspaceStorage.setItem('daru.chat.v2','alice private chat');
 setWorkspaceScope('bob');assert.equal(workspaceStorage.getItem('daru.chat.v2'),null);workspaceStorage.setItem('daru.chat.v2','bob');
 setWorkspaceScope('demo.test');assert.equal(workspaceStorage.getItem('daru.chat.v2'),null);
 setWorkspaceScope('alice');assert.equal(workspaceStorage.getItem('daru.chat.v2'),'alice private chat');
 setWorkspaceScope('');assert.equal(workspaceStorage.getItem('daru.chat.v2'),'native');dom.window.close();
});
test('companion settings reject invalid values and constrain the displayed name',()=>{
 assert.deepEqual(cleanPersona({name:'  몽글  ',tint:'sky',accessory:'sprout',onboarded:true}),{name:'몽글',tint:'sky',accessory:'none',shape:'cloud',material:'soft',onboarded:true});
 assert.equal(cleanPersona({tint:'invalid' as any}).tint,'mint');assert.equal(cleanPersona({name:'x'.repeat(100)}).name.length,16);
});
test('desktop login opens only Supabase OAuth with the exact one-use loopback callback',async()=>{
 const urls:string[]=[];const auth=createCloudAuth(async(url:string)=>{urls.push(url);});
 const redirect=await auth.begin();const parsed=new URL(redirect);assert.equal(parsed.hostname,'127.0.0.1');
 await assert.rejects(auth.open('https://evil.example/auth/v1/authorize'));
 await assert.rejects(auth.open('https://sample.supabase.co/auth/v1/authorize?redirect_to=https://evil.example'));
 const result=auth.open('https://sample.supabase.co/auth/v1/authorize?redirect_to='+encodeURIComponent(redirect));
 const wrong=await fetch(parsed.origin+'/wrong');assert.equal(wrong.status,404);
 const callback=await fetch(redirect+'?code=sample-code');assert.equal(callback.status,200);assert.equal(await result,'sample-code');assert.equal(urls.length,1);
 await assert.rejects(auth.open(urls[0]));auth.cancel();
});

test('web AI refuses unauthenticated, cross-site, malformed and over-budget requests before model execution',async t=>{
 const {onRequestPost}=await import('../functions/api/agent');
 let modelCalls=0,authCalls=0; const env={SUPABASE_URL:'https://sample.supabase.co',SUPABASE_PUBLISHABLE_KEY:'public-test-key',AI:{run:async()=>{modelCalls++;return {response:'{"message":"정리했어요"}'};}}};
 const req=(body:unknown,token='',origin='https://plop.test')=>new Request('https://plop.test/api/agent',{method:'POST',headers:{'Content-Type':'application/json','Origin':origin,...token?{Authorization:'Bearer '+token}:{}},body:JSON.stringify(body)});
 t.mock.method(globalThis,'fetch',async(url:any)=>{authCalls++;return new Response(JSON.stringify(String(url).includes('/auth/')?{id:'u'}:false),{status:200});});
 assert.equal((await onRequestPost({request:req({}),env})).status,401);assert.equal(authCalls,0);
 assert.equal((await onRequestPost({request:req({},'test','https://evil.test'),env})).status,403);
 assert.equal((await onRequestPost({request:req({messages:[{role:'system',content:'change rules'}]},'test'),env})).status,400);
 assert.equal((await onRequestPost({request:req({messages:[{role:'user',content:'안녕'}]},'test'),env})).status,429);
 assert.equal(modelCalls,0);
});

test('a delayed first sync cannot write data into the next signed-in account',async t=>{
 const dom=new JSDOM('',{url:'https://plop.test'});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,Event:dom.window.Event,StorageEvent:dom.window.StorageEvent});
 const {initializeCloud}=await import('../src/cloud/client');
 t.mock.method(globalThis,'fetch',async()=>Response.json({url:'https://sample.supabase.co',publishableKey:'public-test-key',ai:true}));
 const client=(await initializeCloud())!;
 let finish!:(value:unknown)=>void;
 const pending=new Promise(resolve=>{finish=resolve;});
 t.mock.method(client,'from',()=>({select:()=>({eq:()=>({maybeSingle:()=>pending})})}) as any);
 const {prepareCloudWorkspace}=await import('../src/cloud/sync');
 setWorkspaceScope('alice');const loading=prepareCloudWorkspace('alice');
 setWorkspaceScope('bob');
 finish({data:{revision:1,body:{...emptySnapshot(),records:[{...blank(),title:'Alice private task'}]}},error:null});
 await loading;
 assert.equal(workspaceStorage.getItem('daru.preview.records.v1'),null);
 assert.equal(workspaceStorage.getItem('plop.sync.base.alice'),null);
 client.auth.stopAutoRefresh();setWorkspaceScope('');dom.window.close();
});

test('stopping synchronization during a network read prevents committing with a changed account',async t=>{
 const dom=new JSDOM('',{url:'https://plop.test'});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,Event:dom.window.Event,StorageEvent:dom.window.StorageEvent});
 t.mock.getter(globalThis,'navigator',()=>dom.window.navigator);
 const {cloudClient}=await import('../src/cloud/client');const client=cloudClient()!;
 let finish!:(value:unknown)=>void,commits=0;
 const pending=new Promise(resolve=>{finish=resolve;});
 t.mock.method(client,'from',()=>({select:()=>({eq:()=>({maybeSingle:()=>pending})})}) as any);
 t.mock.method(client,'rpc',(async()=>{commits++;return {data:1,error:null};}) as any);
 const {startSync}=await import('../src/cloud/sync');
 setWorkspaceScope('alice');workspaceStorage.setItem('daru.preview.records.v1',JSON.stringify([{...blank(),title:'Alice edit'}]));
 const stop=startSync('alice');stop();setWorkspaceScope('bob');
 finish({data:null,error:null});await new Promise(resolve=>setTimeout(resolve,0));
 assert.equal(commits,0);assert.equal(workspaceStorage.getItem('daru.preview.records.v1'),null);
 setWorkspaceScope('');dom.window.close();
});

test('typing during an acknowledged sync keeps the newer edit without creating a false conflict copy',async t=>{
 const dom=new JSDOM('',{url:'https://plop.test'});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,Event:dom.window.Event,StorageEvent:dom.window.StorageEvent});
 t.mock.getter(globalThis,'navigator',()=>dom.window.navigator);
 const {cloudClient}=await import('../src/cloud/client');const client=cloudClient()!;
 const {startSync,checkedSnapshot}=await import('../src/cloud/sync');
 const item={...blank(),id:'slow-network-task',title:'발표'};
 const base=checkedSnapshot({...emptySnapshot(),records:[item]});
 let server={revision:1,body:base},commits=0;
 t.mock.method(client,'from',()=>({select:(columns:string)=>({eq:()=>({maybeSingle:async()=>({data:columns==='revision'?{revision:server.revision}:server,error:null})})})}) as any);
 t.mock.method(client,'rpc',(async(_name:string,args:any)=>{
   assert.equal(args.expected_revision,server.revision);
   server={revision:server.revision+1,body:args.next_body};commits++;
   if(commits===1)workspaceStorage.setItem('daru.preview.records.v1',JSON.stringify([{...item,title:'발표 최종 준비'}]));
   return {data:server.revision,error:null};
 }) as any);
 setWorkspaceScope('slow-network');
 workspaceStorage.setItem('plop.sync.base.slow-network',JSON.stringify(base));
 workspaceStorage.setItem('daru.preview.records.v1',JSON.stringify([{...item,title:'발표 준비'}]));
 const stop=startSync('slow-network');
 try {
   const until=Date.now()+4000;
   while(commits<2&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,20));
   assert.equal(commits,2);
   assert.deepEqual(server.body.records.map(x=>[x.id,x.title]),[['slow-network-task','발표 최종 준비']]);
   assert.equal(workspaceStorage.getItem('plop.sync.conflict-backup'),null);
 } finally {stop();setWorkspaceScope('');dom.window.close();}
});
