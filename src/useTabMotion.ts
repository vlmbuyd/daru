import {useLayoutEffect, useRef, type RefObject} from 'react';

export const tabEasing = 'cubic-bezier(0.22, 1, 0.36, 1)';
export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Animate the newly rendered content without remounting its inputs or changing layout. */
export function useTabScreenMotion(root: RefObject<HTMLElement | null>, active: number) {
  const previous = useRef(active);
  const animations = useRef<Animation[]>([]);
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = active;
    if (before === active) return;
    animations.current.forEach(a => a.cancel());
    animations.current = [];
    if (before < 0 || active < 0 || reducedMotion()) return;
    for (const child of Array.from(root.current?.children ?? [])) {
      if (typeof child.animate !== 'function') continue;
      animations.current.push(child.animate([
        {opacity: .6, transform: `translateX(${active > before ? 8 : -8}px)`},
        {opacity: 1, transform: 'none'},
      ], {duration: 220, easing: tabEasing}));
    }
  }, [active, root]);
  useLayoutEffect(() => () => animations.current.forEach(a => a.cancel()), []);
}
