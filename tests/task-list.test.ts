import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {blank,type Item} from '../src/domain';
import {defaultPrefs} from '../src/prefs';
const dom=new JSDOM('<!doctype html><body/>',{url:'https://list.invalid',pretendToBeVisual:true});
Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,localStorage:dom.window.localStorage,requestAnimationFrame:dom.window.requestAnimationFrame});
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
const React=await import('react');
const {render,fireEvent,waitFor,cleanup}=await import('@testing-library/react');
const {TaskListView,listRecords}=await import('../src/components/TaskListView');
const day='2026-12-12';
const task=(title:string,date=day):Item=>({...blank(date),title,category:'프로젝트'});
test('list scopes retain events and notes without mixing future work into the selected day',()=>{
 const items=[task('오늘'),task('내일','2026-12-13'),task('밀린 일','2026-12-01'),{...task('생각',''),kind:'note' as const},{...task('마친 일'),done:true}];
 assert.deepEqual(listRecords(items,day,'day').map(x=>x.title).sort(),['마친 일','오늘']);
 assert.deepEqual(listRecords(items,day,'week').map(x=>x.title).sort(),['내일','마친 일','오늘']);
});
test('lightweight list captures once, preserves new typing during save, and uses the same items for completion and editing',async()=>{
 const prefs=defaultPrefs();let selected='',opened='',finish:(v:string)=>void=()=>{};let captures=0;
 function Harness(){const [items,setItems]=React.useState([task('기획 정리')]);return React.createElement(TaskListView,{date:day,items,palette:prefs.palette,labels:prefs.categoryLabels,onDate:d=>{selected=d},onOpen:x=>{opened=x.id},onToggle:x=>setItems(items.map(y=>y.id===x.id?{...y,done:!y.done}:y)),onCapture:async()=>{captures++;return new Promise<string>(r=>{finish=r})}});}
 const ui=render(React.createElement(Harness));
 fireEvent.click(ui.getByRole('button',{name:'2026-12-13 할 일'}));assert.equal(selected,'2026-12-13');
 fireEvent.click(ui.getByRole('button',{name:'기획 정리 수정'}));assert.ok(opened);
 fireEvent.click(ui.getByRole('checkbox',{name:'기획 정리 완료'}));assert.ok(ui.getByText('완료한 일'));
 const input=ui.getByLabelText('목록에 할 일 던지기') as HTMLInputElement;
 fireEvent.change(input,{target:{value:'새 작업'}});fireEvent.keyDown(input,{key:'Enter'});fireEvent.keyDown(input,{key:'Enter'});assert.equal(captures,1);
 fireEvent.change(input,{target:{value:'다음 작업'}});finish('');await waitFor(()=>assert.equal(input.value,'다음 작업'));
 assert.equal(ui.queryByRole('button',{name:'비서와 정리하기'}),null);assert.equal(ui.getAllByRole('tab').length,2);
 cleanup();
});


test('app capture uses the selected date and stays shared across list and timetable', async()=>{
 localStorage.clear();
 localStorage.setItem('daru.preview.prefs.v1',JSON.stringify({taskLayout:'list',morning:{enabled:false}}));
 dom.window.HTMLElement.prototype.scrollIntoView=()=>{};
 const {App}=await import('../src/App');
 const {today,addDays}=await import('../src/domain');
 const ui=render(React.createElement(App));
 try {
  await waitFor(()=>assert.ok(ui.getByLabelText('목록에 할 일 던지기')));
  await new Promise(r=>setTimeout(r,40));
  fireEvent.click(ui.getByRole('button',{name:'다음 날'}));
  const input=ui.getByLabelText('목록에 할 일 던지기');
  fireEvent.change(input,{target:{value:'프로젝트 아이디어 정리'}});
  fireEvent.click(ui.getByRole('button',{name:'목록에 담기'}));
  await waitFor(()=>assert.ok(ui.getByRole('checkbox',{name:'프로젝트 아이디어 정리 완료'})));
  const records=JSON.parse(localStorage.getItem('daru.preview.records.v1')!);
  assert.equal(records.find((x:Item)=>x.title==='프로젝트 아이디어 정리').date,addDays(today(),1));
  fireEvent.click(ui.getByRole('checkbox',{name:'프로젝트 아이디어 정리 완료'}));
  await waitFor(()=>assert.equal(JSON.parse(localStorage.getItem('daru.preview.records.v1')!)[0].done,true));
  fireEvent.click(ui.getByRole('button',{name:'시간표'}));
  assert.equal(JSON.parse(localStorage.getItem('daru.preview.records.v1')!).length,1);
  fireEvent.click(ui.getByRole('button',{name:'목록'}));
  assert.ok(ui.getByText('완료한 일'));
 } finally {cleanup();}
});

