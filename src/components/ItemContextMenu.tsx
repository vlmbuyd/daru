import React, {useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import type {Item} from '../domain';
import {Icon} from './Icon';

export function ItemContextMenu({items,onOpen,onToggle,onDelete}:{items:Item[];onOpen:(x:Item)=>void;onToggle:(x:Item)=>void;onDelete:(x:Item)=>void}) {
  const [menu,setMenu]=useState<{id:string;x:number;y:number}>();
  const box=useRef<HTMLDivElement>(null);
  const item=items.find(x=>x.id===menu?.id);
  useEffect(()=>{
    const open=(e:MouseEvent)=>{
      const card=(e.target as HTMLElement).closest<HTMLElement>('[data-item-id]');
      if(!card || !items.some(x=>x.id===card.dataset.itemId)) {setMenu(undefined); return;}
      e.preventDefault(); const r=card.getBoundingClientRect();
      setMenu({id:card.dataset.itemId!,x:Math.min(window.innerWidth-190,Math.max(8,e.clientX||r.left)),y:Math.min(window.innerHeight-150,Math.max(8,e.clientY||r.top))});
    };
    document.addEventListener('contextmenu',open);return ()=>document.removeEventListener('contextmenu',open);
  },[items]);
  useEffect(()=>{
    if(!menu)return;
    document.body.classList.add('item-menu-open');
    box.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const away=(e:Event)=>{if(!box.current?.contains(e.target as Node))setMenu(undefined);};
    const close=()=>setMenu(undefined);
    document.addEventListener('pointerdown',away,true);document.addEventListener('focusin',away,true);window.addEventListener('blur',close);window.addEventListener('resize',close);document.addEventListener('scroll',close,true);
    return ()=>{document.body.classList.remove('item-menu-open');document.removeEventListener('pointerdown',away,true);document.removeEventListener('focusin',away,true);window.removeEventListener('blur',close);window.removeEventListener('resize',close);document.removeEventListener('scroll',close,true);};
  },[menu]);
  if(!menu||!item)return null;
  const run=(f:(x:Item)=>void)=>{setMenu(undefined);f(item);};
  return createPortal(<div className="row-menu" ref={box} role="menu" aria-label={item.title+' 메뉴'} style={{left:menu.x,top:menu.y,zIndex:3000}}
    onKeyDown={e=>{
      if(e.key==='Escape'||e.key==='Tab'){e.stopPropagation();setMenu(undefined);return;}
      if(!['ArrowDown','ArrowUp'].includes(e.key))return;
      e.preventDefault();const buttons=[...box.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
      const i=buttons.indexOf(document.activeElement as HTMLButtonElement);buttons[(i+(e.key==='ArrowDown'?1:buttons.length-1))%buttons.length]?.focus();
    }}>
    <button type="button" role="menuitem" onClick={()=>run(onOpen)}>수정</button>
    <button type="button" role="menuitem" disabled={item.google?.readOnly} onClick={()=>run(onToggle)}>{item.done?'완료 취소':'완료'}</button>
    <button type="button" role="menuitem" className="danger" disabled={item.google?.readOnly} onClick={()=>run(onDelete)}><Icon name="trash" size={14}/>삭제</button>
  </div>,document.body);
}
