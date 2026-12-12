import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {menuPlacement} from '../src/useFloatingMenu';
import {recapEvidence,readRecap} from '../src/components/RecapNarrative';
import {blank} from '../src/domain';
const require=createRequire(import.meta.url);
const {careerReminders}=require('../electron/careerReminders.cjs');
const {checkMcp}=require('../electron/mcpHealth.cjs');
test('dropdown stays within the viewport and flips upward near the bottom',()=>{
 const r={left:1100,right:1240,top:700,bottom:740,width:140};
 const p=menuPlacement(r,240,320,1280,800);
 assert.equal(p.left,1032);assert.equal(p.top,374);assert.equal(p.width,240);
 const narrow=menuPlacement({...r,left:290,right:340},400,320,360,800);assert.equal(narrow.left,8);assert.equal(narrow.width,344);
});
test('career notices fire at 9 on D-3 and due day, dedupe across restarts, skip completed and expired',()=>{
 const x={...blank('2026-12-15'),id:'moa-job',deadline:true,title:'샘플 지원',dueTime:'18:00'};
 assert.equal(careerReminders([x],{date:'2026-12-12',minutes:539}).length,0);
 const a=careerReminders([x],{date:'2026-12-12',minutes:540});assert.equal(a.length,1);
 assert.equal(careerReminders([x],{date:'2026-12-12',minutes:700},JSON.parse(JSON.stringify({[a[0].key]:true}))).length,0);
 assert.equal(careerReminders([x],{date:'2026-12-14',minutes:600}).length,0);
 assert.equal(careerReminders([x],{date:'2026-12-15',minutes:600}).length,1);
 assert.equal(careerReminders([x],{date:'2026-12-15',minutes:1080}).length,0);
 assert.equal(careerReminders([{...x,done:true}],{date:'2026-12-12',minutes:600}).length,0);
});
test('recap evidence excludes future and unfinished work and returns prose without executing actions',()=>{
 const dates=['2026-12-11','2026-12-12','2026-12-13'];
 const items=[{...blank(dates[0],'10:00'),title:'완료한 작업',done:true},{...blank(dates[1]),title:'미완료'}, {...blank(dates[2]),title:'아직 미래',done:true}];
 const data=recapEvidence(items,dates,dates[1],{}, {},'month');
 assert.equal(data.total.completed,1);assert.equal(data.total.activities.length,1);
 assert.equal(data.total.activities[0].scheduledMinutesCompleted,60);
 assert.equal(readRecap('{"message":"기록에 따른 회고예요.","actions":[{"op":"delete"}]}'),'기록에 따른 회고예요.');
 assert.equal(readRecap('{"actions":[]}'),'');
});
test('MCP readiness probes initialize and list real tools without creating records',async t=>{
 const root=mkdtempSync(join(tmpdir(),'daru-health-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
 const result=await checkMcp({command:process.execPath,args:[resolve('electron/mcp.cjs')],env:{DARU_DATA_DIR:root},timeout:5000});
 assert.equal(result.ok,true);assert.ok(result.tools>=7);
 const fail=await checkMcp({command:'/nonexistent/daru',args:[],env:{}});assert.equal(fail.ok,false);
});

test('portal dropdown focuses its menu, supports arrows and closes with Escape without clipping parents',async()=>{
 const {JSDOM}=await import('jsdom');const dom=new JSDOM('<body/>',{url:'https://menus.invalid',pretendToBeVisual:true});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,localStorage:dom.window.localStorage});
 const React=await import('react');const {render,fireEvent,cleanup,waitFor}=await import('@testing-library/react');const {Select}=await import('../src/components/Select');
 let value='a';const ui=render(React.createElement(Select,{'aria-label':'보기',value,onChange:e=>{value=e.target.value}},React.createElement('option',{value:'a'},'하루'),React.createElement('option',{value:'b'},'주간')));
 try{
 fireEvent.click(ui.getByRole('button',{name:'보기: 하루'}));const menu=ui.getByRole('listbox');assert.equal(menu.parentElement,document.body);await waitFor(()=>assert.ok(document.activeElement===menu));
 fireEvent.keyDown(menu,{key:'ArrowDown'});fireEvent.keyDown(menu,{key:'Enter'});assert.equal(value,'b');assert.equal(ui.queryByRole('listbox'),null);
 fireEvent.click(ui.getByRole('button',{name:'보기: 하루'}));fireEvent.keyDown(ui.getByRole('listbox'),{key:'Escape'});assert.equal(ui.queryByRole('listbox'),null);
 }finally{cleanup();dom.window.close();}
});