test('weekly board keeps all seven dates visible and edits the shared records',()=>{
 let selected='';const prefs=defaultPrefs();
 const rows=[task('월요일 발표','2026-12-07'),task('일요일 독서','2026-12-13')];
 const ui=render(React.createElement(TaskListView,{date:day,items:rows,palette:prefs.palette,labels:prefs.categoryLabels,onDate:d=>{selected=d},onOpen(){},onToggle(){},onCapture:async()=>''}));
 fireEvent.click(ui.getByRole('tab',{name:'주간 보드'}));
 assert.ok(ui.getByRole('checkbox',{name:'월요일 발표 완료'}));assert.ok(ui.getByRole('checkbox',{name:'일요일 독서 완료'}));
 assert.equal(ui.getAllByRole('region',{name:/2026-12-\d+ 보드/}).length,7);
 fireEvent.click(ui.getByRole('button',{name:'2026-12-13에 할 일 담기'}));assert.equal(selected,'2026-12-13');
 fireEvent.click(ui.getByRole('button',{name:'보드 다음 주'}));assert.equal(selected,'2026-12-19');cleanup();
});

test('fixed top tabs support keyboard switching while keeping the capture draft and selected date',()=>{
 const prefs=defaultPrefs();let selected='';
 const ui=render(React.createElement(TaskListView,{date:day,items:[],palette:prefs.palette,labels:prefs.categoryLabels,onDate:d=>{selected=d},onOpen(){},onToggle(){},onCapture:async()=>''}));
 try {
  const tabs=ui.getByRole('tablist',{name:'목록 보기'});
  assert.equal(tabs.getAttribute('aria-orientation'),'horizontal');
  const input=ui.getByRole('textbox',{name:'목록에 할 일 던지기'}) as HTMLInputElement;
  fireEvent.change(input,{target:{value:'작성 중인 생각'}});
  const panel=ui.getByRole('tabpanel',{name:'이날 할 일'});panel.scrollTop=300;
  const dayTab=ui.getByRole('tab',{name:'이날 할 일'});dayTab.focus();
  fireEvent.keyDown(dayTab,{key:'ArrowRight'});
  const weekTab=ui.getByRole('tab',{name:'주간 보드'});
  assert.equal(document.activeElement,weekTab);assert.equal(weekTab.getAttribute('aria-selected'),'true');
  assert.ok(ui.getByRole('tabpanel',{name:'주간 보드'}));assert.equal(panel.scrollTop,0);
  assert.equal(input.value,'작성 중인 생각');assert.equal(selected,'');
  fireEvent.keyDown(weekTab,{key:'ArrowLeft'});assert.equal(document.activeElement,dayTab);
  fireEvent.keyDown(dayTab,{key:'ArrowLeft'});assert.equal(ui.getByRole('tab',{name:'주간 보드'}).getAttribute('aria-selected'),'true');
  fireEvent.keyDown(document.activeElement!,{key:'End'});assert.equal(ui.getByRole('tab',{name:'주간 보드'}).getAttribute('aria-selected'),'true');
  fireEvent.keyDown(document.activeElement!,{key:'Home'});assert.equal(dayTab.getAttribute('aria-selected'),'true');
 } finally {cleanup();}
});


test('move handles reorder and redate using the keyboard without toggling completion',()=>{
 const prefs=defaultPrefs();const a=task('A'),b=task('B');const moves:unknown[]=[];
 const ui=render(React.createElement(TaskListView,{date:day,items:[a,b],palette:prefs.palette,labels:prefs.categoryLabels,onMove:(x,to)=>moves.push({id:x.id,...to}),onDate(){},onOpen(){},onToggle(){throw Error('must not toggle')},onCapture:async()=>''}));
 try{
  fireEvent.keyDown(ui.getByRole('button',{name:'B 이동'}),{key:'ArrowUp'});
  fireEvent.keyDown(ui.getByRole('button',{name:'B 이동'}),{key:'ArrowRight'});
  assert.deepEqual(moves,[{id:b.id,date:day,beforeId:a.id},{id:b.id,date:'2026-12-13'}]);
 }finally{cleanup();}
});
