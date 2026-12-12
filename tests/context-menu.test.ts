import {test} from 'node:test';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';import {blank} from '../src/domain';
const dom=new JSDOM('<!doctype html><body/>',{url:'https://menu.invalid',pretendToBeVisual:true});
Object.assign(globalThis,{window:dom.window,document:dom.window.document,HTMLElement:dom.window.HTMLElement,localStorage:dom.window.localStorage});
Object.defineProperty(globalThis,'navigator',{value:dom.window.navigator,configurable:true});
const React=await import('react');const {render,fireEvent,cleanup}=await import('@testing-library/react');const {ItemContextMenu}=await import('../src/components/ItemContextMenu');
test('outside pointer handlers cannot trap the item menu; keyboard and focus dismiss it',()=>{
 const x={...blank('2026-12-12'),title:'테스트'};let removed=false;
 const ui=render(React.createElement(React.Fragment,null,React.createElement('button',{'data-item-id':x.id},'태스크'),React.createElement('button',{onPointerDown:(e:any)=>e.stopPropagation()},'바깥'),React.createElement(ItemContextMenu,{items:[x],onOpen(){},onToggle(){},onDelete(){removed=true}})));
 const open=()=>fireEvent.contextMenu(ui.getByText('태스크'),{clientX:50,clientY:50});
 open();assert.ok(ui.getByRole('menu'));assert.ok(document.body.classList.contains('item-menu-open'));
 fireEvent.pointerDown(ui.getByText('바깥'));assert.equal(ui.queryByRole('menu'),null);assert.equal(document.body.classList.contains('item-menu-open'),false);
 open();fireEvent.click(ui.getByRole('menuitem',{name:'삭제'}));assert.ok(removed);
 open();fireEvent.keyDown(ui.getByRole('menu'),{key:'Escape'});assert.equal(ui.queryByRole('menu'),null);
 cleanup();assert.equal(document.body.classList.contains('item-menu-open'),false);
});
