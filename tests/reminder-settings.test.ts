import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import type {Reminders} from '../src/storage';

test('reminder settings keep the preview readable and report notification delivery without blocking dialogs',async()=>{
 const dom=new JSDOM('<!doctype html><body/>',{url:'https://reminders.invalid',pretendToBeVisual:true});
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,Event:dom.window.Event,localStorage:dom.window.localStorage});
 let value:Reminders={on:true,lead:5,atStart:true},calls=0,finish:(ok:boolean)=>void=()=>{};
 window.daru={getReminders:async()=>value,setReminders:async(next:Reminders)=>(value=next),testReminder:()=>{calls++;return new Promise<boolean>(resolve=>{finish=resolve})}} as unknown as NonNullable<Window['daru']>;
 const React=await import('react');const {render,fireEvent,waitFor,cleanup}=await import('@testing-library/react');
 const {RemindersField}=await import('../src/components/SettingsView');
 const ui=render(React.createElement(RemindersField));
 try{
  await ui.findByText('5분 뒤 시작해요.');
  assert.equal(ui.getByLabelText('알림 예시').querySelectorAll('strong,span,small').length,3);
  fireEvent.click(ui.getByRole('checkbox',{name:'시작할 때도 알림'}));
  await waitFor(()=>assert.equal(value.atStart,false));assert.equal(ui.queryByText('시작 시각에도 알려 드려요.'),null);
  const button=ui.getByRole('button',{name:'테스트 알림 보내기'});
  fireEvent.click(button);fireEvent.click(button);assert.equal(calls,1);assert.equal((button as HTMLButtonElement).disabled,true);
  finish(true);await ui.findByText('테스트 알림을 보냈어요.');assert.equal((button as HTMLButtonElement).disabled,false);
  fireEvent.click(button);finish(false);await ui.findByText(/Mac 시스템 설정/);
  window.daru.testReminder=async()=>{throw Error('delivery failed')};
  fireEvent.click(button);await ui.findByText('알림을 보내지 못했어요. 다시 시도해 주세요.');
 }finally{cleanup();delete window.daru;dom.window.close();}
});
