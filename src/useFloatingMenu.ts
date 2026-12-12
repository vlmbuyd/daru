import {useLayoutEffect, useState, type CSSProperties, type RefObject} from 'react';

export function menuPlacement(rect: {left:number; right:number; top:number; bottom:number; width:number}, width:number, height:number, vw:number, vh:number, align='left'): CSSProperties {
  const w = Math.min(Math.max(rect.width, width), vw - 16);
  const below = vh - rect.bottom - 14, above = rect.top - 14;
  const up = below < Math.min(height, 220) && above > below;
  const h = Math.max(40, Math.min(height, 420, up ? above : below));
  return {position:'fixed', zIndex:3000, left:Math.max(8,Math.min(vw-w-8,align==='right'?rect.right-w:rect.left)),
    top:up?Math.max(8,rect.top-h-6):rect.bottom+6, right:'auto', bottom:'auto', width:w, minWidth:0, maxWidth:vw-16, maxHeight:h};
}
export function useFloatingMenu(open:boolean, trigger:RefObject<HTMLElement|null>, menu:RefObject<HTMLElement|null>, align='left') {
  const [style,setStyle]=useState<CSSProperties>({visibility:'hidden',position:'fixed',width:'max-content',minWidth:0,maxWidth:'calc(100vw - 16px)'});
  useLayoutEffect(()=>{
    if(!open) return;
    const place=()=>{
      const button=trigger.current, list=menu.current;
      if(!button||!list) return;
      setStyle(menuPlacement(button.getBoundingClientRect(), Math.max(180,list.scrollWidth),list.scrollHeight,window.innerWidth,window.innerHeight,align));
    };
    const scroll=(e:Event)=>{if(!menu.current?.contains(e.target as Node)) place();};
    place(); const frame=window.requestAnimationFrame(()=>menu.current?.focus({preventScroll:true})); window.addEventListener('resize',place); document.addEventListener('scroll',scroll,true);
    return ()=>{window.cancelAnimationFrame(frame);window.removeEventListener('resize',place);document.removeEventListener('scroll',scroll,true);};
  },[open,align,trigger,menu]);
  return style;
}
