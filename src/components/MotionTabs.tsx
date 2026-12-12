import React, {useCallback, useEffect, useLayoutEffect, useRef} from 'react';
import {reducedMotion, tabEasing} from '../useTabMotion';

type Props = {
  labels: readonly string[]; value: number; onChange: (index: number) => void;
  label: string; className?: string; idPrefix?: string; panelId?: string;
};

/** One sliding fill, shared by view controls and list tabs. */
export function MotionTabs({labels, value, onChange, label, className = '', idPrefix, panelId}: Props) {
  const root = useRef<HTMLElement>(null), indicator = useRef<HTMLSpanElement>(null);
  const previous = useRef(value), shape = useRef<Animation | null>(null);
  const morph = useCallback((frames: Keyframe[], duration: number, hold = false) => {
    const el = indicator.current;
    if (!el || typeof el.animate !== 'function' || reducedMotion()) return;
    const scale = window.getComputedStyle(el).scale || '1';
    shape.current?.cancel();
    shape.current = el.animate([{scale: scale === 'none' ? '1' : scale, easing: tabEasing}, ...frames], {duration, fill: hold ? 'forwards' : 'none'});
  }, []);
  const settle = (swell: number, end: number): Keyframe[] => [
    {scale:'1.06',offset:swell,easing:'cubic-bezier(0.37, 0, 0.63, 1)'},
    {scale:'.985',offset:end,easing:'cubic-bezier(0.37, 0, 0.63, 1)'},
    {scale:'1',offset:1},
  ];
  const place = useCallback((sliding: boolean) => {
    const tab = root.current?.querySelector<HTMLElement>('[data-active="true"]'), el = indicator.current;
    if (!tab || !el) return;
    el.dataset.sliding = String(sliding);
    el.style.width = tab.offsetWidth + 'px';
    el.style.height = tab.offsetHeight + 'px';
    el.style.translate = `${tab.offsetLeft}px ${tab.offsetTop}px`;
  }, []);
  useLayoutEffect(() => {
    const changed = previous.current !== value;
    previous.current = value;
    place(changed);
    if (changed) morph([{scale:'1.08 .94',offset:.2,easing:'cubic-bezier(0.37, 0, 0.63, 1)'}, ...settle(.5,.75)], 380);
  }, [value, place, morph]);
  useEffect(() => {
    const nav = root.current;
    if (!nav) return;
    const release = () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('blur', release);
      morph(settle(.4,.72),320);
    };
    const press = (e: PointerEvent) => {
      if (e.button !== 0 || !(e.target instanceof window.Element) || !e.target.closest('button[data-active="true"]')) return;
      morph([{scale:'.96'}],100,true);
      window.addEventListener('pointerup',release);
      window.addEventListener('pointercancel',release);
      window.addEventListener('blur',release);
    };
    const click = (e: MouseEvent) => {
      if (e.detail === 0 && e.target instanceof window.Element && e.target.closest('button[data-active="true"]')) morph(settle(.4,.72),320);
    };
    nav.addEventListener('pointerdown',press);nav.addEventListener('click',click);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => place(false)) : null;
    observer?.observe(nav);nav.querySelectorAll('button').forEach(tab => observer?.observe(tab));
    return () => {
      observer?.disconnect();nav.removeEventListener('pointerdown',press);nav.removeEventListener('click',click);
      window.removeEventListener('pointerup',release);window.removeEventListener('pointercancel',release);window.removeEventListener('blur',release);
      shape.current?.cancel();
    };
  }, [place,morph]);
  return <nav ref={root} className={'motion-tabs '+className} role={panelId?'tablist':'group'} aria-label={label} aria-orientation={panelId?'horizontal':undefined} onKeyDown={e=>{
    const next = e.key==='ArrowRight'?(value+1)%labels.length:e.key==='ArrowLeft'?(value+labels.length-1)%labels.length:e.key==='Home'?0:e.key==='End'?labels.length-1:-1;
    if(next<0)return;
    e.preventDefault();e.stopPropagation();onChange(next);
    root.current?.querySelectorAll<HTMLButtonElement>('button')[next]?.focus({preventScroll:true});
  }}>
    <span ref={indicator} className="motion-tab-indicator" aria-hidden="true"/>
    {labels.map((text,i)=><button type="button" key={text} data-active={value===i} role={panelId?'tab':undefined}
      id={idPrefix?`${idPrefix}-${i}`:undefined} aria-controls={panelId} aria-selected={panelId?value===i:undefined} aria-pressed={!panelId?value===i:undefined}
      tabIndex={value===i?0:-1} onClick={()=>onChange(i)}>{text}</button>)}
  </nav>;
}
