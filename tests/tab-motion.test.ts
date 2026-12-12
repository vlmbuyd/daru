import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom = new JSDOM('<body/>',{url:'https://tab-motion.invalid',pretendToBeVisual:true});
Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement});
const React = await import('react');
const {render,fireEvent,cleanup} = await import('@testing-library/react');
const {MotionTabs} = await import('../src/components/MotionTabs');
const {useTabScreenMotion} = await import('../src/useTabMotion');
function Harness() {
  const [active,setActive]=React.useState(0), root=React.useRef<HTMLDivElement>(null);
  useTabScreenMotion(root,active);
  return React.createElement(React.Fragment,null,
    React.createElement(MotionTabs,{labels:['하루','주간'],value:active,onChange:setActive,label:'보기',panelId:'panel',idPrefix:'tab'}),
    React.createElement('div',{ref:root,id:'panel'},React.createElement('div',null,React.createElement('input',{'aria-label':'초안',defaultValue:'작성 중'}))));
}

test('tab motion preserves the draft, cancels interrupted animations and skips same-tab content motion',()=>{
 const runs:{target:HTMLElement;frames:Keyframe[];cancelled:boolean}[]=[];
 dom.window.HTMLElement.prototype.animate=function(frames:Keyframe[]){const run={target:this,frames,cancelled:false};runs.push(run);return {cancel(){run.cancelled=true}} as Animation;};
 const ui=render(React.createElement(Harness));
 try {
  assert.equal(runs.length,0);
  const input=ui.getByRole('textbox',{name:'초안'});
  fireEvent.click(ui.getByRole('tab',{name:'주간'}));
  const right=runs.find(r=>r.frames.some(f=>f.transform==='translateX(8px)'));
  assert.ok(right);
  fireEvent.click(ui.getByRole('tab',{name:'하루'}));
  assert.equal(right.cancelled,true);
  assert.ok(runs.some(r=>r.frames.some(f=>f.transform==='translateX(-8px)')));
  assert.equal(ui.getByRole('textbox',{name:'초안'}),input);
  assert.equal((input as HTMLInputElement).value,'작성 중');
  const screens=runs.filter(r=>r.frames.some(f=>f.transform));
  fireEvent.click(ui.getByRole('tab',{name:'하루'}));
  assert.equal(runs.filter(r=>r.frames.some(f=>f.transform)).length,screens.length);
  assert.equal(runs.filter(r=>r.target.className==='motion-tab-indicator'&&!r.cancelled).length,1);
 } finally {cleanup();}
 assert.ok(runs.every(r=>r.cancelled));
});

test('reduced motion switches tabs without animations, including pressing the active tab',()=>{
 let calls=0;
 dom.window.matchMedia=query=>({matches:true,media:query,onchange:null,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){},dispatchEvent(){return true;}});
 dom.window.HTMLElement.prototype.animate=function(){calls++;return {cancel(){}} as Animation;};
 const ui=render(React.createElement(Harness));
 try {
  fireEvent.click(ui.getByRole('tab',{name:'주간'}));
  fireEvent.click(ui.getByRole('tab',{name:'주간'}));
  fireEvent.keyDown(ui.getByRole('tab',{name:'주간'}),{key:'ArrowLeft'});
  assert.equal(ui.getByRole('tab',{name:'하루'}).getAttribute('aria-selected'),'true');
  assert.equal(calls,0);
 } finally {cleanup();}
});
