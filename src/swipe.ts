import {useEffect, useRef} from 'react';

/**
 * Two-finger horizontal swipes on a trackpad arrive as wheel events with deltaX.
 * With macOS natural scrolling, fingers moving right give deltaX < 0 (go back),
 * fingers moving left give deltaX > 0 (go forward), like turning pages.
 *
 * The distance decides how far to go: every `unit` pixels moves one step (a day,
 * a week, a month or a year), rounded, so a light swipe moves one step and a long
 * swipe with its momentum moves as many steps as it travelled. Reversing in the
 * middle of a gesture steps back again.
 */
export const SWIPE_QUIET = 160;
/** A swipe that ends before its first step still moves one step if it went this far. */
export const SWIPE_MIN = 36;
/** How far the content leans toward the fingers between two steps. */
const LEAN = 44;

export type SwipeState = {
  axis: 'none' | 'x' | 'y';
  total: number;
  /** Steps already taken in this gesture, signed. */
  steps: number;
  last: number;
};

export type SwipeStep =
  | {type: 'ignore'}
  | {type: 'track'; move: number; steps: number; offset: number; progress: number};

export const idleSwipe = (): SwipeState => ({axis: 'none', total: 0, steps: 0, last: -Infinity});

/** Feeds one wheel event into the gesture; `move` is how many steps to take now. */
export function stepSwipe(state: SwipeState, dx: number, dy: number, time: number, unit: number): SwipeStep {
  if (time - state.last > SWIPE_QUIET) Object.assign(state, idleSwipe());
  state.last = time;
  if (state.axis === 'none') {
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return {type: 'ignore'};
    state.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
  }
  if (state.axis !== 'x') return {type: 'ignore'};
  state.total += dx;
  const steps = Math.sign(state.total) * Math.floor(Math.abs(state.total) / unit + 0.5);
  const move = steps - state.steps;
  state.steps = steps;
  const rest = state.total / unit - steps; // −0.5 … 0.5 between two steps
  return {type: 'track', move, steps, offset: -rest * LEAN, progress: Math.min(1, Math.abs(state.total) / (unit / 2))};
}

/** When a gesture ends without any step, a deliberate short swipe still moves one. */
export function endSwipe(state: SwipeState) {
  const extra = state.axis === 'x' && state.steps === 0 && Math.abs(state.total) >= SWIPE_MIN ? Math.sign(state.total) : 0;
  Object.assign(state, idleSwipe());
  return extra;
}

const reduceMotion = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Something under the pointer that scrolls sideways on its own keeps the gesture. */
function scrollsSideways(target: EventTarget | null, stop: HTMLElement) {
  for (let el = target instanceof HTMLElement ? target : null; el && el !== stop; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(window.getComputedStyle(el).overflowX)) return true;
  }
  return false;
}

/** Plays the page-turn: the new page comes in from the side it was pulled from. */
export function slideIn(pane: HTMLElement | null, direction: number, distance = 36) {
  pane?.style.removeProperty('transform');
  if (!pane || typeof pane.animate !== 'function' || reduceMotion()) return;
  pane.animate(
    [{transform: `translateX(${direction * distance}px)`, opacity: 0.35}, {transform: 'translateX(0)', opacity: 1}],
    {duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)'},
  );
}

type Options = {
  /** The area that listens; its child with [data-swipe-pane] leans with the fingers. */
  area: React.RefObject<HTMLElement | null>;
  enabled: boolean;
  /** Pixels of swipe for one step. */
  unit: number;
  /** Moves by this many steps, negative for back. */
  onMove: (steps: number) => void;
  /** What the side hint says for the steps taken so far, e.g. "3일 뒤". */
  label: (steps: number) => string;
};

export function useSwipe({area, enabled, unit, onMove, label}: Options) {
  const latest = useRef({enabled, unit, onMove, label});
  latest.current = {enabled, unit, onMove, label};

  // Listens on the document so the area can mount and unmount (switching to 통계 and back).
  useEffect(() => {
    const state = idleSwipe();
    let settle = 0;
    let root: HTMLElement | null = null;
    const pane = () => root?.querySelector<HTMLElement>('[data-swipe-pane]') ?? null;
    const show = (offset: number, progress: number, direction: number, steps: number) => {
      if (!root?.isConnected) return;
      const p = pane();
      if (p && !reduceMotion()) p.style.transform = offset ? `translateX(${offset}px)` : '';
      root.style.setProperty('--swipe', String(progress));
      root.dataset.swipe = progress ? (direction > 0 ? 'next' : 'prev') : '';
      root.classList.toggle('swipe-ready', steps !== 0);
      const text = root.querySelector(`.swipe-${direction > 0 ? 'next' : 'prev'} span`);
      if (text && direction) text.textContent = latest.current.label(steps || direction);
    };
    const finish = () => {
      const p = pane();
      const from = p?.style.transform;
      const extra = endSwipe(state);
      show(0, 0, 0, 0);
      if (extra) {
        latest.current.onMove(extra);
        slideIn(p, extra, 24);
      } else if (p && from && typeof p.animate === 'function' && !reduceMotion()) {
        p.animate([{transform: from}, {transform: 'translateX(0)'}], {duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)'});
      }
    };
    const wheel = (e: WheelEvent) => {
      root = area.current;
      const target = e.target as Node | null;
      if (!root || !target || !root.contains(target)) return;
      // Pinch zoom (ctrl+wheel) and ⌘-scroll keep their own meaning.
      if (e.ctrlKey || e.metaKey || !latest.current.enabled) return;
      if (state.axis === 'none' && scrollsSideways(e.target, root)) return;
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? root.clientWidth : 1;
      const step = stepSwipe(state, e.deltaX * scale, e.deltaY * scale, e.timeStamp || performance.now(), latest.current.unit);
      if (state.axis !== 'x') return;
      e.preventDefault();
      window.clearTimeout(settle);
      if (step.type !== 'track') return;
      if (step.move) latest.current.onMove(step.move);
      show(step.offset, step.progress, Math.sign(state.total), step.steps);
      settle = window.setTimeout(finish, SWIPE_QUIET);
    };
    document.addEventListener('wheel', wheel, {passive: false});
    return () => {
      document.removeEventListener('wheel', wheel);
      window.clearTimeout(settle);
    };
  }, [area]);
}
